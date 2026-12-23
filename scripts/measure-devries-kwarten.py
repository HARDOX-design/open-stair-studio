"""Compare four written quarter-turn exports against the two original De Vries IFCs.

uv run --no-project --python 3.12 --with ifcopenshell --with shapely --with pytest python scripts/measure-devries-kwarten.py originals exports
Add --express for the IFC4 EXPRESS rules and --ifcx-cli FILE for buildingSMART composition.
"""

import argparse
import itertools
import json
import re
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
from runpy import run_path
from shutil import copy2
from tempfile import TemporaryDirectory

import ifcopenshell.geom
import ifcopenshell.validate
import numpy as np
from shapely import affinity
from shapely.geometry import MultiLineString, Polygon, box
from shapely.ops import polygonize, unary_union

HERE = Path(__file__).resolve().parent
meshes = run_path(HERE / "measure-wel-tweekwart.py")["meshes"]
verify_ifcx = run_path(HERE / "verify-ifcx-independent.py")["verify"]
SOURCES = {
    "bovenkwart": (
        "Bovenkwart-Dicht-2100x2100x1000x1000_L.ifc",
        "6522649f1d233b44d077c19fd6188aef7246d82526415adf97e6d2461b7470eb",
    ),
    "onderkwart": (
        "Onderkwart-Dicht-2200x2000x1000x1000_L.ifc",
        "78b53bc49982023c3a75e4604a9f811e77907ec12d09692b38fdbafe686b2a6b",
    ),
}
SPIL_CUT_BOARD = {"bovenkwart": 9, "onderkwart": 7}


def outlines(path, kind, hand, original=False):
    parts = defaultdict(list)
    rows = list(meshes(path))
    limits = np.vstack([v for v, _, _ in rows])
    lo, hi = limits.min(0), limits.max(0)
    for v, f, entity in rows:
        if original:
            x, y, z = v.T
            v = (
                np.column_stack((hi[0] - x, hi[1] - y, z - lo[2]))
                if kind == "bovenkwart"
                else np.column_stack((y - lo[1], hi[0] - x, z - lo[2]))
            )
        elif hand == "right":
            v = v * [1, -1, 1]
        dz = np.ptp(v[:, 2])
        if abs(dz - 38) < 0.01:
            category = "tread"
        elif 100 < dz < 200:
            category = "riser"
        elif max(np.ptp(v[:, :2], axis=0)) < 200 and dz > 2900:
            category = "post"
        elif dz > 500 and min(np.ptp(v[:, :2], axis=0)) < 40:
            category = "wang"
        else:
            continue
        parts[category].append((v, f))
    for key in parts:
        if key == "wang":

            def beam_order(p):
                axis = int(np.argmin(np.ptp(p[0][:, :2], axis=0)))
                return axis, round(p[0][:, axis].min(), 1)

            parts[key].sort(key=beam_order)
        else:
            parts[key].sort(key=lambda p: p[0][:, 2].max())
    return parts


def shadow(v, f, axes=(0, 1)):
    triangles = [Polygon(p) for p in v[:, axes][f]]
    return unary_union([p for p in triangles if p.area > 1e-7]).simplify(0.00001)


def section(v, f, axis, value):
    """Slice a triangulated closed beam midway between successive material planes."""
    projected = [i for i in range(3) if i != axis]
    lines = []
    for tri in v[f]:
        points = []
        for a, b in zip(tri, np.roll(tri, -1, axis=0)):
            if (a[axis] < value) != (b[axis] < value):
                location = a + (b - a) * ((value - a[axis]) / (b[axis] - a[axis]))
                points.append(tuple(location[projected].round(5)))
        if len(points) == 2 and points[0] != points[1]:
            lines.append(points)
    return unary_union(list(polygonize(lines)))


def distance(p, q):
    return p.boundary.hausdorff_distance(q.boundary)


def xy(points):
    return Polygon([(p["x"], p["y"]) for p in points])


def dxf(path, outline_only=False):
    rows = path.read_text().splitlines()
    entities = {}
    props = None
    for code, value in zip(rows[::2], rows[1::2]):
        if code == "0":
            if props is not None and (
                not outline_only
                or props["8"][0] == "OSS-OMTREK"
                and "OSS-OMTREK" not in entities
            ):
                assert int(props["70"][0]) & 1
                entities[props["8"][0]] = Polygon(
                    zip(map(float, props["10"]), map(float, props["20"]))
                )
            props = defaultdict(list) if value == "LWPOLYLINE" else None
        elif props is not None:
            props[code].append(value)
    return entities


