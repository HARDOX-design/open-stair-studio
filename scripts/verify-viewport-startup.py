"""Cold IFCX open and renderer teardown stress, without using the foreground desktop.

From the repository root after npm ci, generate the IFCX samples automatically.
Use --fixtures output/release-2026.52.0 to check an existing release set.
uv run --python 3.12 --with pywin32 --with playwright --with pillow python -B scripts/verify-viewport-startup.py --desktop "path/to/open-stair-studio.exe"
Use --url http://127.0.0.1:5173 for headless Edge.
"""
import argparse
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import uuid

from PIL import Image, ImageChops
from browser_handoff import run_handoff


# Use a fresh WebView document for each race. Dispatch the real input event as soon
# as Svelte mounts, before Playwright's actionability checks or a renderer promise.
COLD_OPEN = """
(file) => {
  localStorage.clear();
  window.canvasCount = 0;
  const canvases = new WeakSet();
  new MutationObserver(records => {
    for (const record of records) for (const child of record.addedNodes) {
      if (child.matches?.('canvas[aria-label="3D-model van de trap"]') && !canvases.has(child)) {
        canvases.add(child);
        window.canvasCount++;
      }
    }
  }).observe(document, {subtree:true, childList:true});
  const watcher = new MutationObserver(() => {
    const input = document.querySelector('input[accept*=".oss.json"]');
    if (!input) return;
    if (!window.startProbe) {
      window.startProbe = {backend: document.querySelector('.surface')?.dataset.backend || 'pending'};
      const files = new DataTransfer();
      files.items.add(new File([file.text], file.name, {type:'application/json'}));
      input.files = files.files;
      input.dispatchEvent(new Event('change', {bubbles:true}));
    }
    const button = document.querySelector('dialog[open][aria-label="IFCX-bestandsdetails"] .oa-button--primary');
    if (button) {
      watcher.disconnect();
      window.startProbe.beforeConfirm = document.querySelector('.surface')?.dataset.backend || 'pending';
      button.click();
      window.startProbe.confirmed = true;
    }
  });
  watcher.observe(document, {childList:true, subtree:true, attributes:true, attributeFilter:['open']});
}
"""


def frame(page):
    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    data = page.locator('.surface canvas').screenshot(timeout=10000)
    image = Image.open(io.BytesIO(data)).convert('RGB')
    image.thumbnail((360, 260))
    low, high = image.convert('L').getextrema()
    assert high - low > 15, 'Blank viewport'
    return image


def exercise(page, tag):
    page.wait_for_function("""() => {
        const s=document.querySelector('.surface');
        return s?.dataset.backend && s.dataset.camera && s.querySelector('canvas') && !document.querySelector('.viewport .notice');
    }""", timeout=15000)
    surface = page.locator('.surface')
    assert surface.locator('canvas').count() == 1
    before = frame(page)
    camera = surface.get_attribute('data-camera')
    surface.press('ArrowRight')
    page.wait_for_function("old => document.querySelector('.surface').dataset.camera !== old", arg=camera, timeout=3000)
    after = frame(page)
    assert ImageChops.difference(before, after).getbbox(), 'No visible rotation'
    box = surface.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    for action in ['orbit', 'pan', 'zoom']:
        camera = surface.get_attribute('data-camera')
        page.mouse.move(x, y)
        if action == 'zoom':
            page.mouse.wheel(0, -120)
        else:
            button = 'left' if action == 'orbit' else 'right'
            page.mouse.down(button=button)
            page.mouse.move(x + 54, y + 34, steps=4)
            page.mouse.up(button=button)
        page.wait_for_function("old => document.querySelector('.surface').dataset.camera !== old", arg=camera, timeout=3000)
    camera = surface.get_attribute('data-camera')
    surface.press('f')
    page.wait_for_function("old => document.querySelector('.surface').dataset.camera !== old", arg=camera, timeout=3000)
    frame(page)
    print(tag, surface.get_attribute('data-backend'), 'canvases', page.evaluate("window.canvasCount ?? 'untracked'"),
          'visible, rotation, pan, zoom and fit OK', flush=True)


