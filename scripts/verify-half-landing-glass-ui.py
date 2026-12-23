"""Check the source examples through the project controls in a separate headless profile."""
import json
import csv
from zipfile import ZipFile, ZIP_DEFLATED
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def edit(page, selector, value):
    field = page.locator(selector)
    field.fill(value)
    field.press('Tab')
    expect(field).to_have_value(value)


def save(page, folder):
    with page.expect_download() as event:
        page.get_by_role('button', name='Opslaan', exact=True).click()
    result = folder / event.value.suggested_filename
    event.value.save_as(result)
    return result


def open_file(page, path):
    page.locator('input[type=file][accept*=".oss.json"]').set_input_files(path)


def check(page, folder):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(sys.argv[1])
    page.get_by_role('tab', name='Werkstroom Start').click()
    page.locator('#example-stairplan-half-landing').click()
    offset = page.locator('#return-flight-offset')
    hand = page.locator('#turn-direction-landing')
    expect(offset).to_have_value('40')
    expect(page.locator('#landing-length')).to_have_value('864')
    expect(hand).to_have_value('right')
    hand.select_option('left')
    edit(page, '#return-flight-offset', '-30')
    timber = save(page, folder)
    data = json.loads(timber.read_text(encoding='utf-8'))['stair']
    assert (data['turnDirection'], data['returnFlightOffset']) == ('left', -30)
    edit(page, '#return-flight-offset', '0')
    open_file(page, timber)
    expect(offset).to_have_value('-30')
    expect(hand).to_have_value('left')

    page.locator('#ontwerp-type').select_option('glass')
    expect(page.locator('#well-glassArrival')).to_have_value('landing')
    expect(page.locator('#well-glassEndDepth')).to_have_count(0)
    depth = page.locator('#well-glassPlateDepth')
    expect(depth).to_have_value('')
    edit(page, '#well-going', '254')
    expect(depth).to_have_attribute('placeholder', 'Automatisch · 249')
    edit(page, '#well-glassPlateDepth', '266.99')
    edit(page, '#well-width', '1022.64')
    edit(page, '#well-going', '258')
    expect(depth).to_have_value('266.99')
    glass = save(page, folder)
    data = json.loads(glass.read_text(encoding='utf-8'))
    active = next(i for i in data['stairwell']['instances'] if i['id']==data['designSelection'])
    assert [active['params'][k] for k in ('going','glassPlateDepth','width')] == [258,266.99,1022.64]
    edit(page, '#well-glassPlateDepth', '')
    expect(depth).to_have_attribute('placeholder', 'Automatisch · 253')
    open_file(page, glass)
    expect(depth).to_have_value('266.99')
    expect(page.locator('#well-going')).to_have_value('258')
    page.get_by_role('tab', name='Werkstroom Start').click()
    page.locator('#example-staircon-glass').click()
    expect(page.locator('#well-going')).to_have_value('254')
    expect(depth).to_have_value('266.99')
    expect(page.locator('#well-width')).to_have_value('1022.64')
    expect(page.locator('#well-mark')).to_have_value('GL-15')
    expect(page.locator('#well-glassArrival')).to_have_value('floorPlate')
    expect(page.locator('#well-glassEndDepth')).to_have_value('79.52')
    expect(page.locator('#well-landingDepth')).to_have_count(0)
    expect(page.locator('#well-glassFloorOverlap')).to_have_value('38.1')
    workspace = page.locator('.well-work')
    workspace.get_by_role('button', name='Onderdelen', exact=True).click()
    row = workspace.get_by_role('row').filter(has=page.get_by_role('cell', name='trede-01-glas-1', exact=True))
    expect(row).to_contain_text('266,99 × 1.022,64 × 20')
    end_row=workspace.get_by_role('row').filter(has=page.get_by_role('cell',name='eindplaat-glas-3',exact=True))
    expect(end_row).to_contain_text('79,52 × 1.022,64 × 20')
    with page.expect_download() as export:
        workspace.get_by_role('button', name='Onderdelen als CSV').click()
    with export.value.path().open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.reader(f, delimiter=';'))
    assert any('trede-01-glas-1' in fields and {'266,99','1022,64'}.issubset(fields) for fields in rows)
    with page.expect_download() as export:
        workspace.get_by_role('button', name='Ontwerp als IFCX alpha').click()
    layer = json.loads(export.value.path().read_text(encoding='utf-8'))
    pane = next(n for n in layer['data'] if n['attributes'].get('openaec::ifc4::element', {}).get('Tag')=='GL-15/trede-01-glas-1')
    size = pane['attributes']['openaec::ifc4::element']['propertySets']['OSS_Plaatmaat']
    assert abs(size['Plaatdiepte']['value']-266.99)<.001
    end_tag='GL-15/eindplaat-glas-3'
    end_node=next(n for n in layer['data'] if n['attributes'].get('openaec::ifc4::element',{}).get('Tag')==end_tag)
    sets=end_node['attributes']['openaec::ifc4::element']['propertySets']
    assert sets['OSS_Eindplaat']['Overlap met vloer']['value']==38.1
    check=sets['OSS_ConstructieveToets_eindplaat-neusoplegging']
    assert ' · ' in check['Deeltoets']['value'] and check['Status']['value']=='Open'
    if len(sys.argv)>2:
        ifcx=export.value.path()
        with page.expect_download() as ifc:
            workspace.get_by_role('button',name='Ontwerp als IFC4',exact=True).click()
        destination=Path(sys.argv[2]);destination.parent.mkdir(parents=True,exist_ok=True)
        with ZipFile(destination,'w',ZIP_DEFLATED) as archive:
            archive.write(ifcx,export.value.suggested_filename)
            archive.write(ifc.value.path(),ifc.value.suggested_filename)

    end_depth='#well-glassEndDepth'
    edit(page, end_depth, '118')
    edit(page, '#well-glassFloorOverlap', '76.58')
    expect(end_row).to_contain_text('118 × 1.022,64 × 20')
    for title,fields in [
        ('Constructie · belastingen',{'designBasis':'Regressie UI','designG':'2','designQ':'3','designP':'1.2','designLimit':'5'}),
        ('Constructie · plaatbewijs aankomst',{'glassEdgeArrivalReport':'Proefdossier UI A','glassEdgeArrivalRd':'2','glassEdgeArrivalMovement':'1.5'})
    ]:
        page.get_by_text(title,exact=True).click()
        for key,value in fields.items():
            edit(page,'#well-'+key,value)
    page.locator('#confirm-edge-arrival').click()
    expect(page.locator('#confirm-edge-arrival')).to_be_disabled()
    saved=save(page,folder)
    edit(page,end_depth,'120')
    expect(page.locator('#confirm-edge-arrival')).to_be_enabled()
    expect(page.get_by_text('De uitvoering, belasting of rapportgegevens zijn gewijzigd.',exact=False)).to_be_visible()
    open_file(page,saved)
    expect(page.locator(end_depth)).to_have_value('118')
    expect(page.locator('#confirm-edge-arrival')).to_be_disabled()
    workspace.get_by_role('button',name='Berekening',exact=True).click()
    calc=workspace.get_by_role('region',name='Constructieve berekening')
    proof=calc.get_by_role('row').filter(has=page.get_by_text('Eindplaat aan verdiepingsvloer · randmidden en vrije hoek',exact=True))
    expect(proof.get_by_role('cell',name='Voldoet',exact=True)).to_be_visible()
    assert not errors, errors
    print('Edge headless: sources opened, independent end/tread dimensions, component schedule, CSV, IFCX and report confirmation/reassessment checked.')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as p:
        with p.chromium.launch(channel='msedge', headless=True) as browser:
            check(browser.new_page(viewport={'width':1440, 'height':920}), Path(tmp))