def cuts(path, cam, varying=False):
    # Read the controller stream and buffer individual cuts at the deepest pass.
    stages = defaultdict(lambda: defaultdict(list))
    marker, active = "profile", None
    x = y = z = None
    spindle = False
    lines = path.read_text().splitlines()
    assert "M2" in lines and any(
        "G21 " in s and "G90 " in s and "G54" in s for s in lines
    )
    for line in lines:
        if line.startswith("(Rebate "):
            marker = line.split()[1]
        if line == "(Outside profile)":
            marker = "profile"
        if line.startswith("M3 "):
            spindle = True
        if line == "M5":
            spindle = False
        if not line.startswith(("G0 ", "G1 ")):
            continue
        words = {k: float(v) for k, v in re.findall(r"([XYZ])(-?[\d.]+)", line)}
        if line.startswith("G0 "):
            assert "X" not in words or z == cam["safeZ"]
            active = None
        elif "Z" in words:
            assert spindle
            active = []
            stages[marker][words["Z"]].append(active)
        else:
            assert spindle and active is not None
            dest = (words.get("X", x), words.get("Y", y))
            if dest != (x, y):
                active.append(((x, y), dest))
        x, y, z = words.get("X", x), words.get("Y", y), words.get("Z", z)
    assert not spindle and z == cam["safeZ"]
    result = {}
    for op, levels in stages.items():
        previous = 0
        for depth, moves in levels.items():
            assert 0 < previous - depth <= cam["stepDown"] + 0.0002
            assert varying or moves == levels[min(levels)]
            previous = depth
        if varying:
            return {
                z: MultiLineString(
                    [segment for chain in moves for segment in chain]
                ).buffer(cam["toolDiameter"] / 2, quad_segs=96)
                for z, moves in levels.items()
            }
        lines = [s for chain in levels[min(levels)] for s in chain]
        result[op] = (
            -min(levels),
            MultiLineString(lines).buffer(cam["toolDiameter"] / 2, quad_segs=96),
        )
    return result


