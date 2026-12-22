"""Test the example and the on-screen machining sheets in a headless WebView-compatible browser."""
from ifcx_project import confirm_ifcx, read_design
import json
import re
import sys
from io import BytesIO
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from playwright.sync_api import expect
from browser_handoff import run_handoff


def check(page, download):
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.get_by_role('tab', name='Werkstroom Start').click()
    page.get_by_role('button', name='Halfslag met gebogen bomen').click()
    hand = 'right' if '--right' in sys.argv[3:] else 'left'
    hand_label = 'rechtsom' if hand == 'right' else 'linksom'
    page.locator('#turn-direction').select_option(hand)
    tab = page.get_by_role('tab', name='Lamineermallen', exact=True)
    tab.click()
    sheet = page.locator('.plan-lamination-sheet')
    beam = sheet.get_by_label('Gebogen wang')
    marks = beam.locator('option').evaluate_all('options=>options.map(o=>o.value)')
    assert len(marks) == 2
    cmds = page.locator('#stair-ribbon-panel')
    bim = page.get_by_role('tab', name='Werkstroom BIM')

    def exchange(folder):
        for label, ext in [('IFC4 exporteren', '.ifc'), ('IFCX alpha', '.ifcx')]:
            file = download(cmds.get_by_role('button', name=label), ext)
            data = file.read_text(encoding='utf-8')
            assert all(key in data for key in ('OSS_PlatgebogenTrapboom', 'ZichtspelingPerFlank_mm',
                       'MaxExtraRuimteZichtzijde_mm', 'PunthoekZichtfrees_rad', 'VrijloopRugZichtlamel_mm')), ext
            if folder:
                folder.mkdir(parents=True, exist_ok=True)
                (folder / file.name).write_bytes(file.read_bytes())

    with PdfWriter() as pdf:
        for mark in marks:
            beam.select_option(mark)
            expect(sheet).to_contain_text(mark)
            expect(sheet.get_by_role('heading', name='Persopstelling in plattegrond')).to_be_visible()
            expect(sheet.get_by_role('alert')).to_have_count(0)
            assert 'ENTITIES' in download(sheet.get_by_role('button', name='Persopstelling DXF'), '.dxf').read_text()
            dxf = download(sheet.get_by_role('button', name='Onderdeel-DXF'), '.dxf').read_text()
            assert all(layer in dxf for layer in ('OSS-ZICHTMOND-TREDE', 'OSS-ZICHTMOND-STOOTBORD', 'OSS-V-RUGOPENING'))
            finish = download(sheet.get_by_role('button', name='LinuxCNC 1 · zichtvensters'), '_01-zichtvensters-V.ngc').read_text()
            outline = download(sheet.get_by_role('button', name='LinuxCNC 2 · buitencontour'), '_02-buitencontour.ngc').read_text()
            assert 'Visible side DOWN' in finish and '(V window ' in finish and '(V window ' not in outline
            assert all('G54' in nc and nc.strip().endswith('M2') for nc in [finish, outline])
            detail = sheet.locator('.mouth-detail')
            head = detail.get_by_label('Huis in het zichtvlak')
            representative = head.input_value()
            expect(detail).to_contain_text('0,2 mm')
            heads = head.locator('option').evaluate_all('items=>items.map(o=>[o.value,o.textContent])')
            for kind in ['Stootbord', 'Trede']:
                head.select_option(next(value for value, label in heads if label.startswith(kind)))
                expect(detail).to_contain_text(kind+'kop')
            step = representative.removesuffix('-SB')
            detail_id = step if mark == marks[0] else step+'-SB'
            if detail_id not in {value for value, _ in heads}:
                detail_id = representative
            head.select_option(detail_id)
            part = sheet.get_by_label('Onderdeel voor DXF en CNC')
            plies = part.locator('optgroup[label="Lamellen"] option').evaluate_all('items=>items.map(o=>o.value)')
            part.select_option(plies[1])
            expect(sheet.get_by_role('button', name=re.compile('^LinuxCNC'))).to_have_count(1)
            part.select_option(plies[0])
            data = page.pdf(prefer_css_page_size=True, print_background=True, display_header_footer=True,
                            header_template='<span></span>', footer_template='<div style="font:8px sans-serif;width:100%;text-align:right;margin-right:12mm">'
                            + mark + ' · '+hand_label+' · <span class="pageNumber"></span> / <span class="totalPages"></span></div>')
            pages = PdfReader(BytesIO(data)).pages
            texts = [p.extract_text() for p in pages]
            assert mark in texts[0] and any('Uitzetstaat malribben' in t for t in texts)
            assert any('Aansluiting op de zichtzijde' in t for t in texts)
            assert any('rugzijde boven' in t for t in texts)
            pdf.append(BytesIO(data), outline_item=mark)
        if out:
            pdf.write(out / 'Zichtaansluitingen-HT-03.pdf')
    for direction in ('left' if hand == 'right' else 'right', hand):
        page.locator('#turn-direction').select_option(direction)
        expect(sheet).to_contain_text('rechtsom' if direction == 'right' else 'linksom')
    page.locator('#winder-curve-side').select_option('outer')
    expect(beam.locator('option')).to_have_count(1)
    page.locator('#winder-curve-side').select_option('both')
    expect(beam.locator('option')).to_have_count(2)
    page.get_by_role('tab', name='Werkstroom Start').click()
    project = download(cmds.get_by_role('button', name='Project opslaan'), '.ifcx')
    assert read_design(project.read_text(encoding='utf-8'))['stair']['winderCurveSide'] == 'both'
    assert read_design(project.read_text(encoding='utf-8'))['stair']['turnDirection'] == hand
    page.get_by_role('tab', name='Werkstroom Werkvoorbereiding').click()
    csv = download(cmds.get_by_role('button', name='Onderdelen naar CSV'), '.csv')
    assert 'Zaaglengten per lamel mm (vanaf tredekant)' in csv.read_text(encoding='utf-8-sig')
    bim.click()
    exchange(out)
    if out:
        for file in [csv, project]:
            (out / file.name).write_bytes(file.read_bytes())
    page.locator('input[type="file"][accept*=".oss.json"]').set_input_files(project)
    confirm_ifcx(page)
    expect(page.locator('#ontwerp-type')).to_have_value('half_winder')
    expect(page.locator('#winder-curve-side')).to_have_value('both')
    if out:
        surface = page.locator('.surface')
        expect(surface).to_have_attribute('data-backend', re.compile('WebGPU|WebGL2'))
        page.get_by_role('button', name='Isometrisch overzicht').click()
        expect(page.locator('.toast')).to_have_count(0)
        canvas = surface.locator('canvas')
        canvas.screenshot(path=out / 'Halfslag-HT-03.png', animations='disabled')
    page.locator('#ontwerp-type').select_option('quarter_winder')
    page.locator('#turn-direction').select_option('right')
    tab.click()
    expect(sheet).to_contain_text('rechtsom')
    expect(beam.locator('option')).to_have_count(2)
    assert not errors, errors
    print('Voorbeeld, spiegeling, wangkeuze, twee PDF-werkbladen, NC, DXF, CSV, project, IFC4 en IFCX vanuit de app gecontroleerd.')


if __name__ == '__main__':
    run_handoff([sys.argv[1]], check)
