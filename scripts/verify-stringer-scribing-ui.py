"""uv run --with playwright --with ezdxf scripts/verify-stringer-scribing-ui.py http://127.0.0.1:5173"""
import math
import sys

import ezdxf
from playwright.sync_api import expect

from browser_handoff import run_handoff


def check(page, download):
    page.get_by_role("tab", name="Werkstroom Start").click()
    examples = page.get_by_label("Praktijkvoorbeelden")
    examples.select_option(label="Dichte steektrap · De Vries")
    page.get_by_role("tab", name="Houtdetails", exact=True).click()
    page.get_by_text("Afschrijfmal voor de rechte trapboom", exact=True).click()
    mal = page.locator("details.scribing")
    rules = mal.locator(".rule-check")
    expect(rules).to_contain_text("Kies het toepasselijke maatprofiel bij Controleren")
    page.get_by_role("tab", name="Werkstroom Controleren").click()
    profile = page.locator("#rule-profile")
    for selected, expected in [
        ("NL_RENOVATION", "Stel het rechtens verkregen niveau vast"),
        ("NL_EXISTING", "minimum 130 mm"),
        ("NL_PRIVATE_HOME", "minimum 130 mm"),
        ("NL_NEW_EGRESS", "minimum 185 mm"),
        ("NL_NEW_GENERAL", "minimum 185 mm"),
        ("NL_NEW_HOME", "minimum 220 mm"),
    ]:
        profile.select_option(selected)
        expect(rules).to_contain_text(expected)
        assert rules.get_by_role("link").get_attribute("href").startswith("https://wetten.overheid.nl/")
    page.get_by_role("button", name="Eigenschappen", exact=True).click()
    for going, floor_height, floor_nosing in [(220, 3000, True), (220, 3000, False),
                                             (256, 3000, False), (215, 3080, False)]:
        page.locator("#floor-nosing").set_checked(floor_nosing)
        if going != 220:
            page.locator("#going").fill(str(going))
            page.locator("#going").press("Tab")
        if floor_height != 3000:
            page.locator("#floor-height").fill(str(floor_height))
            page.locator("#floor-height").press("Tab")
        # The source of these dimensions is the selected project JSON and
        # the user's edit. Recompute from the vertical upstand and pitch.
        rise, overhang, upstand = floor_height / 16, 45, 19.705
        base = going + overhang + upstand * going / rise
        displayed_base = f"{base:.2f}".rstrip("0").rstrip(".").replace(".", ",")
        expect(mal.locator("dd").first).to_have_text(f"{displayed_base} mm")
        expect(rules.locator(".outside")).to_have_count(2 if going == 215 else 0)
        path = download("Mal-DXF 1:1", ".dxf")
        doc = ezdxf.readfile(path)
        assert doc.units == 4
        outline, = doc.modelspace().query('LWPOLYLINE[layer=="MAL-CONTOUR"]')
        guide, = doc.modelspace().query('LINE[layer=="GELEILAT-REFERENTIE"]')
        assert outline.closed
        vertices = list(outline.get_points("xy"))
        expected = [(0, 0), (base, 0), (base, rise), (going, rise)]
        assert len(vertices) == 4
        for actual, nominal in zip(vertices, expected):
            assert math.dist(actual, nominal) < 0.001
        assert math.dist(guide.dxf.start, (0, 0, 0)) < 0.001
        assert math.dist(guide.dxf.end, (going, rise, 0)) < 0.001
        notes = [entity.dxf.text for entity in doc.modelspace().query('TEXT[layer=="TOELICHTING"]')]
        assert any("tabel 4.26" in line for line in notes)
        assert any("Optrede" in line and "maximum 188 mm" in line for line in notes)
        assert sum("voldoet niet" in line for line in notes) == (2 if going == 215 else 0)
        path.unlink()  # The desktop helper looks for a newly downloaded file.
    page.on("dialog", lambda dialog: dialog.accept())
    page.get_by_role("tab", name="Werkstroom Start").click()
    examples.select_option(label="Open steektrap · De Vries")
    page.get_by_role("tab", name="Houtdetails", exact=True).click()
    expect(page.get_by_text("Afschrijfmal voor de rechte trapboom", exact=True)).to_have_count(0)
    print("Zeven Bbl-instellingen via Houtdetails getest. Vier DXF's met en zonder welstuk op geometrie, eenheden en Bbl-toelichting gecontroleerd.")


if __name__ == "__main__":
    run_handoff(sys.argv[1:], check)
