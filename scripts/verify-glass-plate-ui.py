"""Exercise and export the glass plate example through the desktop web UI in headless Edge.

uv run --python 3.12 --with playwright --with pypdf python scripts/verify-glass-plate-ui.py
"""
from ifcx_project import confirm_ifcx, read_design
import argparse
import io
import json
import os
import socket
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import URLError
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile

from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[1]
TIMEOUT = 180000
MEASURES = ('Maximale hoofdtrekspanning', 'Grootste absolute verplaatsing', 'Maximale banddruk')
PANELS = ('treden', 'eindplaat')
STATES = ('intact', 'residual')


@contextmanager
def server(url, build_dir):
    if url:
        yield url
        return
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    url = f'http://127.0.0.1:{port}'
    vite = ['node', 'node_modules/vite/bin/vite.js']
    flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
    if build_dir:
        subprocess.run([*vite, 'build', '--outDir', build_dir], cwd=ROOT, check=True,
                       creationflags=flags, capture_output=True)
    command = vite + (['preview', '--outDir', build_dir] if build_dir else [])
    command += ['--host', '127.0.0.1', '--port', str(port), '--strictPort']
    with subprocess.Popen(command, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                          creationflags=flags) as process:
        try:
            for _ in range(100):
                try:
                    with urlopen(url, timeout=1):
                        break
                except (URLError, TimeoutError):
                    if process.poll() is not None:
                        raise RuntimeError(f'Vite exited with status {process.returncode}')
                    time.sleep(.2)
            else:
                raise RuntimeError('Vite did not start')
            yield url
        finally:
            process.terminate()


def download(page, button, folder):
    with page.expect_download(timeout=TIMEOUT) as event:
        button.click()
    path = folder / event.value.suggested_filename
    event.value.save_as(path)
    return path


def numeric_row(sheet, label):
    row = sheet.get_by_role('row').filter(has=sheet.page.get_by_role('button', name=label, exact=True))
    cells = row.locator('td')
    expect(cells.nth(1)).not_to_have_text('—', timeout=TIMEOUT)
    return tuple(float(cells.nth(i).inner_text().replace('.', '').replace(',', '.')) for i in (1, 2, 3))


def change_input(field, value):
    field.fill(value)
    field.press('Tab')
    expect(field).to_have_value(value)


def make_page(browser, url, errors):
    page = browser.new_page(viewport={'width': 1600, 'height': 1080})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.goto(url)
    return page


def select(sheet, panel, state):
    sheet.get_by_label('Plaat voor berekening').select_option(panel)
    sheet.get_by_label('Glastoestand').select_option(state)


def exports(page, project, folder, values):
    work = page.locator('.well-work')
    page.locator('input[type=file][accept*=".oss.json"]').set_input_files(project)
    confirm_ifcx(page)
    expect(page.locator('#well-mark')).to_have_value('GL-15')
    # Direct export from a fresh browser context must run the analysis without opening the sheet.
    ifc = download(page, work.get_by_role('button', name='Ontwerp als IFC4', exact=True), folder)
    ifcx = download(page, work.get_by_role('button', name='Ontwerp als IFCX alpha', exact=True), folder)
    step = ifc.read_text(encoding='utf-8')
    assert 'ISO-10303-21' in step and 'IFC4' in step
    data = json.loads(ifcx.read_text(encoding='utf-8'))['data']
    nodes = {n['Tag']: n for row in data if (n := row.get('attributes', {}).get('openaec::ifc4::element', {})).get('Tag')}
    for panel, tag in (('treden', 'trede-01-glas-1'), ('eindplaat', 'eindplaat-glas-3')):
        sets = nodes['GL-15/' + tag]['propertySets']
        for state in STATES:
            prefix = f'OSS_Glasplaat_{panel}_{state}_'
            assert sum(k.startswith(prefix) for k in sets) == 10
            for key in (k for k in sets if k.startswith(prefix)):
                assert key in step, key
            result = sets[prefix + 'front-middle']
            assert result['Rekenstatus']['value'] == 'solved', result
            for name, shown in zip(MEASURES, values[(panel, state)]):
                assert abs(result[name]['value'] - shown) <= .00051, (name, result[name], shown)
    return ifc, ifcx


