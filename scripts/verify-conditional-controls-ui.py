"""Check contextual commands and automatic NAA.K.T. in a headless browser."""

import sys
from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5199/"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    page.locator("#ontwerp-type").select_option("quarter_turn")
    assert page.locator("#naakt-name").input_value() == "Eikenhout"
    assert page.locator("#naakt-feature").input_value() == "massief"
    assert page.locator("#naakt-application").input_value() == "trapvlucht en bordes"
    page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
    assert page.get_by_role("button", name="Bordesraam en naden").count() == 1
    page.get_by_role("tab", name="Werkstroom Trap ontwerpen").click()
    page.locator("#ontwerp-type").select_option("straight")
    assert page.locator("#naakt-application").input_value() == "trapvlucht"
    assert page.locator("#stringer-left option[value='cut']").count() == 1
    page.locator("#stringer-left").select_option("cut")
    page.locator("#stringer-right").select_option("cut")
    page.locator("#ontwerp-type").select_option("quarter_winder")
    assert page.locator("#stringer-left option[value='cut']").count() == 0
    assert page.locator("#stringer-right option[value='cut']").count() == 0
    assert page.locator("#stringer-left").input_value() == "housed"
    assert page.locator("#stringer-right").input_value() == "housed"
    page.locator("#stair-riser-boards").select_option("closed")
    page.get_by_role("tab", name="Werkstroom CNC").click()
    page.get_by_role("button", name="Treden frezen").click()
    assert page.get_by_role("heading", name="Opspanning G54").count() == 1
    page.get_by_role("tab", name="Werkstroom Trap ontwerpen").click()
    page.locator("#ontwerp-type").select_option("straight")
    page.get_by_role("tab", name="Werkstroom Werkvoorbereiding").click()
    assert page.get_by_role("button", name="Bordesraam en naden").count() == 0
    page.get_by_role("tab", name="Werkstroom CNC").click()
    assert page.get_by_role("button", name="Treden frezen").count() == 1
    page.get_by_role("tab", name="Werkstroom Trap ontwerpen").click()
    page.locator("#tread-system").select_option("glass")
    assert page.get_by_role("tab", name="Werkstroom CNC").count() == 0
    assert page.get_by_role("tab", name="Trede-CNC").count() == 0
    page.get_by_role("tab", name="Werkstroom Trap ontwerpen").click()
    assert page.get_by_role("button", name="Houtdetails").count() == 0
    assert page.get_by_role("tab", name="Houtdetails").count() == 0
    assert not errors, errors
    print("Conditional commands and automatic NAA.K.T. passed in headless Edge.")
    browser.close()
