"""Exercise the AA post sheet and its actual machine downloads in headless Edge."""
import json
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from sys import argv
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright


root = Path(__file__).resolve().parents[1]
helpers = run_path(Path(__file__).with_name("verify-supplier-quarters-ui.py"))
plans = json.loads((root / "src/aa-quarter-stock.json").read_text(encoding="utf-8"))


def check_blocking(panel):
    panel.locator("details.machine summary").click()
    nc = panel.get_by_role("button", name="Spilvlak frezen · LinuxCNC")
    flute = panel.get_by_label("Snijlengte (mm)", exact=True)
    original = flute.input_value()
    flute.fill("1")
    flute.press("Tab")
    expect(nc).to_be_disabled()
    expect(panel.get_by_role("alert").first).to_be_visible()
    flute.fill(original)
    flute.press("Tab")
    expect(nc).to_be_enabled()
    diameter = panel.get_by_label("Freesdiameter (mm)", exact=True)
    diameter.fill("0")
    diameter.press("Tab")
    expect(diameter).to_have_attribute("aria-invalid", "true")
    expect(nc).to_be_disabled()
    panel.get_by_role("button", name="Herstel invoer").click()
    expect(nc).to_be_enabled()
    panel.locator("details.machine summary").click()


def check(page, directory):
    save = helpers["download"]
    posts, faces = 0, 0
    seen_kinds = set()
    tapered_drawings = set()
    for code, source in plans.items():
        for hand in ("left", "right"):
            page.get_by_role("tab", name="Werkstroom Start").click()
            page.get_by_label("Praktijkvoorbeelden").select_option(code)
            expect(page.locator("#quarter-model")).to_have_value(code)
            page.locator("#turn-direction").select_option(hand)
            if hand == "right" and code in ("AA-BK-3110", "AA-OK-3010"):
                depth = page.locator("#aa-housing-depth")
                depth.fill("8")
                depth.press("Tab")
            page.get_by_role("tab", name="Houtdetails", exact=True).click()
            page.get_by_label("Onderdeelgroep").select_option("quarterNewel")
            choose_post = page.get_by_label("Onderdeelmerk")
            expect(choose_post.locator("option")).to_have_count(len(source["posts"]))
            for post in choose_post.locator("option").evaluate_all("(options)=>options.map(o=>o.value)"):
                choose_post.select_option(post)
                panel = page.get_by_role("region", name="Spil frezen")
                selector = panel.get_by_label("Spilvlak boven op de machine")
                expect(selector).to_be_visible()
                target = directory / hand / post
                target.mkdir(parents=True)
                if posts == 0:
                    check_blocking(panel)
                metadata = save(page, panel.get_by_role("button", name="Alle spilvlakken · CAM JSON"), target, ".cam.json")
                job = json.loads(metadata.read_text(encoding="utf-8"))
                assert job["postId"] == post and job["setups"], post
                expect(panel.get_by_text("De DXF toont de nominale huisopening", exact=False)).to_be_visible()
                assert "cornerReliefMm" in job and "wallToleranceMm" in job
                expect(selector.locator("option")).to_have_count(len(job["setups"]))
                for order, setup in enumerate(job["setups"], 1):
                    selector.select_option(setup["id"])
                    heading = panel.get_by_role("heading", name=f"Opspanning {order} van", exact=False)
                    expect(heading).to_contain_text(setup["label"])
                    expect(heading).to_contain_text("linksom" if hand == "left" else "rechtsom")
                    expect(panel.get_by_role("img",name="Kopdoorsnede met opspanvlak",exact=False)).to_be_visible()
                    expect(panel.get_by_role("table").locator("tbody tr")).to_have_count(len({op["partId"] for op in setup["operations"]}))
                    for i, operation in enumerate(setup["operations"]):
                        expect(panel.get_by_role("cell", name=operation["partId"], exact=True)).to_be_visible()
                        seen_kinds.add(operation["kind"])
                        if hand not in tapered_drawings and any(abs(a["y"]-b["y"])>.01 for a,b in zip(operation["floorContour"],operation["contour"],strict=True)):
                            detail = panel.locator("details.house-detail")
                            detail.locator("summary").click()
                            detail.get_by_label("Huis op dit vlak").select_option(str(i))
                            detail.get_by_label("Freesmiddellijn op einddiepte").check()
                            drawing = detail.get_by_role("img",name="Huisopening en bodem voor "+operation["partId"])
                            for node, points in [(drawing.locator("polygon").last,operation["floorContour"]),
                                                 (drawing.locator("polyline"),operation["levels"][-1]["path"])]:
                                actual = [[float(v) for v in pair.split(",")] for pair in node.get_attribute("points").split()]
                                assert all(abs(x-a["x"])<1e-7 and abs(y+a["y"])<1e-7 for (x,y),a in zip(actual,points,strict=True))
                            detail.locator("summary").click()
                            tapered_drawings.add(hand)
                    program = save(page, panel.get_by_role("button", name="Spilvlak frezen · LinuxCNC"), target, ".ngc")
                    outline = save(page, panel.get_by_role("button", name="Spilvlak · DXF"), target, ".dxf")
                    for path in (program, outline):
                        assert job["fileStem"] in path.name and setup["id"] in path.name, path
                    commands = program.read_text(encoding="utf-8")
                    assert "G54" in commands and "G1" in commands and "M2" in commands
                    assert "ENTITIES" in outline.read_text(encoding="utf-8")
                    faces += 1
                posts += 1
    assert posts == 32 and seen_kinds == {"tread", "stringer", "riser", "floorNosing"}, (posts, seen_kinds)
    assert tapered_drawings == {"left","right"}
    # The AA postprocessor is confined to AA projects. Switching to De Vries
    # in the same document should return to the original newel detail.
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_label("Praktijkvoorbeelden").select_option("OSS-BK-01")
    page.get_by_role("tab", name="Houtdetails", exact=True).click()
    page.get_by_label("Onderdeelgroep").select_option("quarterNewel")
    expect(page.get_by_role("region", name="Spil frezen")).to_have_count(0)
    return posts, faces


if __name__ == "__main__":
    dist = Path(argv[1]).resolve() if len(argv) > 1 else root / "dist"
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), partial(helpers["QuietHandler"],directory=str(dist))) as server:
        worker = Thread(target=server.serve_forever,daemon=True)
        worker.start()
        try:
            with sync_playwright() as playwright, playwright.chromium.launch(channel="msedge",headless=True) as browser:
                page = browser.new_page(viewport={"width":1440,"height":960})
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("dialog",lambda d:d.accept())
                page.goto(f"http://127.0.0.1:{server.server_port}")
                posts, faces = check(page,Path(tmp))
                assert not errors, errors
        finally:
            server.shutdown()
            worker.join()
    print(f"{posts} spilbladen en {faces} CNC/DXF-opspanningen uit de app gedownload. Zeven AA-kwarten linksom en rechtsom, gewijzigde insteek en blokkade bij ongeldige frees gecontroleerd.")
