"""Check feedback under the packaged WebView2 CSP. The request is intercepted locally.

Run with the path to a test build compiled with the registered application ID.
"""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from browser_handoff import desktop


def check(page, registered):
    origin = 'https://open-feedback-studio.pages.dev'
    attempts, errors = [], []
    version = json.loads((Path(__file__).resolve().parents[1] / 'package.json').read_text())['version']

    def answer(route):
        assert route.request.url == origin + '/api/feedback'
        headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
                   'Access-Control-Allow-Headers': 'Content-Type'}
        if route.request.method == 'OPTIONS':
            route.fulfill(status=204, headers=headers)
        else:
            assert route.request.method == 'POST'
            attempts.append(route.request.post_data_json)
            route.fulfill(status=200, json={'success': True}, headers=headers)

    page.context.route(origin + '/**', answer)
    page.on('pageerror', lambda e: errors.append(str(e)))
    # Observe the enforced WebView policy before a real browser fetch reaches the test interceptor.
    violations = []
    page.expose_function('recordFeedbackPolicyError', lambda uri: violations.append(uri))
    policy = page.evaluate("""async () => (await fetch(location.href, {cache:'no-store'}))
        .headers.get('content-security-policy')""")
    if not policy:
        policy = page.locator('meta[http-equiv="Content-Security-Policy" i]').get_attribute('content')
    connect = next(rule for rule in policy.split(';') if rule.strip().startswith('connect-src'))
    assert origin in connect.split() and '*' not in connect.split(), connect
    page.evaluate("""() => document.addEventListener('securitypolicyviolation', e => {
        if (e.blockedURI.startsWith('https://open-feedback-studio.pages.dev')) window.recordFeedbackPolicyError(e.blockedURI)
    })""")
    opener = page.get_by_role('button', name='Feedback', exact=True)
    opener.click()
    modal = page.get_by_role('dialog', name='Feedback geven')
    text = 'Lokale controle in WebView2.'
    modal.get_by_label('Je bericht').fill(text)
    submit = modal.get_by_role('button', name='Versturen', exact=True)
    if registered:
        submit.click(timeout=6000)
        expect(modal.get_by_text('De makers zien je melding in hun overzicht.')).to_be_visible()
        assert attempts == [{'app': 'open-stair-studio', 'category': 'bug', 'message': text, 'appVersion': version}]
    else:
        expect(submit).to_be_disabled()
        expect(modal.get_by_text('Versturen wordt beschikbaar', exact=False)).to_be_visible()
        modal.locator('form').evaluate('form => form.requestSubmit()')
        assert not attempts
    assert not errors and not violations, (errors, violations)
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()
    print('Packaged WebView2 CSP, feedback and focus verified. Registration setting:', registered)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('executable')
    parser.add_argument('--unregistered', action='store_true', help='Check the default production configuration.')
    args = parser.parse_args()
    with TemporaryDirectory(ignore_cleanup_errors=True) as temp, sync_playwright() as pw:
        desktop(pw, args.executable, Path(temp), lambda page, _: check(page, not args.unregistered))
