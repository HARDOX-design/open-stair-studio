"""Independent material test on De Vries' closed quarter turns (all distances in mm).

uv run --no-project --python 3.12 --with shapely --with ifcopenshell --with pymupdf python scripts/audit-devries-riser-corners.py EXPORTS --originals COMPASS_IFC_FOLDER
Pass --baseline BEFORE_FOLDER for the negative BIM test and --cam for the printed sheets, DXFs and posted NC.
"""

import argparse
import json
import re
from hashlib import sha256
from pathlib import Path
from runpy import run_path

import ifcopenshell
import ifcopenshell.geom
import numpy as np
from ifcopenshell.util.shape import get_faces, get_vertices
from shapely import affinity
from shapely.geometry import LineString, MultiLineString, Polygon, box
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
quarter = run_path(HERE / "measure-devries-kwarten.py")
CASES = {"upper": ("bovenkwart", "BK-01-TD-09", 9, 1.157),
         "lower": ("onderkwart", "OK-01-TD-07", 7, 120.386)}
TOL = 0.001


def surface(mesh, top):
    v, f = mesh
    z = (np.max if top else np.min)(v[:, 2])
    triangles = v[f]
    triangles = triangles[np.max(abs(triangles[:, :, 2] - z), axis=1) < TOL]
    polygons = [Polygon(t[:, :2]) for t in triangles]
    outline = unary_union([p for p in polygons if p.area > 1e-8])
    assert outline.area > 1000
    return outline, z


def read_meshes(path, stem):
    prefix = stem.split("-TD")[0]
    tags = {stem, stem + "-SB", prefix + "-SP-01",
            *(prefix + "-WG-" + side + str(i) for side in "LR" for i in [1, 2])}
    result = {}
    if path.suffix == ".ifcx":
        for node in json.loads(path.read_text(encoding="utf-8"))["data"]:
            a = node["attributes"]
            tag = a.get("openaec::ifc4::element", {}).get("Tag")
            if tag in tags:
                mesh = a["usd::usdgeom::mesh"]
                result[tag] = (np.array(mesh["points"]) * 1000,
                               np.array(mesh["faceVertexIndices"]).reshape(-1, 3))
    else:
        model = ifcopenshell.open(str(path))
        settings = ifcopenshell.geom.settings()
        settings.set("use-world-coords", True)
        for part in model.by_type("IfcElement"):
            if getattr(part, "Tag", None) in tags:
                shape = ifcopenshell.geom.create_shape(settings, part)
                result[part.Tag] = (get_vertices(shape.geometry) * 1000, get_faces(shape.geometry).copy())
    assert result.keys() == tags, path
    return result


def same_shape(a, b, label, tol=TOL):
    deviation = a.boundary.hausdorff_distance(b.boundary)
    assert deviation < tol, (label, deviation, tol)


def audit_bim(path, stem, ref, expected_gap, corrected):
    meshes = read_meshes(path, stem)
    board, top = surface(meshes[stem + "-SB"], True)
    carrier, soffit = surface(meshes[stem], False)
    assert abs(top - soffit) < TOL
    gap = board.difference(carrier.buffer(TOL))
    if corrected:
        assert gap.is_empty, (path, "uncovered mm²", gap.area)
    else:
        assert abs(board.difference(carrier).area - expected_gap) < 0.015, path
    source_board, source_carrier = ref
    # The housed board can extend into the outer cheek. At the spindle end
    # the complete source board must survive up to the carrier's true edge.
    required = source_board.intersection(source_carrier) if corrected else source_board
    assert required.difference(board.buffer(TOL)).is_empty, (path, "overtrim", required.difference(board).area)
    assert board.intersection(source_board.buffer(TOL)).area > source_board.area - expected_gap - 0.05
    cheek_footprints = unary_union([quarter["shadow"](*m).convex_hull for tag, m in meshes.items() if "-WG-" in tag])
    same_shape(carrier.difference(cheek_footprints), source_carrier.difference(cheek_footprints), path, .002)
    v, _ = meshes[stem + "-SB"]
    z = (top + v[:, 2].min()) / 2 + 0.123
    cheeks = [quarter["section"](*m, 2, z) for tag, m in meshes.items() if "-WG-" in tag]
    cheeks = [c for c in cheeks if c.area > 1]
    near = min(cheeks, key=board.distance)
    # The opposite housing is diagnosed from the cheek's net section and
    # its gross footprint. Both depth engagement and remaining clearance matter.
    engagement = board.intersection(near.convex_hull).area
    expected_engagement = 195.189 if "-09" in stem else 163.954
    assert abs(engagement - expected_engagement) < .02 and board.intersection(near).area < 0.01, (path, engagement)
    assert 0.1 < board.distance(near) < 0.41, (path, board.distance(near))
    spindle, = [quarter["shadow"](*m) for tag, m in meshes.items() if "-SP-" in tag]
    assert board.distance(spindle) < TOL and board.intersection(spindle).area < .01
    print(f"{path.parent.name} {path.suffix} uncovered {gap.area:.6f} mm²; "
          f"cheek clearance {board.distance(near):.5f} mm; cheek engagement {engagement:.3f} mm²")
    return board, carrier



