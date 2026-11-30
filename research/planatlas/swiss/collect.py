"""Extract paired staircase-room and flight footprints from Swiss Dwellings v3.

uv run --with shapely python collect.py /path/to/geometries.csv
Input: geometries.csv in the CC BY 4.0 archive at doi:10.5281/zenodo.7788422.
Original metre coordinates can be recovered with originM + outlineMm / 1000.
"""
import csv
import hashlib
import json
import sys
import zlib
from collections import defaultdict
from pathlib import Path

from shapely import from_wkt, normalize, set_precision, union_all
from shapely.affinity import translate
from shapely.geometry import Polygon

SOURCE = 'https://zenodo.org/records/7788422'
OUT = Path(__file__).resolve().parent


def rings(geom, x0, y0):
    return [[[round((x-x0)*1000, 2), round((y-y0)*1000, 2)] for x, y in ring.coords[:-1]]
            for ring in [geom.exterior, *geom.interiors]]


def collect(filename):
    checksum = 0
    with open(filename, 'rb') as raw:
        while chunk := raw.read(2**20):
            checksum = zlib.crc32(chunk, checksum)
    if checksum != 468039609:
        raise ValueError('Expected geometries.csv from Swiss Dwellings 3.0.0.')
    rooms, features = {}, defaultdict(list)
    with open(filename, encoding='utf-8', newline='') as f:
        for row in csv.DictReader(f):
            kind = row['entity_subtype']
            if kind not in ('STAIRS', 'STAIRCASE'):
                continue
            key = tuple(row[k] for k in ('site_id', 'building_id', 'plan_id', 'floor_id', 'area_id'))
            if kind == 'STAIRCASE' and row['entity_type'] == 'area':
                rooms[key] = row['geometry']
            elif kind == 'STAIRS' and row['entity_type'] == 'feature':
                features[key].append(row['geometry'])

    buildings, signatures, records = set(), set(), []
    for key in sorted(rooms, key=lambda k: tuple(float(v) for v in k)):
        site, building, plan, floor, area = key
        if (site, building) in buildings or key not in features:
            continue
        room = from_wkt(rooms[key])
        flight = [from_wkt(w) for w in sorted(set(features[key]))]
        if any(p.geom_type != 'Polygon' or not p.is_valid or p.area < .001 for p in [room, *flight]):
            continue
        x0, y0 = room.bounds[:2]
        outline = rings(room, x0, y0)
        stairs = [rings(p, x0, y0) for p in flight]
        # GEOS expectation operates on exactly the same 0.01 mm fixture as Studio.
        space = Polygon(outline[0], outline[1:])
        drawn = union_all([Polygon(s[0], s[1:]) for s in stairs])
        if space.is_empty or drawn.is_empty or not space.is_valid or not drawn.is_valid:
            continue
        signature = (normalize(set_precision(space, 1)).wkb, normalize(set_precision(drawn, 1)).wkb)
        if signature in signatures:
            continue
        signatures.add(signature)
        buildings.add((site, building))
        # A translated control tests detection of contact with the boundary.
        # The translation is a test input. The unshifted view is the source plan.
        shift = [350, -225]
        cases = []
        for dx, dy in [[0, 0], shift]:
            placed = translate(drawn, xoff=dx, yoff=dy)
            outside = placed.difference(space).area
            # Studio quantises section vertices to 0.1 mm. Keep near-contact
            # cases in the results, with an independent 0.25 mm boundary band.
            expected = ('outside' if placed.difference(space.buffer(.25)).area > .01
                        else 'precheck' if space.buffer(-.25).covers(placed) else 'grensgeval')
            cases.append({'shiftMm':[dx,dy], 'outsideAreaMm2':round(outside, 6), 'expected':expected})
        records.append({
            'id':f'ch-{site}-{building}-{plan}-{floor}-{area.split(".")[0]}',
            'title':f'Trappenhuis · gebouw {building} · plan {plan}',
            'source':'Archilyse AG / Swiss Dwellings v3.0.0', 'url':SOURCE,
            'locator':f'geometries.csv · site {site} · building {building} · plan {plan} · floor {floor} · area {area}',
            'categories':['trappenhuis'], 'countKind':'gebouwcontour',
            'evidence':'Gekoppelde area/STAIRCASE en feature/STAIRS op hetzelfde bronplan en dezelfde verdieping.',
            'originM':[x0,y0], 'outlineMm':outline, 'stairPolygonsMm':stairs, 'cases':cases,
        })
    dest = OUT/'records.json'
    dest.write_text(json.dumps(records, separators=(',', ':'), ensure_ascii=False)+'\n', encoding='utf-8')
    print(len(records), 'distinct buildings', hashlib.sha256(dest.read_bytes()).hexdigest())


if __name__ == '__main__':
    collect(sys.argv[1])
