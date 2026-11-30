"""Collect FAKRO's individually published Polish attic ladder plans (stdlib plus Pillow).

Checks the publisher breadcrumb, model, nominal opening, explicitly labelled top
view and image content. Some equal openings lead to different ladder runs; these
are only distinct when the actual drawn plan differs. Run with Python 3 and Pillow.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html import unescape
from io import BytesIO
from pathlib import Path
from tempfile import gettempdir
from urllib.request import Request, urlopen
import json
import re

from PIL import Image, ImageChops

BASE = "https://archispace.com"
CACHE = Path(gettempdir()) / "oss-planatlas-metal" / "fakro-items"
CACHE.mkdir(exist_ok=True, parents=True)


def load(url):
    path = CACHE / sha256(url.encode()).hexdigest()
    if path.exists():
        return path.read_bytes()
    with urlopen(Request(url, headers={"User-Agent": "OpenStairStudio/1.0 (stair reference atlas)"}), timeout=20) as response:
        data = response.read()
    path.write_bytes(data)
    return data


def locations(url):
    return re.findall(r"<loc>([^<]+)", load(url).decode("utf-8"))


def read_item(url):
    html = load(url).decode("utf-8").replace(r'\"', '"')
    if not re.search(r'href="/pl/search/folder/[^"]+">Schody strychowe</a>', html):
        return None
    title = unescape(re.search(r"<h1[^>]*>(.*?)</h1>", html)[1])
    dims = re.search(r"(\d+)\s*[x×]\s*(\d+)\s*cm", title, flags=re.I)
    family = re.search(r"\bL[A-Z]{2}\b", title)
    top = re.search(r'\{"url":"(https://media\.crystallize\.com/[^"]+)","altText":"widok z góry"', html, re.I)
    if not (dims and family and top):
        return None
    with Image.open(BytesIO(load(top[1]))) as image:
        plate = image.convert("RGBA")
        white = Image.new("RGB", plate.size, "white")
        white.paste(plate, mask=plate.getchannel("A"))
        ink = ImageChops.invert(white.convert("L")).point(lambda v: 255 if v > 70 else 0)
        bounds = ink.getbbox()
        if not bounds:
            return None
        drawing = ink.crop(bounds)
        if min(drawing.size) < 25:
            return None
        fingerprint = sha256(drawing.tobytes()).hexdigest()
    width, length = (int(v)*10 for v in dims.groups())
    uid = url.split("/")[-1]
    material = "hout" if family[0] in {"LWK","LWS","LDK","LWF","LTK"} else "staal" if family[0] in {"LMS","LSF","LST"} else None
    return dict(id="fakro-archispace-"+uid,title=title,source="FAKRO / Archispace",url=url,
                locator=f"Artikel {uid}, 2D-plaat ‘widok z góry’",categories=["vlizotrap"]+([material] if material else []),
                countKind="maatbladvariant",drawingFamily="FAKRO "+family[0],
                evidence="Gepubliceerd FAKRO-artikel met sparingmaat in titel en afzonderlijk gelabeld bovenaanzicht. De fabrikant groepeert LW, LTK en LDK onder houten ladders en LM en LS onder metalen ladders met staal als basismateriaal (EPD 01-11/2024, blad 4–5).",
                materialSourceUrl="https://www.fakro.com/att/COMMON/declarations/epd-fakro-loft-ladders.pdf",
                dimensionsMm=dict(openingWidth=width,openingLength=length),imageUrl=top[1],imageFingerprint=fingerprint)


def try_read(url):
    try:
        return read_item(url)
    except (OSError, ValueError, TypeError) as error:
        print(f"Unreadable: {url} ({error})", flush=True)
        return None


def main():
    with ThreadPoolExecutor(3) as pool:
        # Cluster of the manufacturer's attic ladder import, selected from real
        # sitemap URLs; the breadcrumb below independently identifies each item.
        urls = sorted({url for group in pool.map(locations,locations(BASE+"/sitemap-pl-product.xml"))
                       for url in group if re.search(r"/variant/671627[0-4]",url)})
        rows = [r for r in pool.map(try_read,urls) if r]
    unique = {}
    for row in rows:
        dim = row["dimensionsMm"]
        key = dim["openingWidth"],dim["openingLength"],row["imageFingerprint"]
        unique.setdefault(key,row)
    path = Path(__file__).with_name("records.json")
    existing = {r["id"]:r for r in json.loads(path.read_text(encoding="utf-8"))
                if not r["id"].startswith("fakro-archispace-")}
    for row in unique.values():
        existing[row["id"]] = row
    path.write_text(json.dumps(list(existing.values()),ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(f"{len(unique)} distinct article/family plan sizes; {len(rows)} publicly verified item views.")


if __name__ == "__main__":
    main()
