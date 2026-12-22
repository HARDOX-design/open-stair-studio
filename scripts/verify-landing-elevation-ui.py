"""Verify exact landing elevations in the desktop frontend using a headless Edge profile."""
from ifcx_project import confirm_ifcx, read_design
import json
import re
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def edit(field, value):
    field.fill(value)
    field.press("Tab")
    expect(field).to_have_value(value)


def flight_table(page):
    table = page.get_by_role("table", name="Peilen en optredes per vlucht")
    expect(table.locator("tbody tr").nth(0).locator("td")).to_have_text(
        ["Vlucht 1", "0", "1.350", "8", "168,75"])
    expect(table.locator("tbody tr").nth(1).locator("td")).to_have_text(
        ["Vlucht 2", "1.350", "2.880", "10", "153"])


def check(page, folder, export_dir=None):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(sys.argv[1])
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_role("button", name=re.compile("Kwartslag op.*bordesraam", re.S)).click()
    height = page.get_by_label("Bordeshoogte", exact=True)
    split = page.get_by_label("Bordes op optrede", exact=True)
    hand = page.locator("#turn-direction-landing")
    expect(height).to_have_value("")
    expect(height).to_have_attribute("placeholder", "Automatisch · 1.280")
    edit(height, "1350")

    for direction in ["left", "right"]:
        hand.select_option(direction)
        page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
        flight_table(page)
        page.get_by_role("button", name=re.compile("Bordesraam.*en naden", re.S)).click()
        flight_table(page)
        with page.expect_download() as download:
            page.get_by_role("button", name="Opslaan", exact=True).click()
        project = folder / f"{direction}.ifcx"
        download.value.save_as(project)
        stair = read_design(project.read_text(encoding="utf-8"))["stair"]
        assert (stair["turnDirection"], stair["landingRiser"], stair["landingElevationMm"]) == (direction, 8, 1350)
        edit(height, "")
        expect(height).to_have_attribute("placeholder", "Automatisch · 1.280")
        page.locator('input[accept*=".oss.json"]').set_input_files(project)
        confirm_ifcx(page)
        expect(height).to_have_value("1350")
        expect(hand).to_have_value(direction)

    split.select_option("7")
    expect(page.get_by_text("7 × 192,857 mm", exact=True)).to_be_visible()
    page.get_by_role("tab", name="Werkstroom Controleren").click()
    page.locator("#rule-profile").select_option("NL_NEW_HOME")
    expect(page.get_by_text("Optrede groter dan profielmaximum (Vlucht 1)", exact=True)).to_be_visible()
    expect(page.get_by_text("Optrede voldoet aan profielgrens (Vlucht 2)", exact=True)).to_be_visible()
    page.get_by_role("tab", name="Werkstroom Trap ontwerpen").click()
    split.select_option("0")
    expect(page.get_by_text("8 × 168,75 mm", exact=True)).to_be_visible()
    edit(height, "2880")
    expect(page.get_by_role("heading", name="Ongeldige bordeshoogte")).to_be_visible()
    expect(page.get_by_text("Optrede vlucht 1", exact=True)).to_have_count(0)
    edit(height, "")
    expect(height).to_have_attribute("placeholder", "Automatisch · 1.440")
    expect(page.get_by_text("9 × 160 mm", exact=True)).to_have_count(2)

    if export_dir:
        for direction in ["left", "right"]:
            destination = export_dir / f"quarter_turn-{direction}"
            page.locator('input[accept*=".oss.json"]').set_input_files(destination / "project.json")
            expect(height).to_have_value("1350")
            expect(hand).to_have_value(direction)
            page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
            page.get_by_role("button", name=re.compile("Bordesraam.*en naden", re.S)).click()
            flight_table(page)
            page.pdf(path=destination / "bordesblad.pdf", prefer_css_page_size=True, format="A4", print_background=True)
    assert not errors, errors
    print("Bordes op 1350 mm, beide handen, werkbladen, opslaan/heropenen, vluchtverdeling en profielcontrole geslaagd.")


if __name__ == "__main__":
    with TemporaryDirectory() as temp_dir, sync_playwright() as pw:
        with pw.chromium.launch(channel="msedge", headless=True) as browser:
            check(browser.new_page(viewport={"width": 1440, "height": 920}), Path(temp_dir),
                  Path(sys.argv[2]) if len(sys.argv) > 2 else None)
