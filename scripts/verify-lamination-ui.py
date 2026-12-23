"""Use the actual project, print and export commands in headless Edge.

Pass an output directory after the URL to retain the example handoff.
"""
from io import BytesIO
from ifcx_project import read_design
import csv
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile

from playwright.sync_api import expect
from pypdf import PdfReader, PdfWriter
from browser_handoff import run_handoff


def check(page, download):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_role("button", name="Gelamineerde bordesboom", exact=True).click()
    tab = page.get_by_role("tab", name="Lamineermallen", exact=True)
    tab.click()
    sheet = page.locator(".lamination-sheet")
    selector = sheet.get_by_label("Gelamineerde bordesboom")
    beam_ids = selector.locator("option").evaluate_all("options => options.map(x => x.value)")
    assert len(beam_ids) == 2
    writer = PdfWriter()
    writer.add_metadata({"/Title": "OSS-LAM · Lamineerbladen HT-02"})
    files = []
    for beam in beam_ids:
        tab.click()
        selector.select_option(beam)
        expect(sheet.locator(".screen-schedule tbody tr").last).to_contain_text("77")
        files.append(download(sheet.get_by_role("button", name="Persopstelling DXF · 1:1"), ".dxf"))
        part = sheet.get_by_label("Onderdeel voor DXF en CNC")
        for op in ("former", "counter", "stringer"):
            part.select_option(op)
            files.append(download(sheet.get_by_role("button", name="Onderdeel-DXF · 1:1"), ".dxf"))
            nc = download(sheet.get_by_role("button", name=re.compile("^LinuxCNC")), ".ngc")
            assert "G54" in nc.read_text() and nc.read_text().strip().endswith("M2")
            files.append(nc)
        pdf = page.pdf(prefer_css_page_size=True, print_background=True,
                       display_header_footer=True, header_template="<span></span>",
                       footer_template='<div style="font:8px sans-serif;width:100%;text-align:right;margin-right:12mm">'
                                       + beam + ' · <span class="pageNumber"></span> / <span class="totalPages"></span></div>')
        pages = PdfReader(BytesIO(pdf)).pages
        assert beam in pages[0].extract_text()
        assert "77" in pages[-1].extract_text()
        writer.append(BytesIO(pdf), outline_item=beam)
        sheet.get_by_role("button", name="Huizen frezen · "+beam).click()
        expect(page.locator("#cam-beam")).to_have_value(beam)
        files.append(download("LinuxCNC-programma (.ngc)", ".ngc"))
    page.get_by_role("tab", name="Werkstroom Start").click()
    saved = download(page.locator('#stair-ribbon-panel').get_by_role("button", name="Project opslaan"), ".ifcx")
    files.append(saved)
    assert read_design(saved.read_text(encoding="utf-8"))["stair"]["landingCurveSide"] == "both"
    page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
    wood_list = download(page.get_by_role("button", name="Onderdelen naar CSV"), ".csv")
    with wood_list.open(encoding="utf-8-sig", newline="") as f:
        rows = {r["Merk"]:r for r in csv.DictReader(f, delimiter=";")}
    assert all(rows[b]["Materiaal"] == "Eiken · gebogen gelamineerd" and rows[b]["Aantal lamellen"] == "77" for b in beam_ids)
    files.append(wood_list)
    page.get_by_role("tab", name="Werkstroom BIM").click()
    for label, ext in (("IFC4 exporteren", ".ifc"), ("IFCX alpha", ".ifcx")):
        files.append(download(page.locator('#stair-ribbon-panel').get_by_role("button", name=label), ext))
    layer = json.loads(files[-1].read_text(encoding="utf-8"))
    beams = [n for n in layer["data"] if "OSS_GelamineerdeTrapboom" in n["attributes"].get("openaec::ifc4::element", {}).get("propertySets", {})]
    assert len(beams) == 2
    assert len(files) == len(set(files)) == 20
    page.get_by_role("tab", name="Werkstroom Trap ontwerpen").click()
    page.locator("#stringer-depth").fill("280")
    page.locator("#stringer-depth").press("Enter")
    page.get_by_role("tab", name="Doorsnede", exact=True).click()
    expect(page.get_by_role("heading", name="Kop valt buiten de gelamineerde wang")).to_be_visible()
    page.locator("#stringer-depth").fill("460")
    page.locator("#stringer-depth").press("Enter")
    tab.click()
    expect(sheet.get_by_role("heading", name="Persopstelling in zijaanzicht")).to_be_visible()
    assert not errors, errors
    if len(sys.argv) > 2:
        out = Path(sys.argv[2])
        out.mkdir(parents=True, exist_ok=True)
        pdf = out / "Lamineerbladen-HT-02.pdf"
        writer.write(pdf)
        with ZipFile(out / "Gelamineerde-bordesbomen-HT-02.zip", "w", ZIP_DEFLATED) as bundle:
            for f in [pdf, *files]:
                bundle.write(f, arcname=f.name)
        print(out.resolve())
    writer.close()
    print("Beide werkbladen afgedrukt. Acht DXF-bestanden, acht LinuxCNC-programma's, projectbestand, IFC4 en IFCX gedownload.")


if __name__ == "__main__":
    run_handoff([sys.argv[1]], check)
