"""Headless Edge round trip through real project downloads."""
from pathlib import Path
import json
import os
import sys
import zipfile
from playwright.sync_api import expect
from browser_handoff import run_handoff
from ifcx_project import read_design, confirm_ifcx


def check(page, download):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.set_default_timeout(20000)
    upload = page.locator('input[accept*=".oss.json"]')
    upload.set_input_files('examples/bim-steektrap-vergelijking.oss.json')
    height = page.locator('#floor-height')
    expect(height).to_have_value('3000')
    first = download('Opslaan', '.ifcx')
    original = json.loads(first.read_text(encoding='utf8'))
    assert any('usd::usdgeom::mesh' in n['attributes'] for n in original['data'])
    upload.set_input_files(first)
    confirm_ifcx(page)
    height.fill('3020')
    height.press('Tab')
    page.get_by_role('tab', name='Werkstroom Start').click()
    page.get_by_role('button', name='Opslaan als', exact=True).click()
    page.get_by_label('Bestandsnaam', exact=True).fill('Herzien')
    updated = download('Bestand opslaan', '.ifcx')
    assert updated.name == 'Herzien.ifcx'
    assert read_design(updated.read_text(encoding='utf8'))['stair']['floorHeight'] == 3020
    upload.set_input_files(updated)
    confirm_ifcx(page)
    expect(height).to_have_value('3020')
    page.get_by_role('tab', name='Werkstroom BIM').click()
    archive = download('IFCX Explorer ZIP', '.zip')
    with zipfile.ZipFile(archive) as z:
        assert read_design(z.read('project.ifcx'))['stair']['floorHeight'] == 3020
        assert 'manifest.json' in z.namelist()
        if folder := os.getenv('OSS_IFCX_TEST_OUTPUT'):
            target = Path(folder)
            target.mkdir(parents=True, exist_ok=True)
            (target / 'edited.zip').write_bytes(archive.read_bytes())
            (target / 'edited.ifcx').write_bytes(z.read('project.ifcx'))
    upload.set_input_files('examples/ST-01-coordinatiemodel.ifcx')
    dialog = page.get_by_role('dialog', name='IFCX-bestandsdetails')
    expect(dialog).to_contain_text('Alleen ter inzage')
    dialog.get_by_role('button', name='Sluiten').click()
    assert not errors, errors
    print('IFCX project, edit, save as, reopen, Explorer and read-only reference passed')


if __name__ == '__main__':
    run_handoff(sys.argv[1:], check)
