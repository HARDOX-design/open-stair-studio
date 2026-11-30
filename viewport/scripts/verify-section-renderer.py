"""Exercise the shipped wasm and verify actual opaque, glass, edge and cut pixels."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from threading import Thread

from PIL import Image
from playwright.sync_api import sync_playwright


def sample(page, image, x, z, radius=1):
    point = page.evaluate("([x,z]) => project(x,z)", [x, z])
    px, py = [round(v) for v in point]
    return [image.getpixel((i, j))
            for i in range(px - radius, px + radius + 1)
            for j in range(py - radius, py + radius + 1)]


def check(browser, origin, webgl):
    page = browser.new_page()
    try:
        page.goto(origin)
        page.set_content('<canvas width="320" height="320" style="display:block"></canvas>')
        page.evaluate("""async ({origin,webgl}) => {
          const {default: init, StairScene} = await import(origin + '/stair_viewport.js');
          await init();
          const canvas = document.querySelector('canvas');
          const scene = window.scene = await StairScene.open(canvas, webgl, 'device-loss');
          const rect = (x0,x1,z0,z1,y,color) =>
            [[x0,z0],[x1,z0],[x1,z1],[x0,z0],[x1,z1],[x0,z1]].map(([x,z])=>[x,y,z,color]);
          const vertices = rows => {
            const data = new Uint8Array(32 * rows.length), f = new Float32Array(data.buffer);
            rows.forEach(([x,y,z,color],k) => { f.set([x,y,z,0,-1,0],8*k); data.set(color,32*k+24); });
            return data;
          };
          const edge = [30,30,30,255];
          scene.set_mesh(vertices([...rect(-1,1,-.8,-.2,0,[190,140,70,255]),
            ...rect(-1,1,.2,.8,0,[40,130,190,120]),[-1,0,0,edge],[1,0,0,edge]]),12,[-1,0,-.8,1,0,.8]);
          scene.restore([0,0,0,3,-Math.PI/2,0]);
          scene.set_orthographic(true);
          window.project = (x,z) => {
            const m = scene.view_projection();
            const w = m[3]*x+m[11]*z+m[15];
            return [(1+(m[0]*x+m[8]*z+m[12])/w)*160,(1-(m[1]*x+m[9]*z+m[13])/w)*160];
          };
          window.fill = () => {
            const blue = [15,30,235,255];
            const caps = vertices([...rect(-.7,.7,-.8,-.2,-.05,[219,43,18,255]),
              [-.7,-.05,-.5,blue],[.7,-.05,-.5,blue]]);
            scene.set_section_caps(caps,6);
          };
        }""", {"origin": origin, "webgl": webgl})

        def draw():
            page.evaluate("scene.draw(255,255,255)")
            return Image.open(BytesIO(page.locator("canvas").screenshot())).convert("RGB")

        def visible(x, z):
            return min(min(c) for c in sample(page, frame, x, z)) < 240

        frame = draw()
        for z in (-.5, 0, .5):
            assert visible(-.75, z) and visible(.75, z), ("initial", webgl, z)
        page.evaluate("scene.set_section_box([-2,-1,-1,0,1,1],[0,0,0],0)")
        frame = draw()
        for z in (-.5, 0, .5):
            assert visible(-.75, z) and not visible(.75, z), ("cut", webgl, z)
        page.evaluate("scene.set_section_box([-2,-1,-1,0,1,1],[.25,0,0],Math.PI)")
        frame = draw()
        for z in (-.5, 0, .5):
            assert visible(.75, z) and not visible(0, z), ("pivot", webgl, z)
        page.evaluate("scene.set_section_box([-1,-.05,-1,1,1,1],[0,0,0],0); fill()")
        frame = draw()
        for z in (-.65, -.25):
            assert all(r > 210 and g < 50 and b < 25 for r, g, b in sample(page, frame, .2, z)), "cap fill"
        boundary = sample(page, frame, .2, -.5, 2)
        assert any(b > r for r, g, b in boundary), ("cap edge", sorted(set(boundary)))
        page.evaluate("scene.clear_section_box()")
        frame = draw()
        assert visible(-.75, -.5) and visible(.75, .5)
        assert all(g > 50 for _, g, _ in sample(page, frame, .2, -.65)), "cap cleared"
    finally:
        page.close()


if __name__ == "__main__":
    directory = Path(__file__).resolve().parents[2] / "src" / "viewport-wasm"
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=directory))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        origin = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as p, p.chromium.launch(channel="msedge", args=[
            "--enable-unsafe-webgpu", "--enable-unsafe-swiftshader"]) as browser:
            for webgl in [False, True]:
                check(browser, origin, webgl)
                print(("WebGL2" if webgl else "WebGPU") + " section box, rotation, cut faces and outlines verified")
    finally:
        server.shutdown()
        server.server_close()
