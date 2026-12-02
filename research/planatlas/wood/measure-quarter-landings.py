"""Extract the native drawing strokes on the two S5QL6N plan sheets.

uv run --with pillow --with pymupdf --with numpy python measure-quarter-landings.py PDF_DIRECTORY
"""
import hashlib
import io
import json
import sys
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image

HERE = Path(__file__).resolve().parent


def strokes(mask):
    hits = np.flatnonzero(mask)
    return [(r[0] + r[-1])/2 for r in np.split(hits, np.flatnonzero(np.diff(hits) > 1)+1)
            if len(r) >= 2]


def measure(image, hand):
    rgb = np.asarray(Image.open(io.BytesIO(image)).convert("RGB"))
    black = rgb.max(axis=2) < 100
    red = (rgb[:,:,0] > 160) & (rgb[:,:,0].astype(int)-rgb[:,:,1] > 115) & (rgb[:,:,2] < 115)
    height, width = black.shape
    # Position of the two red dashed floor datums. Ignore dimension lines on
    # the opposite side of the sheet and the maker's name in the footer.
    side = slice(0, width//2) if hand == "lh" else slice(width//2, width)
    floor = int(red[:, side].sum(axis=0).argmax() + side.start)
    entry = int(red[:int(.85*height)].sum(axis=1).argmax())
    top = next(y for y in range(height//10, entry) if black[y].sum() > .42*width)
    # Two transverse measurement strips, well inside the clear width and off
    # the lettering and balustrade. Thick continuous strokes mark the noses.
    direction = 1 if hand == "rh" else -1
    estimated_width_px = 858*(entry-top)/1979
    x = round((.11 if hand == "rh" else .92)*width + direction*.3*estimated_width_px)
    y = round(top+.38*estimated_width_px)
    lower = strokes(black[:, x-4:x+5].mean(axis=1) > .85)
    upper = strokes(black[y-4:y+5, :].mean(axis=0) > .85)
    lower = [value for value in lower if top-2 <= value <= entry+5]
    upper = sorted([value for value in upper if (floor-value)*direction >= -4],
                   reverse=hand == "lh")
    assert len(lower) == 8, (hand,lower)
    # Outer wall line, inside wall line, six tread noses, floor nosing.
    assert len(upper) == 9, (hand,upper)
    return dict(outerTop=lower[0], entryNose=lower[-1], lowerNoses=lower[3:][::-1],
                landingNose=lower[2], outerSide=upper[0], floorEdge=floor,
                upperNoses=upper[2:-1], floorNose=upper[-1])


if __name__ == "__main__":
    observations = []
    for hand in ("rh", "lh"):
        filename = f"Stair-layouts-{hand}-quarter-landing-no-handrails.pdf"
        with pymupdf.open(Path(sys.argv[1])/filename) as document:
            page = document[6]
            panel = max(page.get_image_info(xrefs=True), key=lambda entry: entry["bbox"][0])
            image = document.extract_image(panel["xref"])["image"]
            observations.append(dict(hand=hand, source=f"https://www.stairplan.com/stair-plan-pdfs/{filename}#page=7",
                                     entryToRear=1979, sideToFloor=2193, modelWidth=858,
                                     imageSha256=hashlib.sha256(image).hexdigest(), **measure(image, hand)))
    (HERE/"quarter-landing-stations.json").write_text(json.dumps(observations, indent=2)+"\n", encoding="utf-8")