def cam_check(folder, ref, hand, finished_risers):
    worst = defaultdict(float)
    tread_solids, beam_layers = [], []
    part_files = sorted(folder.glob("*.cam.json"))
    for path in part_files:
        stem = path.name.split(".")[0]
        if not stem.startswith(("WG", "TD")):
            continue
        job = json.loads(path.read_text())
        drawing = dxf(folder / (stem + ".dxf"))
        tread = stem.startswith("TD")
        cam = job["parameters" if tread else "cam"]
        stock = job["stock"]
        if tread:
            outline = xy(job["contour"])
            offset = job["offset"]
            draw = affinity.translate(drawing["OSS-TREAD"], offset["x"], offset["y"])
            blank = box(0, 0, stock["length"], stock["width"])
            frame = job["boardFrame"]
            origin = np.array([frame["origin"][k] for k in "xy"])
            basis = np.array(
                [[frame[axis][k] for axis in ("xAxis", "yAxis")] for k in "xy"]
            )
            shift = origin - basis @ [offset["x"], offset["y"]]
            world = affinity.affine_transform(outline, [*basis.ravel(), *shift])
            if hand == "right":
                world = affinity.scale(world, 1, -1, origin=(0, 0))
            worst["CAM tread vs source"] = max(
                worst["CAM tread vs source"],
                distance(world, shadow(*ref["tread"][int(stem[2:]) - 1])),
            )
        else:
            outline = xy(job["part"]["contour"])
            draw = drawing["OSS-WANG-EINDCONTOUR"]
            blank = box(stock["minX"], stock["minY"], stock["maxX"], stock["maxY"])
        assert distance(outline, draw) < 0.001, stem
        ops = cuts(folder / (stem + ".ngc"), cam)
        depth, cut = ops.pop("profile")
        assert (
            abs(
                depth
                - (stock["thickness"] if tread else job["part"]["thickness"])
                - cam["breakthrough"]
            )
            < 0.001
        )
        pieces = blank.difference(cut)
        finished = next(
            p for p in pieces.geoms if p.contains(outline.representative_point())
        )
        worst[stem[:2] + " CNC stock outline"] = max(
            worst[stem[:2] + " CNC stock outline"], distance(outline, finished)
        )
        if tread:
            machined = affinity.affine_transform(finished, [*basis.ravel(), *shift])
            if hand == "right":
                machined = affinity.scale(machined, 1, -1, origin=(0, 0))
            post = shadow(*ref["post"][0])
            # Controller rounding allowance for touching timber surfaces.
            inside = machined.buffer(-0.001)
            worst["CNC tread inside post mm2"] = max(
                worst["CNC tread inside post mm2"], inside.intersection(post).area
            )
            index = int(stem[2:]) - 1
            riser = finished_risers[index + 1]
            worst["CNC tread inside CNC next riser mm2"] = max(
                worst["CNC tread inside CNC next riser mm2"],
                inside.intersection(riser).area,
            )
            assert machined.intersection(finished_risers[index]).area > 10000
            z1 = frame["origin"]["z"]
            tread_solids.append((inside, z1 - stock["thickness"], z1))
        else:
            # Register the manufactured outline from G54 to its original elevation view.
            frame = job["part"]["frame"]
            axis = max("xy", key=lambda k: abs(frame["xAxis"][k]))
            sign = -1 if hand == "right" and axis == "y" else 1
            matrix = [
                sign * frame["xAxis"][axis],
                sign * frame["yAxis"][axis],
                frame["xAxis"]["z"],
                frame["yAxis"]["z"],
                sign * frame["origin"][axis],
                frame["origin"]["z"],
            ]
            actual = affinity.affine_transform(finished, matrix)
            source_shapes = [
                shadow(v, f, ("xy".index(axis), 2))
                for v, f in ref["wang"]
                if np.ptp(v[:, "xy".index(axis)]) > 500
            ]
            delta = min(distance(actual, source) for source in source_shapes)
            worst["CNC wang vs source"] = max(worst["CNC wang vs source"], delta)
            post = shadow(*ref["post"][0])
            # The two inner beams butt against opposite faces of the spindle.
            if stem == "WG03":
                worst["WG03 spindle gap mm"] = post.bounds[0] - actual.bounds[2]
            elif stem == "WG04":
                worst["WG04 spindle gap mm"] = actual.bounds[0] - post.bounds[3]
            elif stem == "WG02":
                reference_end = min(
                    v[:, 1].min() for v, _ in ref["wang"] if np.ptp(v[:, 1]) > 500
                )
                worst["WG02 rebate floor gap mm"] = actual.bounds[0] - reference_end
            across = "y" if axis == "x" else "x"
            mirror = -1 if hand == "right" and across == "y" else 1
            face = frame["origin"][across] * mirror
            outward = -frame["zAxis"][across] * mirror
            thick = job["part"]["thickness"]
            rebated = finished
            rebate_depth = 0
        for i, rebate in enumerate(job.get("rebates", []), 1):
            depth, sweep = ops.pop(str(i))
            nominal = xy(rebate["contour"])
            assert abs(depth - rebate["depth"]) < 0.001
            assert distance(nominal, drawing[f"OSS-SPONNING-{i}-{depth:g}mm"]) < 0.001
            rebate_depth = depth
            rebated = rebated.difference(sweep)
            missed = nominal.difference(sweep)
            unwanted = sweep.intersection(outline).difference(nominal)
            worst["rebate area error mm2"] = max(
                worst["rebate area error mm2"], missed.area, unwanted.area
            )
        if not tread:
            for d0, d1, material in [
                (0, rebate_depth, rebated),
                (rebate_depth, thick, finished),
            ]:
                if d1 > d0:
                    w0, w1 = sorted([face + outward * d0, face + outward * d1])
                    beam_layers.append(
                        (axis, w0, w1, affinity.affine_transform(material, matrix))
                    )
        assert not ops
    assert (
        len(list(folder.glob("TD*.cam.json"))) == 15
        and len(list(folder.glob("WG*.cam.json"))) == 4
    )
    # For each constant-thickness beam layer, intersect its actual sawn side
    # profile with the full tread height. Its plan projection represents every
    # possible solid collision through that interval, including the rebate.
    for inside, z0, z1 in tread_solids:
        for axis, w0, w1, side in beam_layers:
            lower, _, upper, _ = side.bounds
            overlap = side.intersection(
                box(lower - 1, z0 + 0.001, upper + 1, z1 - 0.001)
            )
            for fragment in getattr(overlap, "geoms", [overlap]):
                if fragment.area:
                    a, _, b, _ = fragment.bounds
                    footprint = box(a, w0, b, w1) if axis == "x" else box(w0, a, w1, b)
                    worst["CNC tread inside CNC wang mm2"] = max(
                        worst["CNC tread inside CNC wang mm2"],
                        inside.intersection(footprint).area,
                    )
    # Perpendicular vertical wangs share volume only if both real profiles still
    # occupy a common elevation within the other board's thickness interval.
    width_tolerance = 0.0001
    for a, b in itertools.combinations(beam_layers, 2):
        if a[0] == b[0]:
            continue
        first = a[3].intersection(
            box(b[1] + width_tolerance, -1, b[2] - width_tolerance, 4000)
        )
        second = b[3].intersection(
            box(a[1] + width_tolerance, -1, a[2] - width_tolerance, 4000)
        )
        for p in getattr(first, "geoms", [first]):
            for q in getattr(second, "geoms", [second]):
                if p.area and q.area:
                    overlap = min(p.bounds[3], q.bounds[3]) - max(
                        p.bounds[1], q.bounds[1]
                    )
                    assert overlap < 0.001, (folder, "wang corner collision", overlap)
    for key, value in worst.items():
        if "inside" in key:
            assert value < 1e-8, (folder, key, value)
        if "gap mm" in key:
            assert 0 <= value < 0.001, (folder, key, value)
    assert worst["CAM tread vs source"] < 0.003
    assert worst["CNC wang vs source"] < 0.05
    assert worst["TD CNC stock outline"] < 0.59
    assert worst["rebate area error mm2"] < 0.02
    return dict(worst)


