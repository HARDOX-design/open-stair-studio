"""Exercise the local file with a headless Edge browser. No network is required."""
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parent
summary = json.loads(root.joinpath('summary.json').read_text(encoding='utf-8'))
display = lambda n: format(n, ',').replace(',', '.')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page()
    page.context.set_offline(True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(root.joinpath('index.html').as_uri())
    total = display(summary['distinctRecords'])
    expect(page.locator('#count')).to_have_text(f'{total} van {total} bronvoorbeelden')
    for category, breakdown in summary['byCategory'].items():
        page.locator('#category').select_option(category)
        expected = display(sum(breakdown.values()))
        expect(page.locator('#count')).to_have_text(f'{expected} van {total} bronvoorbeelden')
        expect(page.locator('#detail a').first).to_have_attribute('target', '_blank')
    page.locator('#category').select_option('trappenhuis')
    page.locator('#kind').select_option('gebouwcontour')
    expect(page.locator('#detail svg path').first).to_be_visible()
    title = page.locator('#detail h2').text_content()
    page.locator('#next').click()
    assert page.locator('#detail h2').text_content() != title
    page.locator('#prev').click()
    expect(page.locator('#detail h2')).to_have_text(title)
    page.locator('#category').select_option('')
    page.locator('#kind').select_option('')
    page.locator('#query').fill('faraone-titania-1')
    assert '#page=' in page.locator('#detail a').first.get_attribute('href')
    page.locator('#query').fill('evolood-colle-degli-ulivi')
    expect(page.locator('#detail svg path')).to_have_count(16)
    page.locator('#query').fill('pear-1263-df8b6e')
    expect(page.get_by_role('button', name='Toon bronafbeelding')).to_be_visible()
    page.locator('#query').fill('geen-dergelijk-register-xyz')
    expect(page.locator('#count')).to_have_text(f'0 van {total} bronvoorbeelden')
    assert not errors, errors
    browser.close()
print(f'Offline atlas: {total} records, acht filters, bladnavigatie, planweergave en bronlinks gecontroleerd.')
