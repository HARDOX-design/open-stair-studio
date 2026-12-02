"""Exercise the editable AA catalogue and production downloads in headless Edge."""
import json
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from sys import argv
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright


helpers = run_path(Path(__file__).with_name("verify-supplier-quarters-ui.py"))
root = Path(__file__).resolve().parents[1]
plans = json.loads((root / "src/aa-quarter-plans.json").read_text(encoding="utf-8"))


def check(page, directory):
    for plan in plans:
        code = plan["code"]
        page.get_by_role("tab", name="Werkstroom Start").click()
        page.get_by_label("Praktijkvoorbeelden").select_option(code)
        expect(page.locator("#quarter-model")).to_have_value(code)
        expect(page.locator("#aa-housing-depth")).to_have_value("12")
        ribbon = page.get_by_role("region", name="Opdrachten")
        ribbon.get_by_role("button", name="Plattegrond", exact=True).click()
        treads = page.locator(".plan-tread")
        expect(treads).to_have_count(15)
        expect(page.locator(".plan-stringer")).to_have_count(plan["stringers"])
        nominal = helpers["point_lists"](treads)
        depth = page.locator("#aa-housing-depth")
        depth.fill("8")
        depth.press("Tab")
        expect(treads.first).not_to_have_attribute("points", nominal[0])
        page.get_by_title("Ongedaan maken", exact=True).click()
        assert helpers["point_lists"](treads) == nominal
        page.locator("#turn-direction").select_option("right")
        expect(treads.first).not_to_have_attribute("points", nominal[0])
        if code not in ["AA-BK-3110", "AA-OK-3010"]:
            continue
        # Use a three-stringer and a four-stringer assembly to check real files
        # from the edited project, including a non-default 8 mm housing depth.
        depth.fill("8")
        depth.press("Tab")
        length = page.locator("#quarter-length")
        length.fill(str(plan["size"][0] + 30))
        length.press("Tab")
        target = directory / code
        target.mkdir()
        corner = 13 if code == "AA-BK-3110" else 4
        markers = page.locator("g.step-marker")
        expect(markers).to_have_count(15)
        markers.nth(corner-1).press("Enter")
        seats = page.locator(".tread-sheet dt").filter(has_text="Insteek in wang")
        assert seats.count() >= 2
        for seat in seats.all():
            expect(seat.locator("xpath=following-sibling::dd[1]")).to_have_text("8 mm")
        page.get_by_role("tab", name="Werkstroom CNC").click()
        expect(page.locator("#sawn-wang option")).to_have_count(plan["stringers"])
        panel = page.locator(".sawn-stringer-sheet")
        save = helpers["download"]
        nc = save(page, panel.get_by_role("button", name="LinuxCNC", exact=False), target, ".ngc")
        job = save(page, panel.get_by_role("button", name="CAM JSON", exact=False), target, ".json")
        operations = json.loads(job.read_text(encoding="utf-8"))["housings"]
        assert any(abs(op["depth"]-8)<.001 for op in operations if op["kind"] == "tread")
        assert "(Housing " in nc.read_text(encoding="utf-8")
        page.get_by_role("tab", name="Werkstroom BIM").click()
        bim = page.locator(".bim-view")
        step = save(page,bim.get_by_role("button",name="IFC4 exporteren",exact=True),target,".ifc")
        layer = save(page,bim.get_by_role("button",name="IFCX alpha exporteren",exact=True),target,".ifcx")
        helpers["verify_bim"](step,layer,{code})
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_label("Praktijkvoorbeelden").select_option("OSS-BK-01")
    page.locator("details.supplier summary").click()
    page.locator("#quarter-aa-model").select_option("AA-BK-3110")
    page.get_by_role("button",name="Pas AA-BK-3110 toe als bewerkbaar ontwerp").click()
    expect(page.locator("#quarter-model")).to_have_value("AA-BK-3110")
    expect(page.locator(".document-name")).to_contain_text("BK-01")
    page.get_by_title("Ongedaan maken",exact=True).click()
    expect(page.locator("#quarter-model")).to_have_value("upper")


if __name__ == "__main__":
    dist = Path(argv[1]).resolve() if len(argv)>1 else root/"dist"
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0), partial(helpers["QuietHandler"],directory=str(dist))) as server:
        worker = Thread(target=server.serve_forever,daemon=True)
        worker.start()
        try:
            with sync_playwright() as p, p.chromium.launch(channel="msedge",headless=True) as browser:
                page=browser.new_page(viewport={"width":1440,"height":960})
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("dialog",lambda d:d.accept())
                page.goto(f"http://127.0.0.1:{server.server_port}")
                check(page,Path(tmp))
                assert not errors,errors
        finally:
            server.shutdown()
            worker.join()
    print("Zeven AA-projecten vanuit Start gewijzigd, gespiegeld en teruggezet; gewijzigde drie- en vierwangtrap via CNC, IFC4 en IFCX herlezen.")