def vector(frame, key):
    return np.array([frame[key][k] for k in "xyz"])


def place(shape, frame, axes, shift=(0, 0)):
    basis = np.array([vector(frame, key)[:2] for key in axes]).T
    origin = vector(frame, "origin")[:2] - basis @ shift
    return affinity.affine_transform(shape, [*basis.ravel(), *origin])


def program(path):
    # Read actual modal G54 control moves. Buffer the traversed centre paths
    # at each depth; the separate registration record only locates the fixture.
    lines = path.read_text().splitlines()
    diameter = float(re.search(r"end mill D([\d.]+) mm", "\n".join(lines))[1])
    safe = float(next(line[4:] for line in lines if line.startswith("G0 Z")))
    assert lines[-1] == "M2" and any("G21" in line and "G90" in line and "G54" in line for line in lines)
    assert not any(line.startswith(("G2 ", "G3 ", "o")) for line in lines)
    levels = {}
    spindle = False
    x = y = depth = None
    for line in lines:
        if line.startswith("M3 "):
            spindle = True
        if line == "M5":
            spindle = False
        if not line.startswith(("G0 ", "G1 ")):
            continue
        coords = dict((k, float(v)) for k, v in re.findall(r"([XYZ])(-?[\d.]+)", line))
        if line.startswith("G0 "):
            if "X" in coords:
                assert depth == safe
        elif "Z" not in coords:
            assert spindle and depth < 0 and x is not None
            dest = (coords.get("X", x), coords.get("Y", y))
            if dest != (x, y):
                levels.setdefault(depth, []).append(((x, y), dest))
        depth = coords.get("Z", depth)
        x, y = coords.get("X", x), coords.get("Y", y)
    assert not spindle and depth == safe and levels
    return diameter, levels


def board_slice(blank, jobs, height):
    cuts = []
    for frame, sweeps in jobs:
        y = (height - frame["origin"]["z"]) / frame["yAxis"]["z"]
        plane = LineString([(-10000, y), (10000, y)])
        for depth, sweep in sweeps.items():
            spans = sweep.intersection(plane)
            for span in getattr(spans, "geoms", [spans]):
                if span.length:
                    left, _, right, _ = span.bounds
                    # G0 clearance is above the rectangular blank in each
                    # registered setup. The end mill removes material from
                    # its floor all the way out of the blank across this span.
                    cuts.append(place(box(left, depth, right, 0), frame, ["xAxis", "zAxis"]))
    material = blank.difference(unary_union(cuts))
    # Coincident stock and fixture planes can leave numerical fragments
    # below a trillionth of a square millimetre. Keep all physical pieces.
    return unary_union([p for p in getattr(material, "geoms", [material]) if p.area > 1e-12])