def check(page, folder, count):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('crash', lambda _: errors.append('renderer crashed'))
    page.on('dialog', lambda d: d.accept())
    def console(msg):
        if msg.type == 'warning' and 'Open BIM Suite' in msg.text:
            print(msg.text[:600])
        if msg.type == 'error' or 'Open BIM Suite viewport' in msg.text:
            errors.append(msg.text[:500])
    page.on('console', console)
    page.set_default_timeout(10000)
    upload = page.locator('input[accept*=".oss.json"]')
    types = {'straight':'straight', 'winder':'quarter_winder', 'pair':'steel'}
    files = [folder / (name + '.ifcx') for name in types]
    session = page.context.new_cdp_session(page)
    session.send('Page.enable')
    try:
        # First open directly in the process created by the desktop launcher.
        upload.set_input_files('examples/bim-steektrap-vergelijking.oss.json')
        page.wait_for_function("() => document.querySelector('#floor-height')?.value === '3000'")
        exercise(page, 'native .oss.json')
        upload.set_input_files(files[0])
        page.locator('dialog[open][aria-label="IFCX-bestandsdetails"] .oa-button--primary').evaluate('b => b.click()')
        exercise(page, 'native .ifcx')
        for path in files:
            payload = json.dumps(dict(name=path.name, text=path.read_text(encoding='utf8')))
            hook = session.send('Page.addScriptToEvaluateOnNewDocument', {'source': f'({COLD_OPEN})({payload})'})
            try:
                page.reload(wait_until='commit')
                page.wait_for_function('() => window.startProbe?.confirmed && !document.querySelector("dialog[open]")')
                probe = page.evaluate('window.startProbe')
                print(path.name, probe, flush=True)
                assert probe['backend'] == 'pending'
                page.wait_for_function("v => document.querySelector('#ontwerp-type')?.value === v", arg=types[path.stem])
                exercise(page, path.name)
            finally:
                session.send('Page.removeScriptToEvaluateOnNewDocument', {'identifier':hook['identifier']})
        baseline = page.evaluate('window.canvasCount')
        for i in range(count):
            for path in files:
                upload.set_input_files(path)
                page.locator('dialog[open][aria-label="IFCX-bestandsdetails"] .oa-button--primary').evaluate('b => b.click()')
                page.wait_for_function("v => document.querySelector('#ontwerp-type')?.value === v", arg=types[path.stem])
            for kind in ['concrete', 'steel', 'straight', 'quarter_turn', 'straight']:
                page.locator('#ontwerp-type').select_option(kind)
            for view in ['Plattegrond', '3D-model', 'Doorsnede', '3D-model'] * 3:
                page.locator('.document-tabs').get_by_role('tab', name=view, exact=True).evaluate('b => b.click()')
            for label in ['Bovenkwart met hoekspil · De Vries', 'Kwartslag met bordes op 1350 mm · Wattjes-stootborden']:
                page.get_by_role('tab', name='Werkstroom Start').evaluate('b => b.click()')
                page.locator('#practice-example').select_option(label=label)
            exercise(page, f'cycle {i+1}')
        assert page.evaluate('window.canvasCount') == baseline, 'Renderer allocated again during rapid view switching'
        assert not errors, errors[:5]
    except Exception:
        print('Errors', page.evaluate('window.startProbe'), errors[:6], 'status', page.locator('.notice,dialog[open],.view-heading').all_text_contents()[:4])
        raise


def main():
    parser = argparse.ArgumentParser()
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument('--desktop')
    target.add_argument('--url')
    parser.add_argument('--fixtures', type=Path)
    parser.add_argument('--cycles', type=int, default=3)
    args = parser.parse_args()
    if args.desktop and __name__ != 'isolated':
        import win32service, win32con, win32event, win32process
        import os
        name = 'OSSViewport' + uuid.uuid4().hex
        desktop = win32service.CreateDesktop(name, 0, win32con.MAXIMUM_ALLOWED, None)
        startup = win32process.STARTUPINFO()
        startup.lpDesktop = 'winsta0\\' + name
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / 'log.txt'
            wrapper = ("import runpy,sys;sys.stdout=sys.stderr=open(sys.argv.pop(1),'w',encoding='utf8');"
                       "sys.path.insert(0,'scripts');runpy.run_path('scripts/verify-viewport-startup.py',run_name='isolated')")
            command = [sys.executable, '-B', '-c', wrapper, str(log), *sys.argv[1:]]
            handle, thread, _, _ = win32process.CreateProcess(sys.executable, subprocess.list2cmdline(command),
                None, None, False, win32con.CREATE_NO_WINDOW, None, os.getcwd(), startup)
            thread.Close()
            win32event.WaitForSingleObject(handle, win32event.INFINITE)
            print(log.read_text(encoding='utf8'))
            return win32process.GetExitCodeProcess(handle)
    with tempfile.TemporaryDirectory() as tmp:
        fixtures = args.fixtures or Path(tmp)
        if args.fixtures is None:
            subprocess.run(['node', 'scripts/verify-ifcx-project.mjs', str(fixtures)], check=True,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8')
        run_handoff(['--desktop', args.desktop] if args.desktop else [args.url],
                    lambda p, _: check(p, fixtures, args.cycles))


if __name__ in ('__main__', 'isolated'):
    sys.exit(main())
