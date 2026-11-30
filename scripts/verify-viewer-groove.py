"""Check actual 3D pixels on each side of the landing example's groove floor."""
from io import BytesIO
from math import cos, sin, tan, pi
from pathlib import Path
import re
import sys

from PIL import Image
from playwright.sync_api import expect
from browser_handoff import run_handoff


def check(page, _download):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    canvas = page.locator(".surface canvas")
    surface = page.locator(".surface")
    expect(surface).to_have_attribute("data-backend", re.compile("WebGPU|WebGL2"))
    example = Path(__file__).resolve().parents[1] / "examples" / "kwartslag-bordes-achterrand.oss.json"
    page.locator('input[type="file"][accept*=".oss.json"]').set_input_files(example)
    page.get_by_label("Houten deelmodel").select_option("cut")
    page.get_by_label("Gefreesd onderdeel").select_option("HT-01-TD-08")
    page.get_by_role("button", name="Isometrisch overzicht").click()
    page.get_by_role("button", name="Aanzicht Boven", exact=True).focus()
    page.keyboard.press("Enter")
    lens = page.get_by_role("button", name="Orthografische projectie")
    lens.click()
    expect(lens).to_have_attribute("aria-pressed", "true")
    toggle = page.get_by_role("button", name="Snijbox", exact=True)
    settings = page.get_by_role("button", name="Snijvlakken instellen")
    toggle.click()
    settings.click()
    top = page.get_by_label("Snijvlak Z max (mm)", exact=True)

    def sample(image, point):
        tx, ty, tz, distance, yaw, pitch = map(float, surface.get_attribute("data-camera").split(","))
        dx, dy, dz = point[0]-tx, point[1]-ty, point[2]-tz
        scale = image.height / (2 * distance * tan(pi/8))
        x = image.width/2 + scale*(-sin(yaw)*dx+cos(yaw)*dy)
        y = image.height/2 - scale*(-sin(pitch)*cos(yaw)*dx-sin(pitch)*sin(yaw)*dy+cos(pitch)*dz)
        return image.getpixel((round(x), round(y)))

    for height, solid in [(1407.9, False), (1408.1, True)]:
        top.fill(str(height))
        top.press("Enter")
        settings.click()
        page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
        image = Image.open(BytesIO(canvas.screenshot())).convert("RGB")
        # The measured slot spans Y=549.8..568.2 mm. X=2100 is off the control handles.
        inside = sample(image, (2.1, .559, height/1000))
        alongside = sample(image, (2.1, .595, height/1000))
        assert (inside[0] - inside[2] > 18) == solid, (height, inside, alongside)
        assert alongside[0] - alongside[2] > 18, (height, alongside)
        settings.click()
    page.get_by_role("tab", name="Plattegrond", exact=True).click()
    page.get_by_role("tab", name="3D-model", exact=True).click()
    expect(toggle).to_have_attribute("aria-pressed", "true")
    expect(lens).to_have_attribute("aria-pressed", "true")
    settings.click()
    assert abs(float(top.input_value().replace(",", "."))-1408.1) < .001
    assert not errors, errors
    print(surface.get_attribute("data-backend"), "groef zichtbaar op 1407,9 mm, gesloten hout op 1408,1 mm. Camera en snijbox behouden na tabwissel.")


if __name__ == "__main__":
    run_handoff(sys.argv[1:], check)
