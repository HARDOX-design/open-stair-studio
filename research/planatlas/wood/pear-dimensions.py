"""Read published uniform-rise schedules on previously identified project drawings.

Run after stairplan.py and pear.py with uv run --python 3.12 --with pillow
--with tesserocr python pear-dimensions.py. Only schedules with all four labelled
measurements are retained. We keep the source angles independent of the model.
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import threading

from PIL import Image
import tesserocr


ROOT = Path(os.environ.get("TEMP", "/tmp")) / "oss-planatlas-wood"
CACHE = ROOT / "pear"
WORKER = threading.local()
LABELS = {
    "floorHeight": r"Floor\s+height",
    "going": r"\bRun",
    "rise": r"Rise\s+Per\s+Step",
    "pitchDegrees": r"Angle\s+of\s+inci[a-z.]*",
}


def read_schedule(record, source_urls):
    url = source_urls[record["id"].removeprefix("pear-")]
    file = CACHE / hashlib.sha256(url.encode()).hexdigest()
    with Image.open(file) as image:
        width, height = image.size
        if width < 850:
            return None
        crop = image.convert("L").crop((round(width*.64), 0, width, round(height*.94)))
    if not hasattr(WORKER, "ocr"):
        WORKER.ocr = tesserocr.PyTessBaseAPI(path=str(ROOT), lang="eng", psm=tesserocr.PSM.SPARSE_TEXT)
    crop.thumbnail((950, 1560))
    WORKER.ocr.SetImage(crop)
    raw = WORKER.ocr.GetUTF8Text()
    result = {}
    for field, label in LABELS.items():
        match = re.search(label + r"[\s:.,|]*?(\d{2,4}[.,]\d{1,2})(?!\d)", raw, re.I)
        if not match:
            return None
        result[field] = float(match[1].replace(",", "."))
    if not (300 <= result["floorHeight"] <= 7000 and 80 <= result["going"] <= 550
            and 60 <= result["rise"] <= 350 and 10 < result["pitchDegrees"] < 75):
        return None
    return record["id"], result


def main():
    records = json.loads((ROOT/"pear-records.json").read_text(encoding="utf8"))
    cases = [json.loads(line) for line in (CACHE/"cases.jsonl").read_text(encoding="utf8").splitlines()]
    urls = {}
    for case in cases:
        code = re.search(r"casestudy-(\d+)", case["url"])
        if not code:
            continue
        for image in case["images"]:
            url = image["url"]
            key = f"{int(code[1]):04d}-" + hashlib.sha256(url.encode()).hexdigest()[:6]
            urls[key] = url
    with ThreadPoolExecutor(max_workers=3) as pool:
        result = dict(measurement for measurement in pool.map(lambda row: read_schedule(row, urls), records) if measurement)
    (ROOT/"pear-schedules.json").write_text(json.dumps(result, sort_keys=True, indent=2)+"\n", encoding="utf8")
    print(len(result), "drawings with four legible scheduled measurements")


if __name__ == "__main__":
    main()
