"""Read standard-rail steel dimensional prints for published Lapeyre catalogue items.

Python 3 (stdlib). Run in this directory. HTML is cached in the system temp
directory. Only factual measurements, source URLs and references are exported.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html import unescape
from pathlib import Path
from tempfile import gettempdir
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import json
import re
import time

BASE = "https://www.lapeyrestair.com"
CACHE = Path(gettempdir()) / "oss-planatlas-metal" / "public-prints"
CACHE.mkdir(parents=True, exist_ok=True)
POOL = 3
TARGET = 540


def fetch(url):
    dest = CACHE / sha256(url.encode()).hexdigest()
    if not dest.exists():
        for attempt in range(3):
            try:
                req = Request(url, headers={"User-Agent": "OpenStairStudio/1.0 (public dimensional drawing reference atlas)"})
                with urlopen(req, timeout=20) as response:
                    data = response.read()
                dest.write_bytes(data)
                break
            except OSError:
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
    return dest.read_text(encoding="utf-8")


def catalogue(slugs):
    query = urlencode({"slug": ",".join(slugs), "_fields": "id,permalink,name", "per_page": len(slugs)})
    content = fetch(BASE + "/wp-json/wc/store/v1/products?" + query)
    return json.loads(content) if content.lstrip().startswith("[") else []


def read_print(product):
    uid = product["id"]
    url = BASE + "/pdf-generator/?product_id=" + str(uid)
    sheet = fetch(BASE + "/pdf-generator/iframe.php?product_id=" + str(uid))
    if f'data-product="{uid}"' not in sheet or '/ats/carbon-steel-standard.jpg' not in sheet:
        return None
    measures = dict(re.findall(r'class="measurement ([\w-]+)">\s*<label>([^<]+)</label>', sheet))
    steps = int(re.search(r'Number of Risers:</span>\s*(\d+)', sheet)[1])
    number = lambda key: float(unescape(measures[key]).strip().rstrip("°"))
    dims = {key: round(25.4*number(source), 4) for key, source in [
        ("stairProjection", "stair-projection"), ("floorHeight", "stair-height"),
        ("riser", "riser-height"), ("treadDepth", "tread-depth"), ("projectedTread", "projected-tread")
    ]}
    dims["planWidth"] = round(23.5 * 25.4, 4)
    return {"id": f"lapeyre-ats-{uid}", "title": f"ATS {int(number('stair-angle'))}° · {number('stair-height'):g} in · {steps} optredes",
            "source": "Lapeyre Stair", "url": url, "productUrl": product["permalink"],
            "locator": f"Product {uid}, bovenaanzicht boven midden; horizontale maat Stair Projection",
            "categories": ["staal","steektrap"], "countKind": "maatbladvariant",
            "evidence": "Fabrikantblad van één bestaand artikel met stalen wisseltreden, rechte vlucht en bemaat bovenaanzicht. De contourafbeelding is schematisch en gedeeld.",
            "drawingFamily": "Lapeyre ATS carbon steel standard rail", "sourceUnit": "in",
            "dimensionsMm": dims, "risers": steps, "slopeDegrees": int(number("stair-angle"))}


def read_if_available(product):
    try:
        return read_print(product)
    except (OSError, UnicodeError, ValueError, KeyError, TypeError) as error:
        print(f"Unavailable or unreadable print {product['id']}: {error}", flush=True)
        return None


def main():
    index = fetch(BASE + "/sitemap_index.xml")
    sitemaps = [s for s in re.findall(r"<loc>([^<]+)", index) if re.search(r"/product-sitemap\d*\.xml$", s)]
    with ThreadPoolExecutor(POOL) as pool:
        slugs = []
        for xml in pool.map(fetch, sitemaps):
            slugs.extend(url.rstrip("/").split("/")[-1] for url in re.findall(r"<loc>([^<]+)", xml)
                         if re.search(r"/alternating-tread-stair-(56|68)-degree-[\d-]+-ht-carbon-steel-standard-rail-gray-primed/$",url))
        # Spread the checks across both nominal angles and the entire height range.
        # Single fixed finish and handrail family prevent finish-only duplicates.
        def by_size(slug):
            angle, height = re.search(r"stair-(\d+)-degree-([\d-]+)-ht", slug).groups()
            return (int(angle), float(height.replace("-", ".")))
        ordered = sorted(set(slugs), key=by_size)
        count = min(len(ordered), TARGET+24)
        selected = [ordered[round(i*(len(ordered)-1)/(count-1))] for i in range(count)]
        batches = [selected[i:i+12] for i in range(0,len(selected),12)]
        products = [p for batch in pool.map(catalogue,batches) for p in batch]
        records = sorted(filter(None,pool.map(read_if_available,products)), key=lambda r:(r["slopeDegrees"],r["dimensionsMm"]["floorHeight"]))
    save_records(records)
    print(f"{len(records)} available drawings from {len(products)} published articles",flush=True)


def save_records(records):
    path = Path(__file__).with_name("records.json")
    existing = json.loads(path.read_text(encoding="utf-8"))
    fixed = [r for r in existing if not r["id"].startswith("lapeyre-ats-")]
    known = {r["id"]:r for r in existing if r["id"].startswith("lapeyre-ats-")}
    known.update({r["id"]:r for r in records})
    unique = {}
    for r in known.values():
        d = r["dimensionsMm"]
        # A distinct XY envelope and tread pattern are required.
        unique.setdefault((d["stairProjection"],d["planWidth"],d["projectedTread"],r["risers"]),r)
    output = list(unique.values())[:TARGET]
    if not output:
        raise RuntimeError("No verified dimensional prints available")
    path.write_text(json.dumps(fixed + output, ensure_ascii=False,indent=2)+"\n", encoding="utf-8")
    print(f"{len(output)} distinct dimensional prints stored",flush=True)


if __name__ == "__main__":
    main()
