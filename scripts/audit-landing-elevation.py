"""Read production DXF, LinuxCNC, IFC4 and IFCX from export-landing-elevation.mjs.

uv run --no-project --python 3.13 --with ifcopenshell==0.9.0.post1 scripts/audit-landing-elevation.py FIXTURE_ROOT
"""
import argparse
import json
import math
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

import ifcopenshell
import ifcopenshell.geom
import numpy as np
from ifcopenshell.util.element import get_psets
from ifcopenshell.util.shape import get_vertices

HERE = Path(__file__).resolve().parent
XY = re.compile(r"G[01] X([-\d.]+) Y([-\d.]+)")
PLUNGE = re.compile(r"G1 Z([-\d.]+)")


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def close(label, actual, expected, tolerance=.002):
    if not math.isclose(actual, expected, rel_tol=0, abs_tol=tolerance):
        raise AssertionError(f"{label}: {actual:.5f} mm, expected {expected:.5f} mm")


def dxf_polygons(path):
    lines = path.read_text().splitlines()
    result = []
    poly = None
    for key, value in zip(lines[::2], lines[1::2]):
        group = int(key)
        if group == 0:
            poly = {} if value == 'LWPOLYLINE' else None
        elif poly is not None:
            if group == 8:
                poly['layer'] = value
                poly['points'] = []
                result.append(poly)
            elif group == 10:
                poly['points'].append([float(value)])
            elif group == 20:
                poly['points'][-1].append(float(value))
    return [(p['layer'], np.array(p['points'])) for p in result]


def program_pockets(path):
    current = None
    pockets = {}
    routines = {}
    routine = None
    for line in path.read_text().splitlines():
        if line.endswith(' sub'):
            routine = routines.setdefault(line.split()[0], [])
        elif line.endswith(' endsub'):
            routine = None
        elif routine is not None:
            xy = XY.match(line)
            if xy:
                routine.append(tuple(map(float, xy.groups())))
        elif line.startswith('(Pocket '):
            current = line[:-1].split(' / ')[1]
            assert current not in pockets, (path, current)
            pockets[current] = ([], [])
        elif current:
            paths, depths = pockets[current]
            if line.startswith('G0 X'):
                paths.append([])
            if xy := XY.match(line):
                paths[-1].append(tuple(map(float, xy.groups())))
            elif plunge := PLUNGE.match(line):
                depths.append(-float(plunge[1]))
            elif line.endswith(' call'):
                paths[-1].extend(routines[line.split()[0]])
    return pockets


def central_section(points, frame):
    # Rotate machine XY to run/Z, then intersect each line segment with
    # a vertical section halfway along the housing, away from corner relief.
    xz, yz = frame['xAxis']['z'], frame['yAxis']['z']
    points = np.asarray(points)
    run = points[:, 0] * yz - points[:, 1] * xz
    z = points[:, 0] * xz + points[:, 1] * yz + frame['origin']['z']
    station = (min(run) + max(run)) / 2
    hits = []
    for a, b, za, zb in zip(run, run[1:], z, z[1:]):
        if min(a, b) <= station <= max(a, b) and abs(b-a) > .000001:
            hits.append(za + (station-a) * (zb-za) / (b-a))
    return min(hits), max(hits)


