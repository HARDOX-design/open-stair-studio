"""Print the Wattjes landing joint from the application and check its workshop downloads."""
import json
import re
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import ezdxf
import pymupdf
from playwright.sync_api import expect, sync_playwright


BOARD = "HT-01-TD-08-SB"
LABEL = "Kwartslag met bordes op 1350 mm · Wattjes-stootborden"


def print_sheet(page, file, *required):
    page.pdf(path=file, print_background=True, prefer_css_page_size=True)
    with pymupdf.open(file) as document:
        content = " ".join(" ".join(sheet.get_text().split()) for sheet in document)
        assert all(text in content for text in required), (file.name, content)
        if file.name != "bordesblad.pdf":
            assert len(document) == 1, file.name


def download(page, label, file):
    with page.expect_download() as save:
        page.get_by_role("button", name=label, exact=True).click()
    save.value.save_as(file)


def check(page, folder, hand):
    project = folder / "project.json"
    if project.exists():
        page.locator('input[accept*=".oss.json"]').set_input_files(project)
    else:
        page.get_by_role("tab", name="Werkstroom Start").click()
        page.get_by_label("Praktijkvoorbeelden").select_option(label=LABEL)
        page.locator("#turn-direction-landing").select_option(hand)
    folder = folder / "workshop"
    folder.mkdir(parents=True, exist_ok=True)
    expect(page.get_by_label("Bordeshoogte", exact=True)).to_have_value("1350")
    expect(page.locator("#turn-direction-landing")).to_have_value(hand)
    expect(page.locator("#riser-joint")).to_have_value("rear-butt")
    expect(page.locator("#riser-groove-depth")).to_have_count(0)
    page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
    page.get_by_role("button", name=re.compile("Bordesraam.*en naden", re.S)).click()
    expect(page.get_by_role("table", name="Stootbordhuizen bij het bordes").locator("tbody tr")).to_have_count(4)
    print_sheet(page, folder / "bordesblad.pdf", BOARD, "Bovenrand stuikend", "HT-01-V1-UIT-SB", "11,8")
    page.get_by_role("button", name="Houtdetails en profielen").click()
    page.get_by_label("Onderdeelgroep").select_option("riser")
    page.get_by_label("Onderdeelmerk").select_option(BOARD)
    print_sheet(page, folder / (BOARD + ".pdf"), "823,6 × 178 × 18", "Volle stootbordkoppen", "Montagedoorsnede", "1463")
    expect(page.get_by_role("img", name=re.compile("Montagedoorsnede")).locator(".support")).to_have_count(2)
    download(page, "Detail-DXF", folder / (BOARD + ".dxf"))
    page.get_by_role("button", name="Stootbord frezen", exact=True).click()
    expect(page.locator(".board-cam .stock-only")).to_contain_text("823,6 × 178 × 18")
    page.get_by_role("tab", name="Wangbladen", exact=True).click()
    for beam in ["HT-01-WG2-L", "HT-01-WG2-R"]:
        page.locator("#housing-beam").select_option(beam)
        page.get_by_role("button", name="Overzicht", exact=True).click()
        page.get_by_title("Pocketdetail " + BOARD, exact=True).click()
        expect(page.locator(".detail-view .swept")).to_have_count(1)
        print_sheet(page, folder / (beam + "-huis-TD08.pdf"), beam, BOARD, "Z-12", "Freesbereik",
                    "insteek 11,8 mm", "huisdiepte 12 mm", "bodemspeling 0,2 mm")
        dxf = folder / (beam + ".dxf")
        download(page, "Wang-DXF", dxf)
        cad = ezdxf.readfile(dxf)
        assert cad.units == 4 and not cad.audit().errors
        assert any(e.dxf.layer == "OSS-STOOTBORD-D12p000" and e.closed for e in cad.modelspace())
        page.get_by_role("button", name="Naar CNC", exact=True).click()
        page.locator("#cam-scope").select_option("whole-beam")
        ngc = folder / (beam + ".ngc")
        download(page, "LinuxCNC-programma (.ngc)", ngc)
        code = ngc.read_text(encoding="utf-8")
        assert BOARD in code and "G54" in code and "Z-12" in code
        package = folder / (beam + ".cam.json")
        download(page, "CAM-pakket (.json)", package)
        op, = [op for op in json.loads(package.read_text())["operations"] if op.get("riser") == BOARD]
        assert op["fullContour"] and op["depth"] == 12 and len(op["rasterToolCentres"]) > 1
        page.get_by_role("tab", name="Wangbladen", exact=True).click()


if __name__ == "__main__":
    with TemporaryDirectory() as temp, sync_playwright() as pw:
        destination = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(temp)
        with pw.chromium.launch(channel="msedge", headless=True) as browser:
            page = browser.new_page(viewport={"width": 1500, "height": 950}, accept_downloads=True)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("dialog", lambda dialog: dialog.accept())
            page.goto(sys.argv[1])
            page.get_by_role("tab", name="Werkstroom Start").click()
            page.get_by_label("Praktijkvoorbeelden").select_option(label=LABEL)
            expect(page.locator("#riser-joint")).to_have_value("rear-butt")
            for hand in ["left", "right"]:
                check(page, destination / hand, hand)
            assert not errors, errors
            print("Wattjes-voorbeeld, beide handen, bordesblad, stootbordblad, vier wangdetails, DXF en CNC gecontroleerd.")
