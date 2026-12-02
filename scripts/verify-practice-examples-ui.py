"""Exercise Start > Praktijkvoorbeelden in an isolated headless Edge profile."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from math import dist as distance
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def download(page,label,extension):
    with page.expect_download() as pending:
        page.get_by_role("button",name=label,exact=True).click()
    exported=pending.value
    assert exported.failure() is None and exported.suggested_filename.endswith(extension)
    return exported.suggested_filename,exported.path().read_text(encoding="utf-8")


def verify_outer_housings(page):
    expected=[f"TK-01-TD-{i:02}" for i in range(3,14)]
    by_hand=[]
    for hand,mark in [("left","TK-01-WG-R2"),("right","TK-01-WG-L2")]:
        page.locator("#turn-direction").select_option(hand)
        page.locator("#cam-beam").select_option(mark)
        expect(page.locator("#cam-scope")).to_have_value("whole-beam")
        nc_name,nc=download(page,"LinuxCNC-programma (.ngc)",".ngc")
        job_name,contents=download(page,"CAM-pakket (.json)",".cam.json")
        job=json.loads(contents)
        assert mark in nc_name and mark in job_name and job["beam"]==mark
        assert job["fixture"]=="G54" and job["face"]=="inside" and job["parameters"]["toolDiameter"]==6
        assert "G21 G17 G90" in nc and nc.endswith("M5\nM2\n")
        assert job["scope"]["stockPocketCount"]==11 and [op["tread"] for op in job["operations"]]==expected
        pockets=nc.split("(Pocket ")[1:]
        assert len(pockets)==11
        frame=job["modelFrame"]
        contours=[]
        for op,commands in zip(job["operations"],pockets):
            assert commands.startswith(f'{op["id"]} / {op["tread"]})')
            assert op["depth"]==12 and op["zLevels"]==[-3,-6,-9,-12]
            assert all(f"G1 Z{z} F" in commands for z in op["zLevels"])
            assert len(op["rasterToolCentres"])>3 and len(op["offsetContour"])>=3
            outline=[]
            for point in op["contour"]:
                x,y,z=[frame["origin"][k]+point["x"]*frame["xAxis"][k]+point["y"]*frame["yAxis"][k] for k in "xyz"]
                outline.append((x,y if hand=="left" else -y,z))
            contours.append(outline)
        by_hand.append(contours)
    for left,right in zip(*by_hand):
        assert len(left)==len(right)
        assert all(min(distance(p,q) for q in right)<0.001 for p in left)


def verify_stringer_sheets(page):
    selector=page.locator("#sawn-wang")
    nc_label="LinuxCNC · wangcontour en sponningen"
    dxf_label="DXF · wangcontour en sponningen"
    for hand,name in [("left","linksom"),("right","rechtsom")]:
        page.locator("#turn-direction").select_option(hand)
        page.get_by_role("tab",name="Wangbladen",exact=True).click()
        expect(page.get_by_role("heading",name="Wangblad · contour en sponningen")).to_be_visible()
        expect(selector.locator("option")).to_have_count(4)
        page.get_by_role("tab",name="Werkstroom CNC").click()
        expect(page.get_by_role("heading",name="Wang frezen · contour en sponningen")).to_be_visible()
        tool=page.locator("#sawn-toolDiameter")
        expect(tool).to_have_value("4")
        marks=selector.locator("option").evaluate_all("(opts)=>opts.map(o=>o.value)")
        for mark in marks:
            selector.select_option(mark)
            nc_name,nc=download(page,nc_label,".ngc")
            dxf_name,dxf=download(page,dxf_label,".dxf")
            assert all(mark in path and name in path for path in [nc_name,dxf_name])
            assert "G21 G17 G90" in nc and nc.endswith("M2\n") and "OSS-WANG-EINDCONTOUR" in dxf
            if selector.locator("option:checked").inner_text().endswith(("onderkwart","bovenkwart")):
                assert "OSS-SPONNING-1-" in dxf and "(Rebate 1 depth " in nc
        selector.select_option(marks[0])
        tool.fill("6")
        tool.press("Tab")
        expect(page.get_by_role("button",name=nc_label)).to_be_disabled()
        expect(page.locator(".sawn-stringer-sheet [role=alert]")).to_contain_text("binnenhoek")
        assert "OSS-WANG-EINDCONTOUR" in download(page,dxf_label,".dxf")[1]
        tool.fill("4")
        tool.press("Tab")
        expect(page.get_by_role("button",name=nc_label)).to_be_enabled()
    page.get_by_role("button",name="Infrezingen toevoegen",exact=True).click()
    expect(page.get_by_role("heading",name="Tredehuizen frezen",exact=True)).to_be_visible()
    verify_outer_housings(page)
    page.get_by_role("tab",name="Wangbladen",exact=True).click()
    expect(page.get_by_role("heading",name="Wangbladen",exact=True)).to_be_visible()
    page.get_by_role("button",name="Zaagcontour en sponningen",exact=True).click()
    expect(selector.locator("option")).to_have_count(4)
    # Replace a modified project through the reference selector. Undo must
    # restore both geometry and the operator's CNC setup in a single action.
    page.get_by_role("tab",name="Werkstroom CNC").click()
    page.get_by_role("button",name="Zaagcontour en sponningen",exact=True).click()
    for field,value in [("#sawn-toolDiameter","6"),("#winder-corner-rebate","14")]:
        page.locator(field).fill(value)
        page.locator(field).press("Tab")
    page.locator("#reference-size").select_option("open-ifc")
    page.get_by_role("button",name="De Vries-voorbeeld toepassen").click()
    page.get_by_role("tab",name="Werkstroom CNC").click()
    expect(page.locator("#sawn-toolDiameter")).to_have_value("4")
    expect(page.locator("#winder-corner-rebate")).to_have_value("12")
    page.get_by_title("Ongedaan maken",exact=True).click()
    expect(page.locator("#sawn-toolDiameter")).to_have_value("6")
    expect(page.locator("#winder-corner-rebate")).to_have_value("14")
    page.get_by_role("button",name="De Vries-voorbeeld toepassen").click()
    page.locator("#lowerNewelEnabled").uncheck()
    expect(page.get_by_text("Voor dit welstuk heb je de open maatvaste tweekwartstrap",exact=False)).to_be_visible()
    page.locator("#lowerNewelEnabled").check()
    expect(page.locator("#floor-riser-thickness")).to_have_value("13")


dist = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1] / "dist"
if not (dist / "index.html").is_file():
    raise SystemExit("Bouw eerst de webapp met npm run build.")

examples = [
    ("OSS-HW-01", "Dichte houten steektrap met welstuk", "straight"),
    ("OSS-HW-02", "Open houten steektrap met welstuk", "straight"),
    ("S5QL6N", "Stairplan S5QL6N", "quarter_turn"),
    ("OSS-KB-01", "Kwartbordes met keepboom", "quarter_turn"),
    ("OSS-TK-01", "Tweekwart · open, 3140 × 984,372", "two_quarter_winder"),
    ("OSS-HT-REF", "Houten toegangstrappen", "loft"),
]
with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(dist))) as server:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as playwright, playwright.chromium.launch(channel="msedge", headless=True) as browser:
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("dialog", lambda dialog: dialog.accept())
            page.goto(f"http://127.0.0.1:{server.server_port}")
            for number, name, family in examples:
                page.get_by_role("tab", name="Werkstroom Start").click()
                select = page.get_by_label("Praktijkvoorbeelden")
                expect(select).to_be_visible()
                select.select_option(number)
                expect(page.locator(".document-name")).to_contain_text(name)
                expect(page.locator("#ontwerp-type")).to_have_value(family)
                if family == "quarter_turn":
                    expect(page.locator("#quarter-departure-offset")).to_have_value("-31")
                if number == "OSS-KB-01":
                    expect(page.locator("#stringer-left")).to_have_value("cut")
                    expect(page.locator("#stringer-right")).to_have_value("housed")
                    page.get_by_role("region", name="Opdrachten").get_by_role("button", name="Plattegrond", exact=True).click()
                    expect(page.locator(".plan-view .plan-landing")).to_have_count(1)
                    expect(page.locator(".plan-view .plan-tread")).to_have_count(11)
                if family == "two_quarter_winder":
                    expect(page.locator("#stair-riser-boards")).to_have_value("none")
                    expect(page.locator("#outer-depth")).to_have_value("984.372")
                    expect(page.locator("#reference-size")).to_have_value("open-ifc")
                    expect(page.locator("#outer-length")).to_have_value("3140")
                    expect(page.locator("#turn-direction")).to_have_value("left")
                    ribbon = page.get_by_role("region", name="Opdrachten")
                    ribbon.get_by_role("button", name="Plattegrond", exact=True).click()
                    treads = page.locator(".plan-view .plan-tread")
                    expect(treads).to_have_count(15)
                    expect(page.locator(".plan-view .winder-board")).to_have_count(10)
                    expect(page.locator(".plan-view .plan-newel")).to_have_count(2)
                    left = treads.first.get_attribute("points")
                    page.locator("#turn-direction").select_option("right")
                    expect(treads.first).not_to_have_attribute("points", left)
                    expect(treads).to_have_count(15)
                    ribbon.get_by_role("button", name="3D-model", exact=True).click()
                    expect(page.locator(".view-heading b")).to_have_text("3D-model")
                    expect(page.locator(".canvas-status")).to_contain_text("15 aantreden")
                    verify_stringer_sheets(page)
            assert not errors, errors
            print("Zes praktijkprojecten geopend. Open tweekwart: vijftien treden, twee spillen en alle vier wangen links/rechts inclusief DXF/NC, freeswijziging en wanghuizen gecontroleerd.")
    finally:
        server.shutdown()
        thread.join()
