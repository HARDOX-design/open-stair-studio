"""Test the Dutch feedback dialog in a default build and a mock-enabled build.

Run against two local instances. Set VITE_FEEDBACK_APP_ID=open-stair-studio in the
second instance only. Every feedback request is answered in memory.
"""
import argparse
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


MOCK = """
const originalFetch = window.fetch;
window.feedbackCalls = [];
window.fetch = async (url, init) => {
    if (url !== 'https://open-feedback-studio.pages.dev/api/feedback')
        return originalFetch(url, init);
    window.feedbackCalls.push(JSON.parse(init.body));
    const {status, body} = await new Promise(resolve => window.replyToFeedback = resolve);
    if (!status) throw new TypeError('Offline');
    return new Response(JSON.stringify(body), {status});
};
"""


def run(pw, default_url, registered_url):
    assert all(urlparse(url).hostname in ('localhost', '127.0.0.1') for url in (default_url, registered_url))
    browser = pw.chromium.launch(channel='msedge')
    context = browser.new_context(viewport={'width': 1280, 'height': 820}, service_workers='block')
    context.add_init_script(MOCK)
    escaped = []

    def reject_real_request(route):
        escaped.append(route.request.url)
        route.abort()

    context.route('https://open-feedback-studio.pages.dev/**', reject_real_request)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    opener = page.get_by_role('button', name='Feedback', exact=True)
    modal = page.get_by_role('dialog', name='Feedback geven')
    message = modal.get_by_label('Je bericht')
    submit = modal.get_by_role('button', name='Versturen', exact=True)
    email = modal.get_by_label('E-mailadres')

    page.goto(default_url)
    opener.click()
    expect(message).to_be_focused()
    expect(modal.get_by_text('Versturen wordt beschikbaar', exact=False)).to_be_visible()
    message.fill('Feedback op een werkplaatstekening.')
    expect(submit).to_be_disabled()
    modal.locator('form').evaluate("f => f.requestSubmit()")
    assert page.evaluate('feedbackCalls.length') == 0
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()

    page.goto(registered_url)
    opener.click()
    expect(submit).to_be_disabled()
    message.fill('Te kort')
    expect(message).to_have_attribute('aria-invalid', 'true')
    message.fill('Ik wil een tweede bordes kunnen tekenen.')
    expect(submit).to_be_enabled()
    email.fill('ongeldig')
    expect(submit).to_be_disabled()
    expect(modal.get_by_text('Vul een geldig e-mailadres in.')).to_be_visible()
    email.fill('ontwerper@example.nl')
    modal.get_by_label('Naam (optioneel)').fill('Testpersoon')
    modal.get_by_label('Soort melding').select_option('feature')
    modal.get_by_label('Hoe bevalt het?').select_option('Neutral')
    for _ in range(15):
        page.keyboard.press('Tab')
        assert page.evaluate("!!document.activeElement.closest('dialog') || document.activeElement === document.body")
    page.keyboard.press('Escape')
    expect(opener).to_be_focused()

    for theme in ('high-contrast-dark', 'high-contrast-light'):
        page.get_by_role('button', name='Instellingen', exact=True).click()
        page.get_by_label('Thema').select_option(theme)
        page.get_by_role('button', name='Gereed').click()
        opener.click()
        expect(page.locator('html')).to_have_attribute('data-oa-theme', theme)
        assert modal.evaluate('el=>getComputedStyle(el).color !== getComputedStyle(el).backgroundColor')
        expect(message).to_be_focused()
        page.keyboard.press('Escape')
    opener.click()

    expected = {'app': 'open-stair-studio', 'category': 'feature', 'message': message.input_value(),
                'email': 'ontwerper@example.nl', 'fullname': 'Testpersoon', 'sentiment': 'Neutral'}
    for request_count, (status, expected_text) in enumerate([
        (400, 'afgewezen'), (409, 'al ontvangen'), (429, 'uurlimiet'),
        (0, 'geen verbinding'), (500, 'niet verwerken'),
    ], start=1):
        submit.click()
        expect(modal.get_by_role('button', name='Bezig met versturen…')).to_be_disabled()
        modal.locator('form').evaluate("f => f.requestSubmit()")
        assert page.evaluate('feedbackCalls.length') == request_count
        payload = page.evaluate('feedbackCalls.at(-1)')
        assert payload.pop('appVersion') and payload == expected
        page.evaluate('status => window.replyToFeedback({status, body:{}})', status)
        expect(modal.get_by_role('alert')).to_contain_text(expected_text)
        expect(message).to_have_value(expected['message'])

    issue_url = 'https://github.com/OpenAEC-Foundation/open-stair-studio/issues/1'
    for url in (None, 'https://example.org/x', issue_url):
        message.fill('Ik wil een tweede bordes kunnen tekenen.')
        submit.click()
        page.evaluate('githubIssueUrl => window.replyToFeedback({status:200, body:{success:true,githubIssueUrl}})', url)
        expect(modal.get_by_role('heading', name='Bedankt voor je feedback!')).to_be_focused()
        link = modal.get_by_role('link', name='Bekijk op GitHub')
        if url and url.startswith('https://github.com/'):
            expect(link).to_have_attribute('href', url)
            context.route(url, lambda route: route.fulfill(status=200, body='Lokale linkcontrole'))
            with page.expect_popup() as opened:
                link.click()
            expect(opened.value).to_have_url(url)
            opened.value.close()
        else:
            expect(link).to_have_count(0)
            expect(modal.get_by_text('De makers zien je melding in hun overzicht.')).to_be_visible()
        page.keyboard.press('Escape')
        expect(opener).to_be_focused()
        opener.click()
        expect(message).to_have_value('')

    page.evaluate("""() => {
        window.isTauri = true;
        window.openIssueCalls = [];
        window.__TAURI_INTERNALS__ = { invoke: async (name, args) => {
            window.openIssueCalls.push([name, args.url]);
            if (window.openIssueCalls.length === 1) throw new Error('Geen browser');
        }};
    }""")
    message.fill('Een externe link in de desktopversie controleren.')
    submit.click()
    page.evaluate('githubIssueUrl => window.replyToFeedback({status:200, body:{success:true,githubIssueUrl}})', issue_url)
    native = modal.get_by_role('button', name='Bekijk op GitHub')
    native.click()
    fallback = modal.get_by_label('Link naar de melding')
    expect(fallback).to_have_value(issue_url)
    expect(fallback).to_be_focused()
    assert fallback.evaluate('e => e.selectionEnd - e.selectionStart === e.value.length')
    native.click()
    expect(fallback).to_have_count(0)
    assert page.evaluate('openIssueCalls') == [['open_feedback_issue', issue_url]] * 2
    assert not errors, errors
    assert not escaped, escaped
    browser.close()
    print('Registratie, toetsenbord/focus, beide contrastthema’s, fouten en succes geverifieerd met nagebootste feedback.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('default_url')
    parser.add_argument('registered_url')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        run(playwright, args.default_url, args.registered_url)
