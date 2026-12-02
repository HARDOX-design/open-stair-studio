"""Verify the downloadable fit sample from the real AA post sheet in headless Edge."""
import json
import re
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from sys import argv
from tempfile import TemporaryDirectory
from threading import Thread
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


helpers = run_path(Path(__file__).with_name("verify-supplier-quarters-ui.py"))
root = Path(__file__).resolve().parents[1]
code = "AA-BK-3110"


def select_post(page, catalogue, hand, depth=12, terminal_angle=0):
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_label("Praktijkvoorbeelden").select_option(catalogue)
    if page.locator("#turn-direction").input_value() != hand:
        page.locator("#turn-direction").select_option(hand)
    housing = page.locator("#aa-housing-depth")
    if housing.input_value() != str(depth):
        housing.fill(str(depth))
        housing.press("Tab")
    if terminal_angle:
        page.locator("#quarter-line").select_option(index=15)
        angle = page.locator("#quarter-line-angle")
        angle.fill(str(terminal_angle))
        angle.press("Tab")
    page.get_by_role("tab", name="Houtdetails", exact=True).click()
    page.get_by_label("Onderdeelgroep").select_option("quarterNewel")
    field = page.get_by_label("Onderdeelmerk")
    marks = field.locator("option").evaluate_all("(options)=>options.map(o=>o.value)")
    return field, marks


def extract_points(svg_polygon):
    return [[float(v) for v in pair.split(",")] for pair in svg_polygon.get_attribute("points").split()]


def check_downloads(page, panel, folder, hand, depth):
    name = "linksom" if hand == "left" else "rechtsom"
    expect(panel).to_contain_text(name)
    folder.mkdir()
    zip_path = helpers["download"](page, panel.get_by_role("button", name="Download CNC-proefstuk (.zip)"), folder, ".zip")
    html = helpers["download"](page, panel.get_by_role("button", name="Opstelblad proefstuk (.html)"), folder, ".html")
    assert name in zip_path.name and code in zip_path.name
    with ZipFile(zip_path) as bundle:
        assert bundle.testzip() is None
        assert bundle.read("OPSTELBLAD.html") == html.read_bytes()
        job = json.loads(bundle.read("proefstuk.cam.json"))
        assert job["modelCode"] == code and job["hand"] == hand
        assert {p["key"] for p in job["parts"]} == {"spil-B","trede-15","sluitbord"}
        programs = []
        for part in job["parts"]:
            for setup in part["setups"]:
                stem = f'{name}-{part["key"]}-{setup["id"]}'
                commands = bundle.read(stem+".ngc").decode()
                assert "G54" in commands and commands.rstrip().endswith("M2")
                assert "ENTITIES" in bundle.read(stem+".dxf").decode()
                programs.append(stem+".ngc")
                if part["key"] == "spil-B":
                    cuts = [float(v) for v in re.findall(r"^G1 Z(-[\d.]+)",commands,re.M)]
                    assert abs(min(cuts)+depth) < .001
        assert set(programs)=={entry for entry in bundle.namelist() if entry.endswith(".ngc")}
    panel.locator("details summary").click()
    overview = panel.get_by_role("img", name="Bovenaanzicht proefmontage "+name)
    expect(overview).to_be_visible()
    positions = {}
    for part in job["parts"]:
        positions[part["key"]] = extract_points(overview.locator("polygon."+part["key"]))
        assert positions[part["key"]] == [[p["x"], -p["y"]] for p in part["plan"]]
        expect(panel.get_by_role("row").filter(has_text=part["sourceId"])).to_have_count(1)
        panel.get_by_label("Opspanning proefdeel").select_option(part["key"])
        setup = panel.get_by_role("img", name="G54-opstelling "+part["name"])
        expect(setup).to_be_visible()
        assert float(setup.locator("rect").get_attribute("height")) == part["stock"]["width"]
        if part["key"] == "spil-B":
            expect(setup.locator("polygon.floor")).to_have_count(len(part["setups"][0]["operations"]))
        else:
            pts = extract_points(setup.locator("polygon:not(.floor)"))
            assert pts == [[p["x"], -p["y"]] for p in part["setups"][0]["contour"]]
            if depth==8 and part["key"]=="sluitbord":
                back = extract_points(setup.locator("polygon.floor"))
                assert back == [[p["x"], -p["y"]] for p in part["setups"][0]["floorContour"]]
                assert pts != back
    return positions


def check(page, folder):
    outlines = {}
    for hand,depth in [("left",12),("right",12),("left",8)]:
        choose, marks = select_post(page,code,hand,depth,terminal_angle=.1 if depth==8 else 0)
        choose.select_option(next(v for v in marks if v.endswith("-SP-A")))
        panel = page.get_by_role("region", name="CNC-proefstuk van spil B")
        expect(panel).to_have_count(0)
        choose.select_option(next(v for v in marks if v.endswith("-SP-B")))
        expect(panel).to_be_visible()
        if hand=="left" and depth==12:
            machine = page.get_by_role("region",name="Spil frezen")
            machine.locator("details.machine summary").click()
            bit = machine.get_by_label("Freesdiameter (mm)",exact=True)
            bit.fill("0")
            bit.press("Tab")
            for b in panel.get_by_role("button").all():
                expect(b).to_be_disabled()
            machine.get_by_role("button",name="Herstel invoer").click()
            machine.locator("details.machine summary").click()
        outlines[(hand,depth)] = check_downloads(page,panel,folder/(hand+str(depth)),hand,depth)
    assert outlines[("left",12)] != outlines[("right",12)]
    assert outlines[("left",12)]["trede-15"] != outlines[("left",8)]["trede-15"]
    choose, marks = select_post(page,code,"left",depth=0)
    choose.select_option(next(v for v in marks if v.endswith("-SP-B")))
    invalid = page.get_by_role("region",name="CNC-proefstuk van spil B")
    expect(invalid.get_by_role("alert")).to_be_visible()
    expect(invalid.get_by_role("button",name="Download CNC-proefstuk (.zip)")).to_be_disabled()
    for other in ("AA-BK-3210","AA-OK-3010"):
        choose, marks = select_post(page,other,"left")
        choose.select_option(next(v for v in marks if v.endswith("-SP-B")))
        expect(page.get_by_role("region",name="CNC-proefstuk van spil B")).to_have_count(0)
        expect(page.get_by_role("region",name="Spil frezen")).to_be_visible()


if __name__ == "__main__":
    dist = Path(argv[1]).resolve() if len(argv)>1 else root/"dist"
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),partial(helpers["QuietHandler"],directory=str(dist))) as server:
        worker = Thread(target=server.serve_forever,daemon=True)
        worker.start()
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel="msedge",headless=True) as browser:
                page = browser.new_page(viewport={"width":1440,"height":960})
                errors = []
                page.on("pageerror",lambda e: errors.append(str(e)))
                page.on("dialog",lambda d:d.accept())
                page.goto(f"http://127.0.0.1:{server.server_port}")
                check(page,Path(tmp))
                assert not errors,errors
        finally:
            server.shutdown()
            worker.join()
    print("Drie proefpakketten rechtstreeks uit het spilblad geopend. Beide handen, gewijzigde insteek, G54-aanzichten en blokkade bij ongeldig gereedschap gecontroleerd.")
