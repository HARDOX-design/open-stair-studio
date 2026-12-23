"""Compare serialized workshop parts to the open De Vries IFC2x3 in world mm.

uv run --no-project --python 3.13 --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx python scripts/audit-open-workshop.py REFERENCE EXPORT_FOLDER
The export folder contains left/ and right/. Fixed survey axes, no fitting to
individual parts. The two downloads of the manufacturer model are identical.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from runpy import run_path

import ezdxf
import ifcopenshell
import numpy as np
import trimesh
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

read_meshes = run_path(Path(__file__).with_name("measure-wel-tweekwart.py"))["meshes"]
newel_checks = run_path(Path(__file__).with_name("measure-newel-tweekwart.py"))
REFERENCE = "cc2f4875b230895e63cec6645a904329fb372628570ba7561b0036395f6f94be"
# Source STEP precision, Studio mesh serialization and CAM G-code rounding.
TOL = .02
PLANES = ((0, 1), (0, 2), (1, 2))


def survey(path, hand):
    result = {"TD": [], "SP": [], "WG": [], "landing_board": [], "landing_riser": []}
    meshes = list(read_meshes(path))
    cloud = np.vstack([v for v, _, _ in meshes])
    lo, hi = cloud.min(axis=0), cloud.max(axis=0)
    for vertices, faces, kind in meshes:
        v = vertices.copy()
        if hand is None:
            v[:, 0] = vertices[:, 1] - lo[1]
            v[:, 1] = hi[0] - vertices[:, 0]
            v[:, 2] -= lo[2]
        elif hand == "right":
            v[:, 1] *= -1
        dx, dy, dz = np.ptp(v, axis=0)
        if abs(dz - 38) < .005:
            role = "landing_board" if v[:, 2].max() > 2899 else "TD"
        elif abs(dz-181.25) < .005 and min(dx, dy) < 14:
            role = "landing_riser"
        elif max(dx, dy) < 200 and dz > 2000:
            role = "SP"
        elif (hand is None and dz > 200 or kind == "IfcMember"):
            role = "WG"
        else:
            raise AssertionError((path, "unexpected solid", kind, dx, dy, dz))
        result[role].append((v, faces))
    for role, items in result.items():
        axis = 1 if role == "SP" else 2
        items.sort(key=lambda item: item[0][:, axis].max())
    counts = {role: len(items) for role, items in result.items()}
    assert counts == {"TD": 15, "SP": 2, "WG": 4, "landing_board": 1, "landing_riser": 1}, (path, counts)
    return result


def silhouette(part, axes):
    v, f = part
    triangles = [Polygon(t) for t in np.round(v[:, axes], 6)[f]]
    # Projection rounding on a sloped board can leave micron-wide seams
    # between coplanar triangles. Close those seams before measuring the rim.
    projected = unary_union([t for t in triangles if t.area > 1e-8])
    return projected.buffer(.000002, join_style="mitre").buffer(-.000002, join_style="mitre").simplify(.00001)


def delta(a, b):
    return float(a.boundary.hausdorff_distance(b.boundary))


def surface_error(actual, target):
    meshes = [trimesh.Trimesh(vertices=v, faces=f, process=False) for v, f in (actual, target)]
    volumes = []
    for index, mesh in enumerate(meshes):
        if index == 1:
            # IFC2x3 part #1657 contains inconsistently oriented triangles.
            # Unify the source winding for volume integration only.
            mesh = mesh.copy()
            mesh.merge_vertices()
            mesh.fix_normals()
        triangles = (mesh.vertices - mesh.vertices.mean(axis=0))[mesh.faces]
        a, b, c = triangles.transpose(1, 0, 2)
        volumes.append(abs(np.einsum("ij,ij->", a, np.cross(b, c))) / 6)
    np.testing.assert_allclose(*volumes, rtol=.00001, atol=1.)
    distances = []
    for source, other in (meshes, meshes[::-1]):
        samples = np.vstack([source.vertices, source.triangles_center,
                             source.vertices[source.edges_unique].mean(axis=1)])
        _, gap, _ = trimesh.proximity.closest_point(other, samples)
        distances.append(gap.max())
    return max(distances)


def read_contour(path, layer):
    model = ezdxf.readfile(path).modelspace()
    lines = [e for e in model if e.dxf.layer == layer and e.dxftype() in ("LWPOLYLINE", "POLYLINE")]
    assert len(lines) == 1, (path, layer, len(lines))
    line = lines[0]
    coords = line.get_points("xy") if line.dxftype() == "LWPOLYLINE" else [(v.dxf.location.x, v.dxf.location.y) for v in line.vertices]
    return Polygon(coords)


def check_contacts(parts, reference):
    # Count the shared length only for near-collinear edges. An isolated
    # corner touching a post must never count as a joined tread.
    def contact(tread, post):
        block = silhouette(post, PLANES[0])
        boundary = silhouette(tread, PLANES[0]).exterior.coords
        length = 0.
        for a, b in zip(boundary, list(boundary)[1:]):
            edge = LineString((a, b))
            for c, d in zip(block.exterior.coords, list(block.exterior.coords)[1:]):
                p, q = np.array(c), np.array(d)
                direction = (q-p) / np.linalg.norm(q-p)
                normal = np.array([-direction[1], direction[0]])
                local = np.array(edge.coords)-p
                if max(abs(local @ normal)) <= TOL:
                    u, v = sorted(local @ direction)
                    length += max(0., min(v, np.linalg.norm(q-p))-max(0., u))
        return length
    for index, (tread, original) in enumerate(zip(parts["TD"], reference["TD"], strict=True), 1):
        for post, target in zip(parts["SP"], reference["SP"], strict=True):
            actual, expected = contact(tread, post), contact(original, target)
            assert abs(actual-expected) < TOL, (index, actual, expected)


def check_links(path):
    if path.suffix == ".ifcx":
        nodes = {node["path"]: node["attributes"]["openaec::ifc4::element"]
                 for node in json.loads(path.read_text(encoding="utf-8"))["data"]
                 if "openaec::ifc4::element" in node["attributes"]}
        links = [(obj.get("Name", ""), nodes[link["target"]].get("Name", ""))
                 for obj in nodes.values() for link in obj.get("connections", [])]
    else:
        model = ifcopenshell.open(path)
        links = [(r.RelatingElement.Name or "", r.RelatedElement.Name or "")
                 for r in model.by_type("IfcRelConnectsElements")]
    for name, expected in [("Onderspil", range(1, 7)), ("Bovenspil", range(10, 16))]:
        actual = sorted(int(other.rsplit("-", 1)[-1]) for a, b in links
                        for post, other in ((a, b), (b, a)) if post == name and "-TD-" in other)
        assert actual == list(expected), (path, name, actual)
    outer, inner = ("R", "L") if path.parent.name == "left" else ("L", "R")
    def label(name):
        return name.split("-WG-")[-1] if "-WG-" in name else name
    pairs = {frozenset([label(a), label(b)]) for a, b in links}
    for pair in [(outer+"1", outer+"2"), (outer+"2", outer+"3"),
                 (inner+"1", "Onderspil"), (inner+"1", "Bovenspil"),
                 ("Houten stootbord", "Welstuk aan verdiepingsvloer")]:
        assert frozenset(pair) in pairs, (path, pair)


def check_tread_dxf(base, poly, hand):
    job = json.loads(base.with_suffix(".cam.json").read_text(encoding="utf-8"))
    board = read_contour(base.with_suffix(".dxf"), "OSS-TREAD")
    frame = job["boardFrame"]
    axes = np.array([[frame[a][k] for k in "xy"] for a in ("xAxis", "yAxis")])
    origin = np.array([frame["origin"][k] for k in "xy"])
    world = (np.array(board.exterior.coords) @ axes + origin) * [1, -1 if hand == "right" else 1]
    assert delta(Polygon(world), poly) < TOL, (base, delta(Polygon(world), poly))
    nc = base.with_suffix(".ngc").read_text(encoding="utf-8")
    blocks = re.split(r"^G1 Z-[\d.]+.*$", nc, flags=re.M)[1:]
    if "o1000 sub" not in nc:
        cuts = [re.findall(r"^G1 X.*$", b, re.M) for b in blocks]
        assert all(p == cuts[0] for p in cuts) and cuts[0], base
    return Polygon(world)


def read_depth_passes(program):
    x = y = z = None
    passes = []
    for line in program.splitlines():
        if not re.match(r"^G[01] ", line):
            continue
        axes = {axis: float(value) for axis, value in re.findall(r"([XYZ])(-?[\d.]+)", line)}
        if "X" in axes or "Y" in axes:
            x, y = axes.get("X", x), axes.get("Y", y)
            if z is not None and z < 0:
                assert line.startswith("G1 "), line
                passes[-1][1].append((x, y))
        if "Z" in axes:
            z = axes["Z"]
            if z < 0:
                assert x is not None and y is not None
                passes.append((z, [(x, y)]))
    return passes


def check_first_tread_flanks(folder, source):
    job = json.loads((folder / "TD01.cam.json").read_text(encoding="utf-8"))
    diameter = job["parameters"]["toolDiameter"]
    assert diameter == 4
    frame = job["boardFrame"]
    axes = np.array([[frame[a][k] for k in "xy"] for a in ("xAxis", "yAxis")])
    offset = [job["offset"][k] for k in "xy"]
    origin = [frame["origin"][k] for k in "xy"]
    trace = read_depth_passes((folder / "TD01.ngc").read_text(encoding="utf-8"))[0][1]
    path = LineString(((np.array(trace)-offset) @ axes + origin) * [1, -1 if folder.name == "right" else 1])
    swept = path.buffer(diameter/2, quad_segs=256)
    tread = silhouette(source["TD"][0], (0, 1))
    post = silhouette(source["SP"][0], (0, 1))
    flank_lengths = []
    for start, end in zip(tread.exterior.coords, list(tread.exterior.coords)[1:]):
        face = LineString((start, end))
        if not post.boundary.buffer(.00001).covers(face):
            continue
        # A mathematical tangency counts as an intersection of closed sets.
        # Probe on the timber side by one NC coordinate increment, and check
        # separately that the straight cutter pass is tangent to the post.
        side = "left" if tread.exterior.is_ccw else "right"
        probe = face.parallel_offset(.0001, side=side)
        remaining = probe.difference(swept)
        # Ignore the tolerance-sized tangency at the isolated concave vertex.
        flats = [line for line in getattr(remaining, "geoms", [remaining]) if line.length > .0002]
        assert len(flats) == 1
        flat = flats[0]
        for fraction in (.1, .5, .9):
            assert abs(path.distance(flat.interpolate(fraction, normalized=True))-diameter/2) < .0003
        assert abs(face.length-flat.length-diameter/np.sqrt(2)) < .002
        flank_lengths.append((round(face.length, 3), round(flat.length, 3)))
    assert len(flank_lengths) == 2
    print(folder.name, "TD01 post flanks (nominal, milled) mm", flank_lengths)


def section(part, z):
    v, f = part
    mesh = trimesh.Trimesh(v, f, process=False)
    lines = trimesh.intersections.mesh_plane(mesh, [0, 0, 1], [0, 0, z])
    edges = [LineString(line) for line in np.round(lines[:, :, :2], 5)]
    return unary_union(list(polygonize(edges)))


def check_wang(base, parts, hand):
    job = json.loads(base.with_suffix(".cam.json").read_text(encoding="utf-8"))
    part = job["part"]
    frame = part["frame"]
    origin = [frame["origin"][k] for k in "xyz"]
    axes = np.array([[frame[a][k] for k in "xyz"] for a in ("xAxis", "yAxis", "zAxis")])
    assert abs(np.linalg.det(axes)-1) < .00001
    mirror = [1, -1 if hand == "right" else 1, 1]
    candidates = [((v*mirror-origin) @ axes.T, f) for v, f in parts]
    board = read_contour(base.with_suffix(".dxf"), "OSS-WANG-EINDCONTOUR")
    fit = [(delta(board, silhouette(p, (0, 1))), i) for i, p in enumerate(candidates)
           if abs(p[0][:, 2].max()) < TOL and abs(p[0][:, 2].min()+38) < TOL]
    error, index = min(fit)
    assert error < TOL, (base, error)
    target = candidates[index]
    blocks = base.with_suffix(".ngc").read_text(encoding="utf-8")
    assert blocks.rstrip().endswith("M2") and "G21 G17 G90" in blocks
    prep, finish = blocks.split("(Outside profile)")
    radius = float(re.search(r"Centre-cut tool D([\d.]+)", blocks)[1])/2
    profiles = read_depth_passes(finish)
    depths = [depth for depth, _ in profiles]
    assert min(depths) < -38 and np.all(np.diff(depths) < 0)
    assert all(line == profiles[0][1] and line[0] == line[-1] for _, line in profiles)
    milled = Polygon(profiles[0][1]).buffer(-radius, quad_segs=64)
    pockets = read_depth_passes(prep)
    boundaries = np.unique(np.round(target[0][:, 2], 3))
    nc_depths = [depth for depth, _ in pockets]
    dxf = ezdxf.readfile(base.with_suffix(".dxf"))
    layers = [layer.dxf.name for layer in dxf.layers if layer.dxf.name.startswith("OSS-SPONNING-")]
    assert len(layers) == len(boundaries)-2, (base, boundaries, layers)
    for layer in layers:
        depth = float(layer.split("-")[-1].removesuffix("mm"))
        assert any(abs(z+depth) < .002 for z in boundaries[1:-1])
        rebate = read_contour(base.with_suffix(".dxf"), layer)
        expected_panel = section(target, -depth/2)
        assert delta(board.difference(rebate), expected_panel) < TOL, base
    for depth in boundaries[1:-1]:
        assert nc_depths and min(abs(depth-p) for p in nc_depths) < .002, (base, depth, nc_depths)
    boundaries = sorted(set(boundaries).union(nc_depths))
    worst = 0.
    for low, high in zip(boundaries[:-1], boundaries[1:]):
        middle = (low + high)/2
        sweep = unary_union([LineString(line).buffer(radius, quad_segs=64)
                             for depth, line in pockets if depth < middle])
        expected = section(target, middle)
        assert not expected.is_empty
        actual = milled.difference(sweep)
        # Two-sided material inclusion catches missed pockets and gouges. It is
        # insensitive to polygon start indices and collinear vertices.
        tolerance = .05
        assert expected.buffer(tolerance).covers(actual) and actual.buffer(tolerance).covers(expected), (
            base, middle, expected.area, actual.area, delta(expected, actual))
        worst = max(worst, delta(expected, actual))
    print(base.parent.name, base.name, "milled section error (mm)", round(worst, 5))
    return index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    assert sha256(args.reference.read_bytes()).hexdigest() == REFERENCE
    ref = survey(args.reference, None)
    errors = []
    for hand in ("left", "right"):
        folder = args.folder / hand
        for suffix in ("ifc", "ifcx"):
            path = folder / ("stair." + suffix)
            check_links(path)
            parts = survey(path, hand)
            check_contacts(parts, ref)
            for role, source in ref.items():
                distances = []
                for i, (actual, target) in enumerate(zip(parts[role], source, strict=True), 1):
                    projection = max(delta(silhouette(actual, ax), silhouette(target, ax)) for ax in PLANES)
                    distances.append(max(projection, surface_error(actual, target)))
                    if distances[-1] > TOL:
                        errors.append((hand, suffix, role, i, distances[-1]))
                print(hand, suffix, role, "outline and sampled surface error (mm)", np.round(distances, 4))
        for index, target in enumerate(ref["TD"], 1):
            base = folder / f"TD{index:02d}"
            reference = silhouette(target, PLANES[0])
            nominal = check_tread_dxf(base, reference, hand)
            newel_checks["verify_tread_program"](base, nominal, "rechts" if hand == "right" else "links")
        beams = sorted(folder.glob("WG*.ngc"))
        checked = [check_wang(p.with_suffix(""), ref["WG"], hand) for p in beams]
        assert sorted(checked) == list(range(4)), (folder, checked)
        check_first_tread_flanks(folder, ref)
    assert not errors, errors


if __name__ == "__main__":
    main()
