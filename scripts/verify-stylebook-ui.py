"""Check OpenAEC brand tokens and the real desktop shell in headless Edge."""
import os
import sys
from pathlib import Path

from browser_handoff import run_handoff


def luminance(rgb):
    values = [int(value) / 255 for value in rgb[4:-1].split(',')[:3]]
    linear = [value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in values]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(foreground, background):
    a, b = sorted((luminance(foreground), luminance(background)))
    return (b + 0.05) / (a + 0.05)


def check(page, _download):
    page.wait_for_selector('.app-shell.oa-app')
    logo = page.locator('.titlebar .app-icon')
    assert logo.get_attribute('src') == '/brand/openaec-symbol-transparent.svg'
    assert logo.evaluate('(image) => image.complete && image.naturalWidth > 0')
    assert logo.evaluate('(image) => image.getBoundingClientRect().height >= 32')
    assert page.locator('.edition-label').inner_text() == 'OpenAEC · trappen'
    for theme in ('light', 'dark', 'blueprint', 'high-contrast-light', 'high-contrast-dark'):
        page.evaluate('(theme) => document.documentElement.setAttribute("data-oa-theme", theme)', theme)
        values = page.evaluate('''() => {
          const css = getComputedStyle(document.documentElement);
          const token = name => css.getPropertyValue(name).trim();
          return {
            amber: token('--oa-brand-amber'), forge: token('--oa-brand-deep-forge'),
            body: token('--oa-font-body'), heading: token('--oa-font-heading'),
            panel: token('--oa-panel'), text: token('--oa-text'),
            secondary: token('--oa-text-secondary'), error: token('--oa-error'),
            accentText: token('--oa-accent-text'),
            titleFont: getComputedStyle(document.querySelector('.caption strong')).fontFamily,
            control: getComputedStyle(document.querySelector('.ribbon-command')).fontFamily,
          };
        }''')
        assert values['amber'].lower() == '#d97706', values
        assert values['forge'].lower() == '#36363e', values
        assert 'Inter' in values['body'] and 'Space Grotesk' in values['heading']
        assert 'Space Grotesk' in values['titleFont'] and 'Inter' in values['control']
        for key in ('text', 'secondary', 'error', 'accentText'):
            foreground = page.evaluate('''(name) => {
              const value=getComputedStyle(document.documentElement).getPropertyValue(name).trim();
              const el=document.createElement('span'); el.style.color=value; document.body.append(el);
              const color=getComputedStyle(el).color; el.remove(); return color;
            }''', {'text': '--oa-text', 'secondary': '--oa-text-secondary',
                   'error': '--oa-error', 'accentText': '--oa-accent-text'}[key])
            background = page.evaluate('''() => {
              const el=document.createElement('span');
              el.style.background=getComputedStyle(document.documentElement).getPropertyValue('--oa-panel');
              document.body.append(el); const color=getComputedStyle(el).backgroundColor; el.remove(); return color;
            }''')
            assert contrast(foreground, background) >= 4.5, (theme, key, foreground, background)
        print(f'OpenAEC Stylebook: {theme}, brand assets, fonts and text contrast OK')
        if os.getenv('OSS_STYLE_SCREENSHOT_DIR') and theme in ('light', 'dark'):
            target = Path(os.environ['OSS_STYLE_SCREENSHOT_DIR'])
            target.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(target / f'{theme}.png'))

    page.evaluate('document.documentElement.setAttribute("data-oa-theme", "dark")')
    page.get_by_role('tab', name='Werkstroom Start').click()
    page.get_by_label('Praktijkvoorbeelden').select_option('AA-BK-3110')
    page.get_by_role('tab', name='Houtdetails', exact=True).click()
    page.get_by_label('Onderdeelgroep').select_option('quarterNewel')
    panel = page.get_by_role('region', name='Spil frezen')
    panel.wait_for()
    field = panel.locator('select').first
    colors = field.evaluate('''element => ({
      foreground: getComputedStyle(element).color,
      background: getComputedStyle(element).backgroundColor,
      expected: getComputedStyle(document.documentElement).getPropertyValue('--oa-field').trim()
    })''')
    assert contrast(colors['foreground'], colors['background']) >= 4.5, colors
    assert colors['background'] != 'rgb(255, 255, 255)', colors
    print('OpenAEC Stylebook: dark CAM controls use themed surfaces and readable text')


if __name__ == '__main__':
    run_handoff(sys.argv[1:], check)
