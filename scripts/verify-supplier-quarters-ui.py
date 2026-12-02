"""Check the two closed De Vries quarter examples and AA comparison in headless Edge.

uv run --no-project --python 3.12 --with playwright --with ifcopenshell python scripts/verify-supplier-quarters-ui.py [dist]
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright


verify_bim = run_path(Path(__file__).with_name("verify-bim-downloads.py"))["verify_download_pair"]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def download(page, button, directory, extension):
    with page.expect_download() as pending:
        button.click()
    result = pending.value
    assert result.failure() is None and result.suggested_filename.endswith(extension)
    path = directory / result.suggested_filename
    result.save_as(path)
    return path


def point_lists(polygons):
    return polygons.evaluate_all("(nodes)=>nodes.map(n=>n.getAttribute('points'))")


def check_example(page, directory, upper):
    mark, variant = ("BK-01", "upper") if upper else ("OK-01", "lower")
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_label("Praktijkvoorbeelden").select_option("OSS-" + mark)
    expect(page.locator("#quarter-model")).to_have_value(variant)
    expect(page.locator("#quarter-length")).to_have_value("2171.102" if upper else "2071.242")
    expect(page.locator("#quarter-depth")).to_have_value("2080" if upper else "2180")
    page.get_by_role("region", name="Opdrachten").get_by_role("button", name="Plattegrond", exact=True).click()
    treads = page.locator(".plan-view .plan-tread")
    expect(treads).to_have_count(15)
    expect(page.locator(".plan-view .plan-newel")).to_have_count(1)

    original = point_lists(treads)
    page.locator("#quarter-line").select_option(label="8")
    offset = page.locator("#quarter-line-offset")
    expect(offset).to_have_value("0")
    offset.fill("2")
    offset.press("Tab")
    expect(treads.nth(7)).not_to_have_attribute("points", original[7])
    changed = [i+1 for i,(a,b) in enumerate(zip(original,point_lists(treads),strict=True)) if a!=b]
    assert changed == [7,8], (mark,changed)
    page.get_by_title("Ongedaan maken", exact=True).click()
    expect(offset).to_have_value("0")
    assert point_lists(treads) == original

    section = page.locator("details.supplier")
    if not section.evaluate("e=>e.open"):
        section.locator("summary").click()
    aa = page.locator("#quarter-aa-model")
    expect(aa.locator("option")).to_have_count(7)
    selection = "AA-BK-3012" if upper else "AA-OK-3210"
    aa.select_option(selection)
    expect(section.get_by_text(selection, exact=True).last).to_be_visible()
    overlays = section.get_by_role("img",name="Tredecontouren AA Trappen").locator("polygon")
    expect(overlays).to_have_count(15)
    assert point_lists(treads) == original
    left = None
    for hand in ("left","right"):
        page.locator("#turn-direction").select_option(hand)
        expect(aa).to_have_value(selection)
        outline = [[float(n) for n in p.split(",")] for p in overlays.first.get_attribute("points").split()]
        if hand=="left":
            left = outline
        else:
            expect(section.get_by_text("AA gespiegeld naar rechtsom",exact=False)).to_be_visible()
            assert all(abs(x+x2-144)<.001 and abs(y-y2)<.001 for (x,y),(x2,y2) in zip(left,outline,strict=True))
        target = directory / mark / hand
        target.mkdir(parents=True)
        page.get_by_role("tab", name="Werkstroom BIM").click()
        panel = page.locator(".bim-view")
        step=download(page,panel.get_by_role("button",name="IFC4 exporteren",exact=True),target,".ifc")
        layer=download(page,panel.get_by_role("button",name="IFCX alpha exporteren",exact=True),target,".ifcx")
        exchanged=verify_bim(step,layer,{mark})
        parts=[p for p in exchanged.by_type("IfcProduct") if p.Representation]
        assert len(parts)==37 and sum(p.Name=="Hoekspil" for p in parts)==1
        page.get_by_role("tab",name="Wangbladen",exact=True).click()
        expect(page.get_by_role("heading",name="Wangblad · contour en sponningen")).to_be_visible()
        selector=page.locator("#sawn-wang")
        expect(selector.locator("option")).to_have_count(4)
        side="R" if hand=="left" else "L"
        part_mark=f"{mark}-WG-{side}1"
        selector.select_option(part_mark)
        dxf=download(page,page.get_by_role("button",name="DXF · wangcontour en sponningen"),target,".dxf")
        assert part_mark in dxf.name and "OSS-SPONNING-1-12mm" in dxf.read_text(encoding="utf-8")
        page.get_by_role("tab",name="Werkstroom CNC").click()
        expect(selector).to_have_value(part_mark)
        nc=download(page,page.get_by_role("button",name="LinuxCNC · wangcontour en sponningen"),target,".ngc")
        program=nc.read_text(encoding="utf-8")
        assert part_mark in nc.name and ("linksom" if hand=="left" else "rechtsom") in nc.name
        assert "(Rebate 1 depth 12 mm)" in program and program.index("G1 Z-12 F")<program.index("(Outside profile)")
        assert program.endswith("M2\n")


def main():
    dist=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]/"dist"
    assert (dist/"index.html").exists(), "Bouw de app eerst met npm run build."
    with TemporaryDirectory() as workspace, ThreadingHTTPServer(("127.0.0.1",0),partial(QuietHandler,directory=str(dist))) as server:
        thread=Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            with sync_playwright() as p, p.chromium.launch(channel="msedge",headless=True) as browser:
                page=browser.new_page(viewport={"width":1440,"height":960})
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("dialog",lambda d:d.accept())
                page.goto(f"http://127.0.0.1:{server.server_port}")
                for upper in [True,False]:
                    check_example(page,Path(workspace),upper)
                assert not errors,errors
        finally:
            server.shutdown()
            thread.join()
    print("Beide kwartprojecten linksom/rechtsom doorlopen. Acht BIM-bestanden, vier DXF- en vier wangprogramma's herlezen. AA-spiegeling, lijnverplaatsing en undo gecontroleerd.")


if __name__=="__main__":
    main()