def fitted_riser(ref, kind, index):
    outline = shadow(*ref["riser"][index-1])
    if index == SPIL_CUT_BOARD[kind]:
        # Reference planes from the original IFC: the back of this board
        # projects past its upper tread where both meet the newel.
        upper = shadow(*ref["tread"][index-1])
        outline = outline.intersection(upper)
        assert outline.geom_type == "Polygon" and not outline.interiors
    return outline


def riser_check(folder, ref, hand):
    worst = 0
    programs = set()
    boards = []
    for index, (v, _) in enumerate(ref["riser"], 1):
        stem = f"SB{index:02}"
        target = fitted_riser(ref, folder.parent.name, index)
        if hand == "right":
            target = affinity.scale(target, 1, -1, origin=(0, 0))
        xy = np.array(target.exterior.coords[:-1])
        fitted_vertices = np.vstack([
            np.column_stack((xy, np.full(len(xy), z)))
            for z in (v[:, 2].min(), v[:, 2].max())
        ])
        job = json.loads((folder / (stem + ".cam.json")).read_text())
        stock = job["stock"]
        raw = np.array([[p[k] for k in "xyz"] for p in stock["corners"]])
        assert abs(np.ptp(v[:, 2]) - stock["height"]) < 0.002
        blank = Polygon(raw[:4, :2])
        drawing = dxf(folder / (stem + ".dxf"), outline_only=True)["OSS-OMTREK"]
        u = (raw[0, :2] - raw[3, :2]) / stock["length"]
        w = (raw[2, :2] - raw[3, :2]) / stock["thickness"]
        origin = raw[3, :2]
        if index == SPIL_CUT_BOARD[folder.parent.name]:
            # The machining drawing uses the fixture datum and positive board Y
            # across its face. Plain saw lists use the opposite end as datum.
            origin, u = raw[0, :2], -u
        drawing_world = affinity.affine_transform(
            drawing, [u[0], w[0], u[1], w[1], *origin]
        )
        assert distance(drawing_world, target) < 0.003, (
            stem,
            "DXF",
            distance(drawing_world, target),
        )
        finished = blank
        for setup in job["setups"]:
            path = folder / (stem + "-" + setup["id"] + ".ngc")
            programs.add(path)
            frame = setup["frame"]
            arr = lambda key, frame=frame: np.array([frame[key][k] for k in "xyz"])
            basis = np.array([arr(k) for k in ("xAxis", "yAxis", "zAxis")])
            assert (
                np.allclose(basis @ basis.T, np.eye(3), atol=1e-8)
                and np.linalg.det(basis) > 0.999999
            )
            local = (raw - arr("origin")) @ basis.T
            source = (fitted_vertices - arr("origin")) @ basis.T
            assert (
                np.max(
                    np.abs([local[:, 0].min(), local[:, 1].min(), local[:, 2].max()])
                )
                < 0.001
            )
            cam = setup["parameters"]
            text = path.read_text()
            for key, header, p in [
                *(
                    (
                        k,
                        k + " in board thickness / length / height:",
                        setup["boardAxes"][k],
                    )
                    for k in ("xAxis", "yAxis", "zAxis")
                ),
                ("K", "Probe datum K at G54", setup["datum"]),
            ]:
                line = next(line for line in text.splitlines() if header in line)
                words = dict(re.findall(r"([XYZ])(-?\d+(?:\.\d+)?)", line))
                assert all(
                    abs(float(words[k.upper()]) - p[k]) < 0.000006 for k in "xyz"
                ), (path, key)
            assert (
                abs(
                    float(re.search(r"end mill D([\d.]+) mm", text)[1])
                    - cam["toolDiameter"]
                )
                < 1e-7
            )
            layers = cuts(path, cam, True)
            floor = min(layers)
            assert abs(floor - source[:, 2].max()) < 0.002, (
                path,
                "wrong setup end",
                floor,
                source[:, 2].max(),
            )
            assert -floor < cam["fluteLength"]
            # Across each interval the combined sweeps of this and all deeper
            # passes must reach the entire projected stock above the end face.
            xz = Polygon(local[:4, [0, 2]])
            swept = None
            depths = sorted(layers)
            for z, top in zip(depths, depths[1:] + [0], strict=True):
                swept = layers[z] if swept is None else swept.union(layers[z])
                lower, _, upper, _ = xz.bounds
                piece = xz.intersection(box(lower - 1, z, upper + 1, top))
                if piece.area:
                    a, _, b, _ = piece.bounds
                    required = box(a, local[:, 1].min(), b, local[:, 1].max())
                    assert swept.buffer(0.002).covers(required), (
                        path,
                        "uncut layer",
                        z,
                        required.difference(swept.buffer(0.002)).bounds,
                    )
            # Intersect stock with the half-plane below the verified NC floor.
            normal = basis[2, :2]
            tangent = basis[0, :2]
            face = arr("origin")[:2] + normal * floor
            keep = Polygon(
                [
                    face - tangent * 10000,
                    face + tangent * 10000,
                    face + tangent * 10000 - normal * 10000,
                    face - tangent * 10000 - normal * 10000,
                ]
            )
            finished = finished.intersection(keep)
        delta = distance(finished, target)
        assert delta < 0.003, (stem, delta)
        worst = max(worst, delta)
        boards.append(
            affinity.scale(finished, 1, -1, origin=(0, 0))
            if hand == "right"
            else finished
        )
    assert programs == set(folder.glob("SB*.ngc"))
    assert len(programs) == (11 if folder.parent.name == "bovenkwart" else 13)
    return boards, {
        "boards": 16,
        "programs": len(programs),
        "max finished vs fitted source mm": worst,
    }


