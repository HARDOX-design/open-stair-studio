"""Audit posted rear-butt workshop files and actual IFC4/IFCX triangle sections.

uv run --no-project --python 3.13 --with ifcopenshell==0.9.0.post1 scripts/audit-rear-butt-housings.py ROOT
"""
import argparse
import re
import shutil
from tempfile import TemporaryDirectory
import runpy
from collections import Counter
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import numpy as np
from ifcopenshell.util.shape import get_faces, get_vertices

reader = runpy.run_path(str(Path(__file__).with_name('audit-landing-elevation.py')))
read, close, dxf, program = (reader[k] for k in ('read', 'close', 'dxf_polygons', 'program_pockets'))


def intersections(triangles, point, direction):
    """Signed distances of line/triangle intersections, including both sides."""
    a, b, c = triangles.transpose(1, 0, 2)
    u, v = b-a, c-a
    h = np.cross(direction, v)
    det = (h*u).sum(axis=1)
    ok = np.abs(det) > 1e-8
    inv = np.divide(1., det, out=np.zeros_like(det), where=ok)
    offset = point-a
    x = inv*(offset*h).sum(axis=1)
    q = np.cross(offset, u)
    y = inv*(q*direction).sum(axis=1)
    hits = inv*(q*v).sum(axis=1)
    ok &= (x >= -1e-8) & (y >= -1e-8) & (x+y <= 1+1e-8)
    return np.unique(hits[ok].round(5))


def meshes(directory):
    model = ifcopenshell.open(str(directory/'stair.ifc'))
    usd = {a['openaec::ifc4::element']['globalId']: a for node in read(directory/'stair.ifcx')['data']
           if 'openaec::ifc4::element' in (a := node['attributes'])}
    settings = ifcopenshell.geom.settings()
    settings.set('use-world-coords', True)
    sets = {'IFC4': {}, 'IFCX': {}}
    for obj in model.by_type('IfcElement'):
        if not obj.Tag or not obj.Representation:
            continue
        shape = ifcopenshell.geom.create_shape(settings, obj)
        sets['IFC4'][obj.Tag] = 1000*get_vertices(shape.geometry)[get_faces(shape.geometry)]
        mesh = usd[obj.GlobalId]['usd::usdgeom::mesh']
        indices = np.array(mesh['faceVertexIndices']).reshape(-1, 3)
        sets['IFCX'][obj.Tag] = 1000*np.array(mesh['points']).reshape(-1, 3)[indices]
    landing, = [obj.Tag for obj in model.by_type('IfcSlab') if obj.PredefinedType == 'LANDING']
    return sets, landing


def vertical_span(tri, point):
    distances = intersections(tri, point, [0, 0, 1])
    assert len(distances) == 2, (point, distances)
    return point[2] + distances


def check_contacts(solids, stair, landing):
    mark = stair['mark']
    treads = sorted(tag for tag in solids if tag.startswith(mark+'-TD-') and tag[-2:].isdigit())
    n = stair['risers']
    split = stair.get('landingRiser') or round(1350*n/stair['floorHeight'])
    caps = treads[:split-1] + [landing] + treads[split-1:] + [None]
    previous = None
    for i, cap in enumerate(caps):
        flight = 1 if i < split else 2
        tag = (cap if cap in treads else f'{mark}-V{flight}-UIT')+'-SB'
        board = solids[tag]
        level = (i+1)*1350/split if i < split else 1350+(i+1-split)*(stair['floorHeight']-1350)/(n-split)
        top = level - (stair['landingThickness'] if cap == landing else stair['treadThickness'] if cap else 0)
        low = 0 if previous is None else solids[previous][:,:,2].min()
        # Axis-aligned quarter-turn fixture. Use the actual plank profile
        # at several stations well away from housed ends and rounded noses.
        pts = board.reshape(-1, 3)
        limits = np.array([pts.min(axis=0), pts.max(axis=0)])
        across = int(np.argmax(np.ptp(pts[:,:2], axis=0)))
        along = 1-across
        centre = limits.mean(axis=0)
        for fraction in (.12, .37, .68, .87):
            point = centre.copy()
            point[across] = limits[0,across] + fraction*np.ptp(limits[:,across])
            bottom, roof = vertical_span(board, point)
            close(tag+' bottom', bottom, low)
            close(tag+' soffit', roof, top)
            if cap:
                underside, surface = vertical_span(solids[cap], point)
                close(tag+' contact with upper underside', underside, roof)
                close(tag+' upper full thickness', surface, level)
            if previous:
                point[2] = low + (solids[previous][:,:,2].max()-low)*.47
                axis = np.eye(3)[along]
                plank = intersections(board, point, axis)
                host = intersections(solids[previous], point, axis)
                assert len(plank) == len(host) == 2, (tag, plank, host)
                close(tag+' rear edge contact', max(host[0]-plank[-1], plank[0]-host[-1]), 0)
        previous = cap


