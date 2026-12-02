"""Extract the two saw lines of each AA quarter-turn stringer from its IFC side face.

uv run --python 3.12 --with ifcopenshell --with shapely python research/planatlas/wood/measure-aa-stringers.py CACHE [--write]
"""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile

import ifcopenshell
import ifcopenshell.geom
from ifcopenshell.util.shape import get_faces, get_vertices
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[3]
TARGET = ROOT / 'src' / 'aa-stringer-sections.json'


def saw_lines(points):
    left, right = min(x for x, _ in points), max(x for x, _ in points)
    starts = [i for i, p in enumerate(points) if abs(p[0] - left) < .005]
    ends = [i for i, p in enumerate(points) if abs(p[0] - right) < .005]
    lines = []
    for i in starts:
        for direction in (-1, 1):
            j = (i + direction) % len(points)
            if j in starts:
                continue
            indices = [i, j]
            while j not in ends:
                j = (j + direction) % len(points)
                indices.append(j)
            line = [[round(float(n), 4) for n in points[k]] for k in indices]
            assert all(b[0] >= a[0] - .001 for a, b in zip(line, line[1:]))
            lines.append(line)
    assert len(lines) == 2
    return sorted(lines, key=lambda line: -line[0][1])


def measure(code, folder):
    with ZipFile(folder / (code + '.zip')) as archive:
        model = ifcopenshell.file.from_string(archive.read(code + '.ifc').decode('latin1'))
    settings = ifcopenshell.geom.settings()
    settings.set('use-world-coords', True)
    shapes = {}
    for p in model.by_type('IfcBuildingElementPart'):
        if not p.Name.startswith(('Boom ', 'Trede ')):
            continue
        s = ifcopenshell.geom.create_shape(settings, p)
        v = get_vertices(s.geometry) * 1000
        xy = -v[:, :2] if '-BK-' in code else np.column_stack((v[:, 1], -v[:, 0]))
        shapes[p.Name] = (np.column_stack((xy, v[:, 2])), get_faces(s.geometry))
    low = np.vstack([v for v, _ in shapes.values()]).min(axis=0)
    result = {}
    for name, (vertices, faces) in shapes.items():
        if not name.startswith('Boom '):
            continue
        v = vertices - low
        outer, entry = 'Rechts' in name, ' 1 ' in name
        axis = 0 if entry else 1
        across = 1 - axis
        sign = -1 if outer == entry else 1
        front = (min if sign > 0 else max)(v[:, across])
        patches = [Polygon(v[f][:, [axis, 2]].round(4)) for f in faces if max(abs(v[f, across] - front)) < .001]
        section = unary_union(patches).simplify(.0002)
        assert section.geom_type == 'Polygon' and not section.interiors
        assert abs(np.ptp(v[:, across]) - 38) < .001
        upper, lower = saw_lines(list(section.exterior.coords[:-1]))
        key = ('outer-' if outer else 'inner-') + ('entry' if entry else 'exit')
        result[key] = dict(inside=round(float(front), 4), upper=upper, lower=lower)
    return result


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('cache', type=Path)
    args.add_argument('--write', action='store_true')
    options = args.parse_args()
    models = json.loads((ROOT / 'src' / 'aa-quarter-plans.json').read_text())
    rows = {row['code']: measure(row['code'], options.cache) for row in models}
    if options.write:
        TARGET.write_text(json.dumps(rows, separators=(',', ':')) + '\n')
    else:
        assert rows == json.loads(TARGET.read_text())
    print('Gemeten wangdelen per cataloguscode:', {k: len(v) for k, v in rows.items()})