def check(browser, url, folder, archive, screenshot):
    errors = []
    page = make_page(browser, url, errors)
    page.get_by_role('tab', name='Werkstroom Start').click()
    page.locator('#example-glass-plate-analysis').click()
    sheet = page.get_by_role('region', name='Plaatberekening glas')
    expect(sheet).to_be_visible()
    expect(sheet.locator('header')).to_contain_text('GL-15')
    expect(sheet.locator('.detail')).to_contain_text('Nog te berekenen')
    sheet.get_by_role('button', name='Platen doorrekenen').click()
    values = {}
    for panel in PANELS:
        for state in STATES:
            select(sheet, panel, state)
            middle = numeric_row(sheet, 'Neus · midden')
            values[panel, state] = middle
            expect(sheet.locator('tbody tr')).to_have_count(10)
            for label in ('Neus · linkerhoek', 'Achterrand · rechterhoek', 'Plaatveld · midden', 'Neus · midden'):
                button = sheet.get_by_role('button', name=label, exact=True)
                button.click()
                expect(button).to_have_attribute('aria-pressed', 'true')
                expect(sheet.locator('.detail h3')).to_have_text(label)
            print(f'{panel} {state}, neusmidden: {middle}', flush=True)
    if screenshot:
        screenshot.parent.mkdir(parents=True, exist_ok=True)
        sheet.locator('header').scroll_into_view_if_needed()
        page.screenshot(path=screenshot)

    selected_stress = sheet.locator('tbody tr.chosen td').nth(1).inner_text()
    page.evaluate('window.print = () => { window.__sheetPrinted = true; }')
    sheet.get_by_role('button', name='Plaatblad afdrukken').click()
    page.wait_for_function('window.__sheetPrinted')
    pdf = PdfReader(io.BytesIO(page.pdf(print_background=True, prefer_css_page_size=True)))
    pages = [p.extract_text() or '' for p in pdf.pages]
    printed = ' '.join(pages)
    for label in ('GL-15', 'Plaatberekening glas', 'Vlaklast', 'Neus', 'Na breuk', selected_stress):
        assert label in printed, (label, printed[:550])
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    assert all(page_text.strip() for page_text in pages), 'Blank page in plate sheet'
    print(f'{len(pages)} PDF page(s) checked', flush=True)
    project = download(page, page.get_by_role('button', name='Opslaan', exact=True), folder)
    instance = read_design(project.read_text(encoding='utf-8'))['stairwell']['instances'][0]
    assert instance['mark'] == 'GL-15' and instance['params']['glassPlateMethod'] == 'internal'

    select(sheet, 'treden', 'intact')
    sheet.locator('summary').click()
    field = sheet.locator('#plate-input-designP')
    change_input(field, '0')
    expect(sheet.locator('.detail')).to_contain_text('Invoer aanvullen')
    expect(sheet.locator('tbody tr.chosen td').nth(1)).to_have_text('—')
    expect(sheet.get_by_role('button', name='Platen doorrekenen')).to_be_disabled()
    change_input(field, str(float(instance['params']['designP']) * .75))
    expect(sheet.locator('.detail')).to_contain_text('Nog te berekenen')
    expect(sheet.locator('tbody tr.chosen td').nth(1)).to_have_text('—')
    sheet.locator('summary').click()
    sheet.get_by_role('button', name='Platen doorrekenen').click()
    changed = numeric_row(sheet, 'Neus · midden')
    assert changed[0] < values['treden', 'intact'][0], changed
    page.context.close()

    fresh = make_page(browser, url, errors)
    ifc, ifcx = exports(fresh, project, folder, values)
    work = fresh.locator('.well-work')
    work.get_by_role('button', name='Plaatberekening', exact=True).click()
    assert numeric_row(fresh.locator('.plate-sheet'), 'Neus · midden') == values['treden', 'intact']
    fresh.context.close()
    assert not errors, errors
    if archive:
        archive.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(archive, 'w', ZIP_DEFLATED) as bundle:
            for artifact in (project, ifc, ifcx):
                bundle.write(artifact, artifact.name)
        with ZipFile(archive) as bundle:
            assert bundle.testzip() is None and len(bundle.namelist()) == 3
        print(archive, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    servers = parser.add_mutually_exclusive_group()
    servers.add_argument('--url', help='existing development or preview server (default starts an isolated Vite server)')
    servers.add_argument('--production', action='store_true', help='use a new, isolated production build')
    parser.add_argument('--archive', type=Path, help='write the checked project, IFC4 and IFCX downloads as a ZIP')
    parser.add_argument('--screenshot', type=Path)
    args = parser.parse_args()
    with TemporaryDirectory() as tmp, server(args.url, Path(tmp)/'dist' if args.production else None) as host, sync_playwright() as playwright:
        with playwright.chromium.launch(channel='msedge', headless=True) as edge:
            check(edge, host, Path(tmp), args.archive, args.screenshot)