def expected_geometry(model):
    stair = model['stair']
    n, h = stair['risers'], stair['floorHeight']
    peil = stair.get('landingElevationMm', 0)
    split = stair.get('landingRiser', 0) or (math.floor(n * peil / h + .5) if peil else (n+1)//2)
    landing = peil or h * split / n
    rises = [landing / split, (h - landing) / (n - split)]
    mark = stair['mark']
    steps, boards = {}, {}
    stair_level, prev_thickness, index = 0, 0, 0
    rear = stair['riserJoint'] in ('full-contour', 'rear-fixed')
    depth = stair['riserGrooveDepth']
    travel = depth - min(model['joinery']['clearance']/2, depth/4)
    for flight, count in enumerate([split, n-split]):
        for j in range(1, count+1):
            level = (landing if flight else 0) + j*rises[flight]
            if j < count:
                index += 1
                tag = f'{mark}-TD-{index:02}'
                steps[tag] = level
                thickness = stair['treadThickness']
            else:
                tag = f'{mark}-V{flight+1}-UIT'
                thickness = 0 if flight else stair['landingThickness']
            bottom = stair_level - (prev_thickness if rear else 0)
            top = level - thickness
            boards[tag+'-SB'] = (bottom - (travel if not rear and prev_thickness else 0),
                                 top + (travel if thickness else 0), bottom, top)
            stair_level, prev_thickness = level, thickness
    return split, landing, rises, steps, boards


def audit(directory):
    model = read(directory/'project.json')
    stair = model['stair']
    out = directory/'workshop'
    join = model['joinery']
    split, landing, rises, steps, boards = expected_geometry(model)
    ifc = ifcopenshell.open(str(directory/'stair.ifc'))
    attributes = {a['openaec::ifc4::element']['globalId']: a for node in read(directory/'stair.ifcx')['data']
                  if 'openaec::ifc4::element' in (a := node['attributes'])}
    settings = ifcopenshell.geom.settings()
    settings.set('use-world-coords', True)
    solids = {}
    centres = {}
    floor = model.get('bim', {}).get('originZ', 0)
    for product in ifc.by_type('IfcElement'):
        if not product.Representation or not product.Tag:
            continue
        shape = ifcopenshell.geom.create_shape(settings, product)
        vertices = get_vertices(shape.geometry)
        usd = np.array(attributes[product.GlobalId]['usd::usdgeom::mesh']['points']).reshape(-1, 3)
        for calc in (np.min, np.max):
            assert np.max(np.abs(calc(vertices, axis=0)-calc(usd, axis=0))) < .0001, product.Tag
        solids[product.Tag] = (vertices[:, 2].min()*1000-floor, vertices[:, 2].max()*1000-floor)
        centres[product.Tag] = (vertices.min(axis=0) + vertices.max(axis=0))[:2]*500
    for tag, top in steps.items():
        close(tag, solids[tag][1], top)
    tread_centres = np.array([centres[tag] for tag in steps])
    lower = tread_centres[1] - tread_centres[0]
    upper = tread_centres[-1] - tread_centres[-2]
    sign = 1 if stair['turnDirection'] == 'left' else -1
    along = lower / np.linalg.norm(lower)
    normal = np.array([-along[1], along[0]])
    direction = {'quarter_turn': sign*normal, 'half_turn': -along, 'landing': along}[stair['type']]
    assert np.linalg.norm(upper-stair['going']*direction) < .01, (directory.name, upper)
    if stair['type'] == 'half_turn':
        assert sign * np.dot(tread_centres[-1]-tread_centres[0], normal) > stair['width']/2
    deck = next(s for s in ifc.by_type('IfcSlab') if s.PredefinedType == 'LANDING')
    close(deck.Tag, solids[deck.Tag][1], landing)
    close(deck.Tag, solids[deck.Tag][0], landing-stair['landingThickness'])
    flights = sorted(ifc.by_type('IfcStairFlight'), key=lambda f: f.Name)
    assert len(flights) == 2
    for flight, rise, count in zip(flights, rises, [split, stair['risers']-split]):
        assert flight.NumberOfRisers == count
        close(flight.Name, flight.RiserHeight*1000, rise)
        close(flight.Name, get_psets(flight)['Pset_StairFlightCommon']['RiserHeight']*1000, rise)
        usd = attributes[flight.GlobalId]['openaec::ifc4::element']
        assert usd['NumberOfRisers'] == count
        close(flight.Name+' IFCX', usd['RiserHeight']*1000, rise)
        close(flight.Name+' IFCX Pset', usd['propertySets']['Pset_StairFlightCommon']['RiserHeight']['value']*1000, rise)
    stair_element, = ifc.by_type('IfcStair')
    psets = get_psets(stair_element)
    close('IFC design elevation', psets['Pset_OpenStairStudio_Design']['LandingElevation_mm'], landing)
    usd_sets = attributes[stair_element.GlobalId]['openaec::ifc4::element']['propertySets']
    close('IFCX design elevation', usd_sets['Pset_OpenStairStudio_Design']['LandingElevation_mm']['value'], landing)
    for fields, key in [('Pset_StairCommon','RiserHeight'), ('Pset_OpenStairStudio_Design','RiserHeight_mm')]:
        for sets in [psets, usd_sets]:
            assert (key in sets[fields]) == math.isclose(*rises)

    for tag, (low, high, bottom, top) in boards.items():
        close(tag+' IFC lower', solids[tag][0], low)
        close(tag+' IFC upper', solids[tag][1], high)
        profile = [p for layer, p in dxf_polygons(out/(tag+'.dxf')) if layer == 'OSS-PROFIEL']
        yy = np.concatenate(profile)[:, 1]
        close(tag+' DXF', yy.max()-yy.min(), high-low)
        for file in out.glob(tag+'__*.ngc'):
            lines = file.read_text().splitlines()
            # Datum K is centred on blank height, encoded in fixture coordinates.
            if '__bovenkant.' in file.name or '__voet.' in file.name:
                datum = next(line for line in lines if line.startswith('(One file per fixture'))
                dk = float(re.search(r' Z([-\d.]+?)\.\)', datum)[1])
                close(file.name+' blank', -2*dk, high-low)
                depth = max(-float(m[1]) for line in lines if (m := PLUNGE.match(line)))
                close(file.name+' shoulder', depth, high-top if '__bovenkant.' in file.name else bottom-low)
            else:
                # On the indexed ends the Y-axis is vertical; the cutter
                # clears the full blank past both edges by one tool radius.
                diameter = float(re.search(r'end mill D([\d.]+) mm', lines[3])[1])
                ys = [float(m[2]) for line in lines if (m := XY.match(line))]
                close(file.name+' lower edge', min(ys), -diameter/2)
                close(file.name+' upper edge', max(ys), high-low+diameter/2)
    beams = read(out/'fixture-frames.json')
    assert len(beams) == 4
    seen = Counter()
    for beam, frame in beams.items():
        pockets = program_pockets(out/(beam+'.ngc'))
        patterns = dxf_polygons(out/(beam+'.dxf'))
        grooves = [p for layer, p in patterns if layer.startswith('OSS-POCKET-D')]
        radius = float(re.search(r'end mill D([\d.]+) mm', (out/(beam+'.ngc')).read_text())[1])/2
        beam_steps = [tag for tag in pockets if tag in steps]
        assert len(beam_steps) == len(grooves) > 0
        for tag, poly in zip(beam_steps, grooves):
            seen[tag] += 1
            paths, depths = pockets[tag]
            close(beam+' pocket depth '+tag, max(depths), join['depth'])
            low, high = central_section(np.vstack([poly, poly[0]]), frame)
            top = steps[tag]
            expected_low, expected_high = top-stair['treadThickness']-join['clearance']/2, top+join['clearance']/2
            close(beam+' DXF bottom '+tag, low, expected_low)
            close(beam+' DXF top '+tag, high, expected_high)
            low, high = central_section(paths[-1], frame)
            close(beam+' G-code bottom '+tag, low-radius, expected_low, .01)
            close(beam+' G-code top '+tag, high+radius, expected_high, .01)
        board_tags = [tag for tag in pockets if tag in boards]
        board_grooves = [p for layer, p in patterns if layer.startswith('OSS-STOOTBORD-D')]
        assert len(board_tags) == len(board_grooves) == len(beam_steps)
        for tag, poly in zip(board_tags, board_grooves):
            low, high = central_section(np.vstack([poly, poly[0]]), frame)
            _, _, bottom, top = boards[tag]
            assert bottom < low < high < top, (beam, tag, bottom, low, high, top)
            paths, depths = pockets[tag]
            close(tag+' housing depth', max(depths), join['depth'])
            a, b = central_section(paths[-1], frame)
            close(tag+' G-code groove bottom', a-radius, low, .01)
            close(tag+' G-code groove top', b+radius, high, .01)
    assert seen == Counter({tag:2 for tag in steps})
    board_programs = list(out.glob('*-SB__*.ngc'))
    if stair['riserJoint'] == 'housed':
        assert board_programs
    print(f'{directory.name}: {split}+{stair["risers"]-split}, deck {landing:g}, '
          f'rises {rises[0]:g}/{rises[1]:g}, {sum(seen.values())} CNC tread houses, '
          f'{len(boards)} boards, {len(board_programs)} board programs, {len(solids)} IFC/IFCX products', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    args = parser.parse_args()
    cases = sorted(p.parent for p in args.root.glob('*/project.json'))
    required = {f'{typ}-{hand}' for typ in ('landing', 'quarter_turn', 'half_turn') for hand in ('left','right')}
    required.update(['quarter_turn-left-manual', 'quarter_turn-left-legacy'])
    assert required <= {p.name for p in cases}
    for directory in cases:
        subprocess.run(['node', HERE/'export-landing-workshop-check.mjs', directory], check=True)
        audit(directory)
    # Move the posted upper-flight toolpath one millimetre upwards in
    # assembly coordinates, keeping its depths, comments and DXF intact.
    with TemporaryDirectory() as temp:
        copy = Path(temp)/'altered'
        shutil.copytree(args.root/'quarter_turn-right', copy)
        beam = next((copy/'workshop').glob('*WG2-L.ngc'))
        data = beam.read_text()
        frame = read(copy/'workshop'/'fixture-frames.json')[beam.stem]
        def raised(match):
            x = float(match[1]) + frame['xAxis']['z']
            y = float(match[2]) + frame['yAxis']['z']
            return f'{match[0][:2]} X{x:.4f} Y{y:.4f}'
        changed, moves = XY.subn(raised, data)
        assert moves > 0
        beam.write_text(changed)
        try:
            audit(copy)
        except AssertionError as error:
            assert 'G-code bottom' in str(error), error
            print('Negative control rejected:', error)
        else:
            raise AssertionError('Altered upper-flight cutter elevations were accepted')