def check_connection_links(path, expected):
    if path.suffix == ".ifc":
        model = ifcopenshell.open(path)
        design = ifcopenshell.util.element.get_psets(model.by_type("IfcStair")[0])[
            "Pset_OpenStairStudio_Design"
        ]
        posts = [
            p.Name for p in model.by_type("IfcMember") if p.PredefinedType == "POST"
        ]
        pairs = [
            (r.RelatingElement.Name, r.RelatedElement.Name)
            for r in model.by_type("IfcRelConnectsElements")
        ]
    else:
        nodes = json.loads(path.read_text(encoding="utf-8"))["data"]
        stair = next(
            node
            for node in nodes
            if node["attributes"].get("bsi::ifc::class", {}).get("code") == "IfcStair"
        )
        design = {
            key: field["value"]
            for key, field in stair["attributes"]["openaec::ifc4::element"]["propertySets"][
                "Pset_OpenStairStudio_Design"
            ].items()
        }
        items = {
            n["path"]: n["attributes"]["openaec::ifc4::element"]
            for n in nodes
            if "openaec::ifc4::element" in n["attributes"]
        }
        posts = [v["Name"] for v in items.values() if v.get("PredefinedType") == "POST"]
        pairs = [
            (v.get("Name"), items[c["target"]].get("Name"))
            for v in items.values()
            for c in v.get("connections", [])
        ]
    assert len(posts) == 1, posts
    actual = sorted(
        int(t.split("-")[-1])
        for pair in pairs
        if posts[0] in pair
        for t in pair
        if "-TD-" in t
    )
    assert actual == expected, (path, actual, expected)
    case = json.loads((path.parent / "stair.oss.json").read_text())["stair"]
    assert (
        design["SingleQuarterLayout"] == case["singleQuarterModel"]
        and design["TurnDirection"] == case["turnDirection"]
    )
    assert (
        design["DesignOuterLength_mm"] == case["outerLength"]
        and design["DesignOuterDepth_mm"] == case["outerDepth"]
    )
    for i in range(16):
        prefix = f"RiserLine{i + 1:02}"
        assert (
            abs(design[prefix + "Offset_mm"] - case["singleQuarterOffsets"][i]) < 1e-7
        )
        assert (
            abs(
                design[prefix + "Rotation"]
                - np.deg2rad(case["singleQuarterRotations"][i])
            )
            < 1e-7
        )


