"""Reopen the four De Vries examples in Edge and post the parts from their worksheets."""
import json
import re
import sys
from pathlib import Path

import ezdxf
import pymupdf
from playwright.sync_api import expect, sync_playwright


def save(page, button, path):
    with page.expect_download() as result:
        button.click()
    result.value.save_as(path)


def button(page, name):
    return page.get_by_role('button', name=name, exact=True)


def print_sheet(page, file, required):
    page.pdf(path=file, print_background=True, prefer_css_page_size=True)
    with pymupdf.open(file) as document:
        text=' '.join(' '.join(p.get_text().split()) for p in document)
        assert all(term in text for term in required), (file.name, text)
        if not file.name.endswith('-opstellingen.pdf'):
            assert len(document)==1, file.name
    return text


def check(page, project, out, tread_id):
    out.mkdir(parents=True, exist_ok=True)
    board_id=tread_id+'-SB'
    page.locator('input[accept*=".oss.json"]').set_input_files({
        'name':'proef.oss.json','mimeType':'application/json','buffer':json.dumps(project).encode()
    })
    page.get_by_role('tab', name='Werkstroom Werkvoorbereiding').click()
    button(page,'Houtdetails en profielen').click()
    page.get_by_label('Onderdeelgroep').select_option('riser')
    page.get_by_label('Onderdeelmerk').select_option(board_id)
    display=page.locator('.timber-shop article.paper')
    expect(display.locator('polyline.cut')).to_have_count(1)
    print_sheet(page,out/(board_id+'.pdf'),[board_id,'Zaagsnede aan de spilzijde',tread_id])
    dxf_file=out/(board_id+'.dxf')
    save(page,button(page,'Detail-DXF'),dxf_file)
    drawing=ezdxf.readfile(dxf_file)
    assert drawing.units==4 and not drawing.audit().errors
    body=drawing.modelspace().query('LWPOLYLINE[layer=="OSS-OMTREK"]').first
    cut,=drawing.modelspace().query('LWPOLYLINE[layer=="OSS-SPILKOP-SNEDE"]')
    a,b=list(cut.get_points('xy'))
    outline=list(body.get_points('xy'))
    # This annotation must be a physical saw edge of the complete polygon.
    def equal(u,v):
        return abs(u[0]-v[0])+abs(u[1]-v[1]) < .001
    assert any((equal(u,a) and equal(v,b)) or (equal(u,b) and equal(v,a))
               for u,v in zip(outline,outline[1:]+outline[:1])), (board_id,a,b,outline)
    button(page,'Stootbord frezen').click()
    setups=page.get_by_label('Opspanning',exact=True)
    expect(setups).to_be_visible()
    corner_programs=0
    for i,option in enumerate(setups.locator('option').all()):
        setup_id=option.get_attribute('value')
        setups.select_option(setup_id)
        path=out/(board_id+'__'+setup_id+'.ngc')
        save(page,page.locator('section.board-setup').nth(i).get_by_role('button',name='LinuxCNC-programma (.ngc)'),path)
        code=path.read_text(encoding='ascii')
        assert board_id in code and 'G54' in code and 'M2' in code and re.search(r'^G1 X',code,re.M)
        if '(Newel-side cut through full riser height)' in code:
            assert 'zaagsnede aan de spilzijde' in option.inner_text()
            corner_programs+=1
    assert corner_programs==1, board_id
    print_sheet(page,out/(board_id+'-opstellingen.pdf'),[board_id,'Eindpunten kopvlak','G54','zaagsnede aan de spilzijde'])
    page.get_by_role('tab',name='Onderdelen',exact=True).click()
    button(page,'Tredeblad').click()
    page.locator('#wvb-tread').select_option(tread_id)
    save(page,button(page,'Tredecontour DXF'),out/(tread_id+'.dxf'))
    print_sheet(page,out/(tread_id+'.pdf'),[tread_id])
    button(page,'Trede frezen').click()
    save(page,button(page,'Tredeprogramma (.ngc)'),out/(tread_id+'.ngc'))
    filename=out/(tread_id+'.cam.json')
    save(page,button(page,'Trede-CAM (.json)'),filename)
    assert json.loads(filename.read_text(encoding='utf-8'))['partId']==tread_id


if __name__=='__main__':
    base=Path(sys.argv[2])
    with sync_playwright() as pw, pw.chromium.launch(channel='msedge',headless=True) as browser:
        page=browser.new_page(viewport={'width':1500,'height':950},accept_downloads=True)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('dialog',lambda d: d.accept())
        page.goto(sys.argv[1])
        for variant in ['upper','lower']:
            for hand in ['left','right']:
                case=base/(variant+'-'+hand)
                project=json.loads((case/'project.json').read_text(encoding='utf-8-sig'))
                mark=project['stair']['mark']+('-TD-09' if variant=='upper' else '-TD-07')
                out=case/'workshop'
                check(page,project,out,mark)
                if '--stock' in sys.argv[3:]:
                    project['joinery']['type']='none'
                    check(page,project,out/'bronvoorbeeld',mark)
                print(case.name,mark,'werkbladen, DXF en NC gecontroleerd',flush=True)
        assert not errors,errors
