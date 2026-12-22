"""Exercise the example, installed elevations, and saved settings in headless Edge."""
from ifcx_project import read_design
import json
import re
import sys
from playwright.sync_api import expect
from browser_handoff import run_handoff


def check(page, download):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.get_by_role("tab", name="Werkstroom Start").click()
    page.get_by_role("button", name="Kwartslag op bordesraam").click()
    expect(page.locator("#landing-stringer-joint")).to_have_value("frame")
    expect(page.locator("#stringer-top-finish")).to_have_value("floor-flush")
    page.get_by_role("tab", name="Doorsnede", exact=True).click()
    select = page.get_by_label("Montageaanzicht trapboom")
    ids = select.locator("option").evaluate_all("options => options.map(o => o.value).filter(Boolean)")
    assert len(ids) == 4, ids
    for side in ["right", "left"]:
        page.locator("#turn-direction-landing").select_option(side)
        for beam in ids:
            select.select_option(beam)
            drawing = page.get_by_role("img", name="Montageaanzicht " + beam, exact=True)
            expect(drawing).to_contain_text("netto contact")
            expect(drawing.locator("polygon.trimmer").first).to_be_visible()
            assert drawing.locator("polygon").count() > 5
        select.select_option(ids[0])
        expect(page.locator("svg.drawing-view")).to_contain_text(re.compile(r"6[.\s]?377,6 mm²"))
    field = page.locator("#stringer-foot-extension")
    field.fill("55")
    field.press("Enter")
    expect(page.locator("svg.drawing-view")).to_contain_text("Voetuitloop 55 mm")
    page.get_by_role("tab", name="Wangbladen", exact=True).click()
    page.get_by_label("Wangdeel").select_option(ids[0])
    page.get_by_role("button", name="Montageaanzicht", exact=True).click()
    expect(page.get_by_role("img", name="Montageaanzicht " + ids[0])).to_contain_text("Voetuitloop 55 mm")
    page.get_by_role("tab", name="Werkstroom Start").click()
    saved = download(page.locator('#stair-ribbon-panel').get_by_role("button", name="Project opslaan"), ".ifcx")
    stair = read_design(saved.read_text(encoding="utf-8"))["stair"]
    assert stair["stringerFootExtension"] == 55 and stair["stringerTopFinish"] == "floor-flush"
    assert stair["landingStringerJoint"] == "frame"
    assert not errors, errors
    print("Kwartslagvoorbeeld, acht montageaanzichten, wangblad, voetedities en opgeslagen project gecontroleerd.")


if __name__ == "__main__":
    run_handoff([sys.argv[1]], check)
