"""Read thick nosing strokes from the original Stairplan S-series PDF plan panels.

uv run --with pymupdf --with numpy --with pillow python measure-half-landings.py PDF_DIRECTORY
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
# Printed dimensions, in order of PDF pages 2 through 11. The first dimension
# terminates at the lowest nosing, the second at the upper finished floor edge.
ENTRY_TO_REAR = [1087, 1310, 1533, 1756, 1979, 2202, 2425, 2648, 2871, 3094]
FLOOR_TO_REAR = [3084, 2861, 2638, 2415, 2192, 1969, 1746, 1523, 1300, 1077]


def runs(bits):
    indices = np.flatnonzero(bits)
    return [(int(a[0]), int(a[-1])) for a in np.split(indices, np.flatnonzero(np.diff(indices) != 1) + 1) if len(a)]


def measure(rgb, hand, lower_count, upper_count):
    mask = rgb.max(axis=2) < 90
    height, width = mask.shape
    # The rear fascia is the first long black horizontal. Coloured
    # dimension lines occasionally interrupt it.
    for y in range(height//10, height//2):
        if mask[y].sum() > width*.38:
            ends = np.flatnonzero(mask[y])
            left, right = ends[0], ends[-1]
            break
    else:
        raise ValueError('Rear edge missing')

    def stations(fraction):
        x0, x1 = [round(left + f*(right-left)) for f in [fraction-.045, fraction+.045]]
        hits = mask[:, x0:x1].mean(axis=1) > .8
        strokes = [(a,b) for a,b in runs(hits) if y-4 <= a < height*.91]
        minimum = min(3,strokes[0][1]-strokes[0][0]+1)
        return [(a+b)/2 for a,b in strokes if b-a+1 >= minimum]

    lower, upper = stations(.225), stations(.773)
    if hand == 'LH':
        lower, upper = upper, lower
    # Both strips cross the rear board twice. The next bold line on the lower
    # lane is the landing nose. On the upper lane it is the first return tread.
    assert len(lower) >= 3+lower_count and len(upper) >= 3+upper_count, (hand,lower_count,lower,upper)
    assert abs(lower[0]-upper[0]) <= 1
    # The finished floor is the red dashed outline beyond the last bold
    # nosing, and has its own printed dimension to the outer rear edge.
    floor_nose = upper[2+upper_count]
    start = int(floor_nose)+3
    band = rgb[start:start+26, :width//2] if hand=='LH' else rgb[start:start+26, width//2:]
    red = (band[:,:,0]>125) & (band[:,:,0].astype(int)-band[:,:,1]>65) & (band[:,:,1]<155) & (band[:,:,2]<155)
    lengths = red.sum(axis=1)
    hits = np.flatnonzero(lengths > max(25,lengths.max()*.6))
    assert len(hits) and hits[-1]-hits[0]<=5
    return {'rearPx':lower[0], 'landingNosePx':lower[2], 'floorEdgePx':start+float(np.median(hits)),
            'lowerPx':list(reversed(lower[3:3+lower_count])), 'upperPx':upper[2:2+upper_count],
            'floorNosePx':upper[2+upper_count]}


def main():
    catalog = json.loads((HERE/'records.json').read_text(encoding='utf-8'))
    records = []
    for hand in ['LH', 'RH']:
        name = f'Stair-layouts-{hand.lower()}-half-landing-no-handrails.pdf'
        with pymupdf.open(Path(sys.argv[1])/name) as doc:
            for lower_count in range(1,11):
                page = doc[lower_count]
                image = max(page.get_image_info(xrefs=True), key=lambda item:item['bbox'][0])
                data = doc.extract_image(image['xref'])['image']
                rgb = np.asarray(Image.open(io.BytesIO(data)).convert('RGB'))
                upper_count = 11-lower_count
                ref = next(row for row in catalog if row['url'].endswith(f'{name}#page={page.number+1}'))
                assert hashlib.sha256(data).hexdigest() == ref['imageSha256']
                records.append({'id':ref['id'], 'hand':hand, 'lowerCount':lower_count, 'upperCount':upper_count,
                                'entryToRearMm':ENTRY_TO_REAR[lower_count-1], 'floorToRearMm':FLOOR_TO_REAR[lower_count-1],
                                **measure(rgb,hand,lower_count,upper_count)})
    (HERE/'half-landing-stations.json').write_text(json.dumps(records,indent=2)+'\n',encoding='utf-8')


if __name__ == '__main__':
    main()