def printed_cut(path, edge):
    import pymupdf

    with pymupdf.open(path) as document:
        page, = list(document)
        text = page.get_text()
        assert "Zaagsnede aan de spilzijde" in text
        scale = float(re.search(r"bovenaanzicht\s+1:([\d.,]+) op papier", text)[1].replace(",", "."))
        red_segments = [item for shape in page.get_drawings()
                        if shape["color"] and shape["color"][0] > 2 * shape["color"][1]
                        for item in shape["items"] if item[0] == "l"]
        _, start, end = red_segments[0]
        assert len(red_segments) == 1
        paper = np.array([end.x - start.x, start.y - end.y]) * (25.4 * scale / 72)
        design = np.array(edge.coords[1]) - edge.coords[0]
        error = min(np.linalg.norm(paper-design), np.linalg.norm(paper+design))
        assert error < .005, (path, "printed cut vector mm", error)
        return error


def audit_cam(workshop, stem, board, carrier):
    folder = workshop
    frames = json.loads((workshop / "fixture-frames.json").read_text(encoding="utf-8-sig"))
    assert frames["tread"] == stem and frames["riser"] == stem + "-SB"
    frame = frames["riserFrame"]
    draw = quarter["dxf"](workshop / (stem + "-SB.dxf"), True)["OSS-OMTREK"]
    drawing = place(draw, frame, ["yAxis", "xAxis"])
    same_shape(drawing, board, folder, .002)
    board_path = workshop / (stem + "-SB.dxf")
    text = board_path.read_text()
    cut_record, = [s for s in text.split("\n0\nLWPOLYLINE\n")[1:]
                   if "\n8\nOSS-SPILKOP-SNEDE\n" in s.split("\n0\n", 1)[0]]
    points = re.findall(r"\n10\n([-\d.eE+]+)\n20\n([-\d.eE+]+)", cut_record)[:2]
    cut_edge = LineString([(float(x), float(y)) for x, y in points])
    assert abs(cut_edge.length - (2.42896 if "-09" in stem else 20.16870)) < TOL
    assert draw.boundary.buffer(TOL).covers(cut_edge)
    assert carrier.boundary.buffer(.002).covers(place(cut_edge, frame, ["yAxis", "xAxis"]))
    print_error = printed_cut(workshop / (stem + "-SB.pdf"), cut_edge)
    blank = place(box(*draw.bounds), frame, ["yAxis", "xAxis"])
    job = json.loads((workshop / (stem + ".cam.json")).read_text(encoding="utf-8-sig"))
    tdraw = quarter["dxf"](workshop / (stem + ".dxf"))["OSS-TREAD"]
    same_shape(place(tdraw, frames["treadFrame"], ["xAxis", "yAxis"]), carrier, folder, .002)
    cutter, levels = program(workshop / (stem + ".ngc"))
    stock = job["stock"]
    assert abs(-min(levels) - stock["thickness"] - job["parameters"]["breakthrough"]) < TOL
    assert cutter == job["parameters"]["toolDiameter"]
    sweep = MultiLineString(levels[min(levels)]).buffer(cutter / 2, quad_segs=96)
    pieces = box(0, 0, stock["length"], stock["width"]).difference(sweep)
    witness = affinity.translate(tdraw, job["offset"]["x"], job["offset"]["y"]).representative_point()
    cut_tread, = [p for p in pieces.geoms if p.contains(witness)]
    machined = place(cut_tread, frames["treadFrame"], ["xAxis", "yAxis"],
                     [job["offset"]["x"], job["offset"]["y"]])
    top = frames["treadFrame"]["origin"]["z"] - stock["thickness"]
    bottom = frame["origin"]["z"]
    local_k = np.array([draw.bounds[1], (draw.bounds[0] + draw.bounds[2]) / 2, (top - bottom) / 2])
    board_basis = np.stack([vector(frame, key) for key in ["xAxis", "yAxis", "zAxis"]])
    world_k = vector(frame, "origin") + local_k @ board_basis
    setups = frames["setups"]
    paths = sorted(workshop.glob(stem + "-SB__*.ngc"))
    assert {p.stem.split("__")[-1] for p in paths} == set(setups) and len(paths) >= 3
    jobs = []
    for p in paths:
        fixture = setups[p.stem.split("__")[-1]]
        diameter, levels = program(p)
        assert diameter == fixture["diameter"]
        indexed = fixture["frame"]
        assert abs(abs(indexed["yAxis"]["z"]) - 1) < 1e-8
        header = p.read_text().splitlines()
        for key in ["xAxis", "yAxis", "zAxis", "datum K at G54"]:
            line = next(h for h in header if key in h)
            posted = np.array([float(v) for v in re.findall(r"[XYZ](-?\d+(?:\.\d+)?)", line)])
            actual = (np.array([np.dot(world_k-vector(indexed, "origin"), vector(indexed, axis))
                                for axis in ["xAxis", "yAxis", "zAxis"]]) if key.startswith("datum")
                      else board_basis @ vector(indexed, key))
            assert np.max(abs(actual-posted)) < .000012, (p, key, actual, posted)
        sweeps = {d: MultiLineString(segments).buffer(diameter / 2, quad_segs=96)
                  for d, segments in levels.items()}
        jobs.append((indexed, sweeps))
    # Removing just the corner program must recreate the original overhang.
    a, b = place(cut_edge, frame, ["yAxis", "xAxis"]).coords
    tangent = (np.array(b) - a) / cut_edge.length
    idx, = [i for i, (f, _) in enumerate(jobs) if abs(np.dot(vector(f, "zAxis")[:2], tangent)) < 1e-5]
    uncut = board_slice(blank, jobs[:idx] + jobs[idx+1:], top - TOL)
    observed = uncut.difference(carrier.buffer(TOL)).area
    # The new rectangular blank can already be shorter than the old blank.
    assert observed > (.5 if "-09" in stem else 1), (folder, "omitted corner cut", observed)
    worst = largest_gap = 0
    for h in [frame["origin"]["z"] + TOL, (frame["origin"]["z"] + top)/2, top - TOL]:
        result = board_slice(blank, jobs, h)
        delta = result.boundary.hausdorff_distance(board.boundary)
        gap = result.difference(machined.buffer(TOL))
        assert delta < TOL and gap.is_empty, (folder, h, "NC board error mm", delta, "uncovered mm²", gap.area)
        worst = max(worst, delta)
        largest_gap = max(largest_gap, result.difference(machined).area)
    print(f"{workshop} {len(paths)} riser setups + tread CNC; maximum sawn board error {worst:.6f} mm; "
          f"uncovered as posted {largest_gap:.6f} mm²; omitting the facet leaves {observed:.4f} mm²; "
          f"print vector error {print_error:.6f} mm")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exports", type=Path)
    parser.add_argument("--originals", type=Path, required=True)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--cam", action="store_true", help="Also test downloaded workshop DXFs and posted NC files.")
    args = parser.parse_args()
    for variant, (kind, stem, index, gap) in CASES.items():
        name, digest = quarter["SOURCES"][kind]
        original = args.originals / name
        assert sha256(original.read_bytes()).hexdigest() == digest
        parts = quarter["outlines"](original, kind, "left", True)
        board, top = surface(parts["riser"][index - 1], True)
        tread, soffit = surface(parts["tread"][index - 1], False)
        assert abs(top - soffit) < TOL and abs(board.difference(tread).area - gap) < .015
        for hand, scale in [("left", 1), ("right", -1)]:
            ref = [affinity.scale(p, 1, scale, origin=(0, 0)) for p in [board, tread]]
            before = None
            for base, corrected in [(args.baseline, False), (args.exports, True)]:
                if base is None:
                    continue
                folder = base / (variant + "-" + hand)
                sets = [audit_bim(folder / ("stair" + ext), stem, ref, gap, corrected)
                        for ext in [".ifc", ".ifcx"]]
                for a, b in zip(*sets):
                    same_shape(a, b, folder)
                if not corrected:
                    before = sets
                elif before is not None:
                    for (old_board, old_carrier), (new_board, new_carrier) in zip(before, sets):
                        same_shape(old_carrier, new_carrier, folder)
                        same_shape(old_board.intersection(old_carrier), new_board, folder)
                if corrected and args.cam:
                    audit_cam(folder / "workshop", stem, *sets[0])
                    audit_cam(folder / "workshop" / "bronvoorbeeld", stem, ref[0].intersection(ref[1]), ref[1])


if __name__ == "__main__":
    main()