def frame_points(frame):
    return [np.array([frame[k][a] for a in 'xyz']) for k in ('origin','xAxis','yAxis','zAxis')]


def audit(directory):
    project = read(directory/'project.json')
    stair, joint = project['stair'], project['joinery']
    assert stair['type']=='quarter_turn' and stair['turnDirection']==directory.name
    assert stair['landingElevationMm']==1350 and stair['riserJoint']=='rear-butt'
    sets, landing = meshes(directory)
    for solids in sets.values():
        check_contacts(solids, stair, landing)
    out = directory/'workshop'
    physical_boards = {tag:mesh for tag,mesh in sets['IFC4'].items() if tag.endswith('-SB')}
    assert len(physical_boards)==stair['risers']
    for tag, mesh in physical_boards.items():
        plan = dxf(out/(tag+'.dxf'))
        top = next(p for layer,p in plan if layer=='OSS-OMTREK')
        front = next(p for layer,p in plan if layer=='OSS-PROFIEL')
        ext = np.ptp(mesh.reshape(-1,3),axis=0)
        close(tag+' DXF plank length', np.ptp(top[:,0]), max(ext[:2]))
        close(tag+' DXF plank thickness', np.ptp(top[:,1]), min(ext[:2]))
        close(tag+' DXF plank height', np.ptp(front[:,1]), ext[2])
    seen = Counter()
    frames = read(out/'fixture-frames.json')
    assert len(frames)==4
    for beam, frame in frames.items():
        normal_origin, x, y, normal = frame_points(frame)
        file = out/(beam+'.ngc')
        pockets = program(file)
        tags = [s for s in pockets if s.endswith('-SB')]
        polygons = [p for layer,p in dxf(out/(beam+'.dxf')) if layer.startswith('OSS-STOOTBORD-D')]
        assert len(tags)==len(polygons)>0, (beam,tags)
        radius = float(re.search(r'end mill D([\d.]+) mm', file.read_text())[1])/2
        for tag, poly in zip(tags, polygons):
            seen[tag] += 1
            paths, depths = pockets[tag]
            depth = joint['depth']
            travel = depth-min(depth/4,joint['clearance']/2)
            close(beam+' NC depth '+tag, max(depths), depth)
            run = np.array([y[2], -x[2]])
            vertical = np.array([x[2], y[2]])
            plank = physical_boards[tag].reshape(-1,3) - normal_origin
            for axis in (run, vertical):
                axis_world = axis[0]*x + axis[1]*y
                for sign in (-1,1):
                    edge = max(plank@(sign*axis_world))
                    stock_edge = max((sets['IFC4'][beam].reshape(-1,3)-normal_origin)@(sign*axis_world))
                    nominal = edge + joint['clearance']/2
                    close(tag+' DXF edge allowance', max(poly@(sign*axis)), min(stock_edge,nominal))
            tool = np.array(paths[-1])
            for axis, perpendicular in ((run,vertical), (vertical,run)):
                station = (max(poly@perpendicular)+min(poly@perpendicular))/2
                t, s = tool@perpendicular, tool@axis
                crossed = (t[:-1] < station) != (t[1:] < station)
                hits = s[:-1][crossed] + (station-t[:-1][crossed])*np.diff(s)[crossed]/np.diff(t)[crossed]
                for sign in (-1,1):
                    swept = max(hits*sign)+radius
                    limit = max(poly@(sign*axis))
                    world_direction = sign*(axis[0]*x + axis[1]*y)
                    stock_limit = max((sets['IFC4'][beam].reshape(-1,3)-normal_origin)@world_direction)
                    if limit >= stock_limit-.002:
                        # Programmed cutter runout is allowed past the sawn end.
                        assert swept >= limit-.015, (beam, tag, swept, limit)
                    else:
                        close(tag+' posted tool envelope', swept, limit, .015)
            # Sample pockets away from corner rounds, then a point just
            # outside a long side to catch an oversized exported housing.
            # The rectangular end's four actual corners must fit the
            # *swept* cutter, including any neighbouring tread operation.
            # Test 0.02 mm inside the plank silhouette at full insertion.
            all_finish = [np.array(path[-1]) for path, levels in pockets.values()
                          if max(levels) >= travel]
            starts = np.concatenate([path[:-1] for path in all_finish])
            segments = np.concatenate([np.diff(path,axis=0) for path in all_finish])
            squared = np.maximum(1e-14,(segments*segments).sum(axis=1))
            stock_run = plank@(run[0]*x + run[1]*y)
            stock_z = plank@(vertical[0]*x + vertical[1]*y)
            for u in (min(stock_run)+.02, max(stock_run)-.02):
                for v in (min(stock_z)+.02,max(stock_z)-.02):
                    p = u*run + v*vertical
                    off = p-starts
                    t = np.clip((off*segments).sum(axis=1)/squared, 0, 1)
                    distance = np.linalg.norm(off-segments*t[:,None],axis=1).min()
                    assert distance <= radius+.01, (beam, tag, 'uncut board corner', distance-radius)
            centre = (max(poly@run)+min(poly@run))/2*run
            for fraction in (.23, .53, .78):
                pos = centre + (min(poly@vertical)+fraction*np.ptp(poly@vertical))*vertical
                point = normal_origin + pos[0]*x + pos[1]*y
                for source, solids in sets.items():
                    wall = intersections(solids[beam], point, normal)
                    end = intersections(solids[tag], point, normal)
                    assert len(wall)==len(end)==2, (source, beam, tag, wall, end)
                    close(source+' housing bottom '+tag, wall[-1], -depth)
                    close(source+' inserted end '+tag, end[0], -travel)
            pos = centre + np.mean([min(poly@vertical),max(poly@vertical)])*vertical
            for sign in (-1,1):
                off = pos + sign*(np.ptp(poly@run)/2+.35)*run
                point = normal_origin + off[0]*x + off[1]*y
                for source, solids in sets.items():
                    wall = intersections(solids[beam], point, normal)
                    if not len(wall):
                        points = solids[beam].reshape(-1,3)
                        assert np.any(point < points.min(axis=0)-.01) or np.any(point > points.max(axis=0)+.01), (source,tag,point)
                        continue
                    assert len(wall)==2, (source, tag, wall)
                    close(source+' wood beside slot '+tag, wall[-1], 0)
    mark = stair['mark']
    expected = {f'{mark}-TD-{i:02}-SB' for i in range(1,17)} | {f'{mark}-V1-UIT-SB'}
    assert set(physical_boards) == expected | {f'{mark}-V2-UIT-SB'}
    assert set(seen) == expected, (expected-set(seen), set(seen)-expected)
    assert sum(seen.values()) == 34 and all(seen[tag]==2 for tag in expected), seen
    print(f'{directory.name}: {sum(seen.values())} housing sections and toolpaths, {stair["risers"]} board contacts in IFC4 and IFCX')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    args = parser.parse_args()
    for hand in ('left','right'):
        audit(args.root/hand)
    # Shift the posted G-code on one upper-flight beam by 0.6 mm along
    # machine X. The physical solids and DXF are otherwise identical.
    with TemporaryDirectory() as temp:
        copy = Path(temp)/'right'
        shutil.copytree(args.root/'right', copy)
        post, = (copy/'workshop').glob('*WG2-L.ngc')
        def shift_x(match):
            return f'{match[0][:2]} X{float(match[1])+.6:.4f} Y{match[2]}'
        moved, count = reader['XY'].subn(shift_x, post.read_text())
        assert count > 0
        post.write_text(moved)
        try:
            audit(copy)
        except AssertionError as error:
            assert 'posted tool envelope' in str(error), error
            print('Negative control rejected:', error)
        else:
            raise AssertionError('Displaced upper-flight NC was accepted')