def compare(parts, ref, kind):
    result = {}
    for key, count in [("tread", 16), ("riser", 16), ("wang", 4), ("post", 1)]:
        assert len(parts[key]) == count, (
            key,
            len(parts[key]),
        )
        for i, ((v, f), (rv, rf)) in enumerate(zip(parts[key], ref[key]), 1):
            axes = (0, 1)
            if key == "wang":
                axes = (int(np.argmax(np.ptp(rv[:, :2], axis=0))), 2)
            target = fitted_riser(ref, kind, i) if key == "riser" else shadow(rv, rf)
            d = max(
                distance(shadow(v, f, axes), shadow(rv, rf, axes)) if key == "wang" else 0,
                distance(shadow(v, f), target),
                abs(v[:, 2].min() - rv[:, 2].min()),
                abs(v[:, 2].max() - rv[:, 2].max()),
            )
            if key == "wang":
                axis = 1 - axes[0]
                planes = np.unique(np.round(rv[:, axis], 3))
                original_planes = np.unique(np.round(v[:, axis], 3))
                delta = max(min(abs(x - original_planes)) for x in planes)
                d = max(d, delta)
                for a, b in itertools.pairwise(planes):
                    if b - a < 0.05:
                        continue
                    z = (a + b) * 0.5
                    actual, expected = section(v, f, axis, z), section(rv, rf, axis, z)
                    if expected.area:
                        assert actual.area, (key, i, z, "missing cross section")
                        d = max(d, distance(actual, expected))
            assert d < 0.003, (key, i, d)
            if d > result.get(key, (-1, None))[0]:
                result[key] = (round(float(d), 6), i)
    refpost = shadow(*ref["post"][0])
    post = shadow(*parts["post"][0])
    contacts = lambda ts, p: [
        i for i, t in enumerate(ts[:15], 1) if shadow(*t).distance(p) < 0.001
    ]
    assert contacts(parts["tread"], post) == contacts(ref["tread"], refpost)
    result["contacts"] = contacts(ref["tread"], refpost)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("originals", type=Path)
    parser.add_argument("exports", type=Path)
    parser.add_argument("--express", action="store_true")
    parser.add_argument("--ifcx-cli", type=Path)
    args = parser.parse_args()
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    for kind, (name, digest) in SOURCES.items():
        source = args.originals / name
        assert sha256(source.read_bytes()).hexdigest() == digest
        ref = outlines(source, kind, "left", True)
        for hand in ["left", "right"]:
            folder = args.exports / kind / hand
            path = folder / "stair.ifc"
            for ext in [".ifc", ".ifcx"]:
                measured = compare(outlines(path.with_suffix(ext), kind, hand), ref, kind)
                print(kind, hand, ext, measured, flush=True)
                check_connection_links(path.with_suffix(ext), measured["contacts"])
            if args.ifcx_cli:
                with TemporaryDirectory(prefix="oss-quarter-ifcx-") as directory:
                    for ext in (".ifc", ".ifcx"):
                        copy2(path.with_suffix(ext), directory)
                    metrics = verify_ifcx(
                        Path(directory) / "stair.ifcx",
                        settings,
                        args.ifcx_cli.resolve(),
                    )
            else:
                metrics = verify_ifcx(path.with_suffix(".ifcx"), settings, None)
            print("IFCX vs IFC", metrics, flush=True)
            boards, report = riser_check(folder, ref, hand)
            print("Riser CAM", report, flush=True)
            print("CAM", cam_check(folder, ref, hand, boards), flush=True)
            if args.express:
                logger = ifcopenshell.validate.json_logger()
                ifcopenshell.validate.validate(str(path), logger, express_rules=True)
                assert not logger.statements, logger.statements[:2]
                print("EXPRESS OK", flush=True)
