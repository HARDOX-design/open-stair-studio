"""Open the landing example through the UI and read its actual production downloads."""
import json
import sys
from pathlib import Path

import ifcopenshell
from ifcopenshell.util.element import get_psets
from playwright.sync_api import expect

from browser_handoff import run_handoff


def check(page, download):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    expect(page.locator("#riser-joint")).to_have_value("full-contour")
    example = Path(__file__).resolve().parents[1] / "examples" / "kwartslag-bordes-achterrand.oss.json"
    page.locator('input[type="file"][accept*=".oss.json"]').set_input_files(example)
    expect(page.locator("#family")).to_have_value("quarter_turn")
    page.get_by_label("Houten deelmodel").select_option("cut")
    page.get_by_label("Gefreesd onderdeel").select_option("HT-01-WG1-L")
    page.get_by_label("Gefreesd onderdeel").select_option("HT-01-LB-01")
    page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
    page.get_by_role("button", name="Bordesraam en naden").click()
    row = page.get_by_role("row").filter(has_text="Aankomend")
    expect(row).to_contain_text("HT-01-V1-UIT-SB")
    expect(row).to_contain_text("7,8 mm")
    expect(page.get_by_role("row").filter(has_text="Uitgaand")).to_contain_text("65 mm")
    assert page.locator("section.groove").count() == 1
    nc = download("Groef frezen (.ngc)", ".ngc").read_text()
    assert "UNDERSIDE UP" in nc and "G1 Z-8" in nc and "M2" in nc

    page.get_by_role("button", name="Houtdetails en profielen").click()
    page.get_by_label("Onderdeelgroep").select_option("riser")
    page.get_by_label("Onderdeelmerk").select_option("HT-01-TD-08-SB")
    section = page.locator("figure").filter(has_text="Montagedoorsnede")
    expect(section).to_contain_text("65 mm")
    expect(section).to_contain_text("8 mm")
    expect(section).to_contain_text("18,4 mm breed")
    assert "HT-01-TD-08-SB" in download("Detail-DXF", ".dxf").read_text()

    page.get_by_role("tab", name="BIM-model", exact=True).click()
    ifc = ifcopenshell.open(download("IFC4 exporteren", ".ifc"))
    board = next(x for x in ifc.by_type("IfcPlate") if x.Tag == "HT-01-TD-08-SB")
    props = get_psets(board)["OSS_Stootbordaansluiting"]
    shape = get_psets(board)["OSS_Stootbordcontour"]
    assert shape["Plaatdikte_mm"] == 18 and abs(shape["Zaaghoogte_mm"] - 192.8) < 1e-6
    assert props["OnderdeelAchterrand"] == "HT-01-LB-01" and props["Contacthoogte_mm"] == 65
    assert any(r.RelatingElement.Tag == "HT-01-LB-01" for r in board.ConnectedFrom)
    exchange = json.loads(download("IFCX alpha exporteren", ".ifcx").read_text(encoding="utf-8"))
    nodes = {n["path"]: n["attributes"]["openaec::ifc4::element"] for n in exchange["data"]
             if "openaec::ifc4::element" in n["attributes"]}
    landing = next(n for n in nodes.values() if n.get("Tag") == "HT-01-LB-01")
    assert any(link["name"].endswith("__rear-contact") and nodes[link["target"]]["Tag"] == board.Tag
               for link in landing["connections"])
    assert not errors, errors
    print("Bordesvoorbeeld geopend. CNC-groef, detail-DXF, IFC4-contact en IFCX-relatie uit de app teruggelezen.")


if __name__ == "__main__":
    run_handoff(sys.argv[1:], check)
