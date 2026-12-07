"""Smoke-test the built Rust/WASM core in a headless Edge WebView equivalent."""

import sys
from playwright.sync_api import sync_playwright


url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5199/"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    # main.js can recover from a kernel registration failure by using JavaScript.
    # A network entry for the WASM alone therefore cannot establish a Rust start.
    page.on("console", lambda message: errors.append(message.text)
            if message.type == "error" and "Rust trapkern" in message.text else None)
    page.goto(url)
    page.wait_for_function("document.body.innerText.includes('Trap ontwerpen')")
    page.wait_for_function("document.querySelector('.surface')?.dataset.camera?.length > 0", timeout=20000)
    wasm = page.evaluate("performance.getEntriesByType('resource').some(item => item.name.includes('stair_core_bg') && item.name.includes('.wasm'))")
    assert wasm, "Rust stair-core WebAssembly was not loaded"
    assert not errors, errors
    assert "Open Stair Studio" in page.title()
    print("Built app started in headless Edge with stair-core WASM and no page errors.")
    browser.close()
