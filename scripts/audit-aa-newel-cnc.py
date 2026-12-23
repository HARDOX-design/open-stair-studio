"""Rebuild AA newels and their mating stock from posted workshop files.

uv run --python 3.12 --with pytest --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx --with manifold3d python scripts/audit-aa-newel-cnc.py MATRIX [MATRIX ...]

Each matrix is code/{left,right}/. A single export folder also works.
The NC reader supports the explicit absolute, flat-bottom, linear passes
issued by Studio. All dimensions, including IFCX metre coordinates after
conversion, are measured in millimetres.
"""

import argparse
import json
import re
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import cache
from itertools import pairwise
from pathlib import Path
from runpy import run_path
from shutil import copyfile
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import ifcopenshell
import manifold3d as md
import numpy as np
from shapely.geometry import LineString, MultiPoint, Point, Polygon
from shapely.ops import unary_union

aa = run_path(Path(__file__).with_name("audit-aa-quarters.py"))


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def xyz(point):
    return [point[k] for k in "xyz"]


def frame(spec):
    axes = np.array([xyz(spec[k]) for k in ("xAxis", "yAxis", "zAxis")])
    np.testing.assert_allclose(axes @ axes.T, np.eye(3), atol=1e-7)
    np.testing.assert_allclose(np.linalg.det(axes), 1, atol=1e-7)
    return np.column_stack((axes.T, xyz(spec["origin"])))


def prism(plan, low, high):
    rings = []
    for p in getattr(plan, "geoms", [plan]):
        if p.geom_type == "Polygon" and p.area > 1e-8:
            rings.append(np.asarray(p.exterior.coords)[:-1])
            rings.extend(np.asarray(h.coords)[:-1] for h in p.interiors)
    section = md.CrossSection(rings, md.FillRule.EvenOdd)
    return section.extrude(high - low).translate((0, 0, low))


def box_between(low, high):
    return md.Manifold.cube(np.array(high) - low).translate(low)


def nc(path):
    return aa["expand"](path.read_text(encoding="utf-8"))


def radius(program):
    return (
        float(
            re.search(
                r"(?:tool|mill|frees) (?:diameter |D)\s*([\d.]+)",
                program,
                re.IGNORECASE,
            )[1]
        )
        / 2
    )


def paths(program):
    code = re.sub(r"\([^)]*\)", "", program)
    assert not re.search(r"\bG(?:2|3|20|41|42|52|91|92)\b", code), "unsupported mode"
    return aa["workshop"]["read_depth_passes"](code)


def swept(trace, r):
    points = np.asarray(trace)
    line = Point(points[0]) if len(trace) == 1 else LineString(points)
    return line.buffer(r, quad_segs=40)


def depth_sweeps(program, r, name):
    # Repeating passes sweep the same XY curve at progressively lower Z.
    # Retain the deepest occurrence of each distinct path, including plunges.
    bottom = {}
    for z, coords in paths(program):
        key = tuple(coords)
        bottom[key] = min(bottom.get(key, 0), z)
    assert bottom, (name, "no cutting moves")
    levels = defaultdict(list)
    for coords, z in bottom.items():
        levels[z].append(swept(coords, r))
    return {z: unary_union(traces) for z, traces in levels.items()}


def cut_solid(levels, transform):
    shells = [prism(traces, z, 0.02) for z, traces in levels.items()]
    return md.Manifold.batch_boolean(shells, md.OpType.Add).transform(transform)


def cutter(program, r, transform, name):
    return cut_solid(depth_sweeps(program, r, name), transform)


def polygon(section):
    # Manifold returns nested, oriented loops; symmetric difference also
    # handles disjoint islands and holes without relying on their order.
    result = Polygon()
    for contour in section.to_polygons():
        result = result.symmetric_difference(Polygon(contour).buffer(0))
    return result


def inspect_cut(levels, r, transform, blank, target, mates, metrics, label):
    inverse = np.linalg.inv(np.vstack((transform, [0, 0, 0, 1])))[:3]
    local = target.transform(inverse)
    stock = blank.transform(inverse)
    cavity = stock - local
    vertices = cavity.to_mesh64().vert_properties
    stations = {round(float(z), 6) for z in vertices[:, 2] if min(levels) < z < 0}
    # At a sloped wall the allowable section changes with the tool depth.
    # Check either side of every change in the solid and every NC level.
    breaks = sorted({*levels.keys(), *stations, 0.0})

    @cache
    def opening(d):
        return polygon(cavity.slice(d)).simplify(0.0003)

    tolerance = 0.05
    corners = set()
    # A deeper dogbone on a sloping wall also removes material along the
    # approach. Project all nominal corners through to the active face.
    # A tread and a closing riser may share a wall. Read the actual incoming
    # products separately so that the union of their openings cannot erase
    # the blind corner belonging to either workpiece.
    for member in mates:
        incoming = member.transform(inverse)
        events = sorted(
            {
                min(levels),
                0.0,
                *(
                    round(float(z), 6)
                    for z in incoming.to_mesh64().vert_properties[:, 2]
                    if min(levels) < z < 0
                ),
            }
        )
        for lo, hi in pairwise(events):
            if hi - lo < 0.0002:
                continue
            for d in (lo + 0.00005, (lo + hi) / 2, hi - 0.00005):
                pocket = polygon(incoming.slice(d))
                for p in getattr(pocket, "geoms", [pocket]):
                    if p.geom_type == "Polygon":
                        for ring in [p.exterior, *p.interiors]:
                            corners.update(ring.simplify(0.001).coords)
    relief = MultiPoint(list(corners)).buffer(2 * r + tolerance, quad_segs=40)
    active = Polygon()
    for far, near in pairwise(breaks):
        if far in levels:
            active = active.union(levels[far])
        width = near - far
        if width < 0.0002:
            continue
        eps = min(0.001, width / 8)
        for d in (far + eps, (near + far) / 2, near - eps):
            occupied = polygon(stock.slice(d))
            cut = active.intersection(occupied)
            if cut.is_empty:
                continue
            # Allow half a tenth in both the tool plane and cutting depth.
            # Determine legitimate corners from the reopened NET solid.
            holes = unary_union(
                [opening(d), opening(d + tolerance), opening(d - tolerance)]
            )
            excess = cut.difference(holes.buffer(tolerance))
            if excess.area < 0.001:
                continue
            remote = excess.difference(relief)
            limit = r * (1 - 1 / np.sqrt(2)) + tolerance + 0.001
            beyond = cut.difference(holes.buffer(limit))
            outside = remote.area + beyond.area
            metrics["maxUnexplainedGougeMm2"] = max(
                metrics["maxUnexplainedGougeMm2"], outside
            )
            assert outside < 0.01, (
                label,
                "gouge away from nominal corners mm²",
                d,
                remote.area,
                remote.bounds,
                beyond.area,
                beyond.bounds,
            )


def profile(program, r, thickness):
    passes = paths(program)
    assert passes and min(z for z, _ in passes) < -thickness
    trace = passes[-1][1]
    assert all(points == trace for _, points in passes) and trace[0] == trace[-1]
    # Keep the enclosed workpiece after sweeping the actual compensated path.
    holes = swept(trace, r).interiors
    return max((Polygon(loop) for loop in holes), key=lambda p: p.area)


def nc_tread(job, path):
    program = nc(path)
    r = radius(program)
    assert abs(2 * r - job["parameters"]["toolDiameter"]) < 1e-6
    t = job["stock"]["thickness"]
    blank = prism(profile(program, r, t), -t, 0)
    offset = job["offset"]
    return blank.translate((-offset["x"], -offset["y"], 0)).transform(
        frame(job["boardFrame"])
    )


def nc_beam(job, path):
    program = nc(path)
    pockets, outside = program.split("(Outside profile)")
    r = radius(program)
    spec = job["part"]
    thickness = spec["thickness"]
    transform = frame(spec["frame"])
    timber = prism(profile(outside, r, thickness), -thickness, 0).transform(transform)
    if paths(pockets):
        timber -= cutter(pockets, r, transform, path)
    return timber


def products(folder):
    model = ifcopenshell.open(folder / "stair.ifc")
    assert model.schema == "IFC4"
    nodes = read(folder / "stair.ifcx")["data"]
    indexed = {
        a["openaec::ifc4::element"]["globalId"]: a["usd::usdgeom::mesh"]
        for n in nodes
        if "usd::usdgeom::mesh" in (a := n["attributes"])
    }
    result = {}
    for p in model.by_type("IfcProduct"):
        if not getattr(p, "Representation", None):
            continue
        tag = p.Tag
        assert tag not in result
        m = indexed.pop(p.GlobalId)
        assert set(m.get("faceVertexCounts", [3])) == {3}
        meshes = [
            aa["read_mesh"](p),
            (
                np.asarray(m["points"]) * 1000,
                np.asarray(m["faceVertexIndices"]).reshape(-1, 3),
            ),
        ]
        result[tag] = tuple(aa["closed_solid"](m) for m in meshes)
    assert not indexed
    return result


def mating_files(folder):
    files = {}
    for path in [*folder.glob("TD*.cam.json"), *folder.glob("WG*.cam.json")]:
        job = read(path)
        member = job["part"]["id"] if "part" in job else job["partId"]
        files[member] = (job, path.with_name(path.name.replace(".cam.json", ".ngc")))
    arrival = read(folder / "Welstuk.cam.json")
    files[arrival["profile"]["partId"]] = (arrival, folder / "Welstuk-boven.ngc")
    riser = read(folder / "SB16.cam.json")
    files[riser["partId"]] = (riser, None)
    return files


def mate(member, files):
    job, path = files[member]
    if path is None:
        # Saw-cut closing riser. Exported saw sheet supplies all eight corners.
        return md.Manifold.hull_points(
            np.array([xyz(p) for p in job["stock"]["corners"]])
        )
    if "profile" in job:
        top = nc_tread(job["profile"], path)
        underside = nc(path.with_name("Welstuk-onder.ngc"))
        return top - cutter(
            underside, radius(underside), frame(job["undersideFrame"]), path
        )
    if "part" in job:
        return nc_beam(job, path)
    return nc_tread(job, path)


def volume(shape):
    assert shape.status() == md.Error.NoError, shape.status()
    return abs(shape.volume())


def axis_overlap(a, b):
    return np.minimum(a[3:], b[3:]) - np.maximum(a[:3], b[:3])


def kind(tag):
    return (
        "tread"
        if "-TD-" in tag
        else "stringer"
        if "-WG-" in tag
        else "floorNosing"
        if tag.endswith("-WS")
        else "riser"
    )


def compare_joint(post, member, stock, hosts, parts, metrics):
    # The nominal blank determines which joints exist independently of
    # exported pocket labels. Detect both uncut timber and loss of bearing.
    key = kind(member)
    for fmt, host, part in zip(("IFC4", "IFCX", "CNC"), hosts, parts, strict=True):
        clash = volume(host ^ part)
        metrics[f"{fmt}MaxClashMm3"] = max(metrics[f"{fmt}MaxClashMm3"], clash)
        assert clash < 5, (post, member, fmt, "interference mm³", clash)
    tongue = parts[0] ^ stock
    if volume(tongue) < 1:
        return
    metrics[key] += 1
    # The 0.5 mm virtual translation probes bearing in all six directions.
    # It includes the specified 0.05 mm draft-wall machining tolerance.
    # Restrict the moving part to 0.5 mm beyond the stock to exclude unrelated shoulders.
    bounds = stock.bounding_box()
    window = box_between(np.array(bounds[:3]) - 0.5, np.array(bounds[3:]) + 0.5)
    nearby = [p ^ window for p in parts]
    bearings = []
    for host, part in zip(hosts, nearby, strict=True):
        zero = volume(host ^ part)
        bearings.append(
            np.array(
                [
                    max(0, volume(host ^ part.translate(axis * sign * 0.5)) - zero)
                    / 0.5
                    for axis in np.eye(3)
                    for sign in (-1, 1)
                ]
            )
        )
    reference, exchange, machined = bearings
    np.testing.assert_allclose(
        exchange,
        reference,
        rtol=0.015,
        atol=1,
        err_msg=f"{post}/{member}: IFCX bearing mm²",
    )
    assert max(reference) > 1, (post, member, "detached nominal joint")
    required = reference > max(4, 0.03 * max(reference))
    ratios = machined[required] / reference[required]
    worst = float(min(ratios))
    metrics["minBearingRatio"] = min(metrics.get("minBearingRatio", 1), worst)
    primary = int(np.argmax(reference))
    metrics["minPrimaryBearingRatio"] = min(
        metrics.get("minPrimaryBearingRatio", 1),
        float(machined[primary] / reference[primary]),
    )
    if key == "tread" and reference[4] > 4:
        metrics["minTreadSeatRatio"] = min(
            metrics.get("minTreadSeatRatio", 1), float(machined[4] / reference[4])
        )
    # No load-bearing percentage is specified for the AA stock. Require
    # positive contact in every nominal bearing direction; inspect_cut
    # independently limits allowed material loss at walls and corners.
    assert min(machined[required]) > 1, (
        post,
        member,
        "missing bearing",
        reference,
        machined,
    )


@cache
def source_stock(archive):
    source = aa["source_parts"](archive)
    with ZipFile(archive) as bundle:
        model = ifcopenshell.file.from_string(
            bundle.read(archive.stem + ".ifc").decode("latin1")
        )
    source.update(
        {
            p.Name: aa["read_mesh"](p)
            for p in model.by_type("IfcBuildingElementPart")
            if p.Name in {"A", "B", "C"}
        }
    )
    return source


def audit(folder, sources=None):
    bim = products(folder)
    files = mating_files(folder)
    parts = {}
    metrics = Counter()
    handed = read(folder / "stair.oss.json")["stair"]["turnDirection"]
    assert folder.name not in {"left", "right"} or folder.name == handed
    todo = {tag for tag in bim if "-SP-" in tag}
    assert todo and todo.isdisjoint(files)
    assert set(files) | todo == set(bim)
    supplier = {}
    if sources:
        archive = sources / (folder.parent.name + ".zip")
        # Register using first tread and floor nosing only. This single
        # rigid transform must then match every post at its actual location.
        references = [
            next(bim[k][0] for k in bim if k.endswith(suffix))
            for suffix in ("-TD-01", "-UIT-WS")
        ]
        aligned, _ = aa["register"](
            source_stock(archive),
            [(s.to_mesh64().vert_properties, None) for s in references],
        )
        supplier = {k: aligned[k][0] for k in ("A", "B", "C") if k in aligned}
        assert set(supplier) == {p.rsplit("-", 1)[1] for p in todo}
    for path in sorted(folder.glob("SP*.cam.json")):
        job = read(path)
        post = job["postId"]
        todo.remove(post)
        raw = job["stock"]
        plan = Polygon([(p["x"], p["y"]) for p in raw["plan"]])
        stock = prism(plan, raw["lowerZ"], raw["upperZ"])
        nominal, exchange = bim[post]
        np.testing.assert_allclose(
            stock.bounding_box(), nominal.bounding_box(), atol=0.02
        )
        footprint = MultiPoint(nominal.to_mesh64().vert_properties[:, :2]).convex_hull
        assert plan.symmetric_difference(footprint).area < 0.05, (
            post,
            "stock footprint",
        )
        if supplier:
            v = supplier[post.rsplit("-", 1)[1]]
            supplier_plan = MultiPoint(v[:, :2]).convex_hull
            delta = max(
                plan.boundary.hausdorff_distance(supplier_plan.boundary),
                abs(v[:, 2].min() - raw["lowerZ"]),
                abs(v[:, 2].max() - raw["upperZ"]),
            )
            assert delta < 0.025, (post, "manufacturer post deviation mm", delta)
            metrics["maxSourceStockDeltaMm"] = max(
                metrics["maxSourceStockDeltaMm"], delta
            )
        delta = volume(nominal - exchange) + volume(exchange - nominal)
        assert delta < 1, (post, "IFC4/IFCX symmetric difference mm³", delta)
        metrics["maxExchangeDeltaMm3"] = max(metrics["maxExchangeDeltaMm3"], delta)
        removed = []
        declared = set()
        incoming = [
            stock ^ bim[tag][0]
            for tag in files
            if min(axis_overlap(stock.bounding_box(), bim[tag][0].bounding_box())) > 0
        ]
        incoming = [p for p in incoming if volume(p) > 0.001]
        for setup in job["setups"]:
            if not setup["operations"]:
                continue
            program = nc(
                path.with_name(
                    path.name.replace(".cam.json", "-" + setup["id"] + ".ngc")
                )
            )
            r = radius(program)
            assert abs(2 * r - job["cam"]["toolDiameter"]) < 1e-6
            transform = frame(setup["frame"])
            levels = depth_sweeps(program, r, path)
            inspect_cut(
                levels,
                r,
                transform,
                stock,
                nominal,
                incoming,
                metrics,
                (post, setup["id"]),
            )
            removed.append(cut_solid(levels, transform))
            declared.update(op["partId"] for op in setup["operations"])
            metrics["setups"] += 1
        machined = (
            stock - md.Manifold.batch_boolean(removed, md.OpType.Add)
            if removed
            else stock
        )
        hosts = [nominal, exchange, machined]
        material = volume(machined - nominal)
        lost = volume(nominal - machined)
        metrics["maxRemainingMm3"] = max(metrics["maxRemainingMm3"], material)
        metrics["maxReliefMm3"] = max(metrics["maxReliefMm3"], lost)
        assert material < 5, (post, "uncut compared to BIM mm³", material)
        found = set()
        for member in files:
            reference, alternative = bim[member]
            if (
                min(axis_overlap(stock.bounding_box(), reference.bounding_box()))
                < -0.01
            ):
                continue
            if member not in parts:
                parts[member] = mate(member, files)
            compare_joint(
                post,
                member,
                stock,
                hosts,
                [reference, alternative, parts[member]],
                metrics,
            )
            if volume(stock ^ reference) > 1:
                found.add(member)
        assert declared == found, (
            post,
            "physical and declared housed members",
            found ^ declared,
        )
        metrics["posts"] += 1
    assert not todo, (folder, "missing post jobs", todo)
    return dict(metrics)


def check_mirror(left, right):
    a, b = products(left), products(right)
    # L/R in the stringer serial identifies its installed side, which
    # necessarily changes when the staircase is reflected.
    pairs = {
        tag: re.sub(r"(?<=-WG-)[LR]", lambda m: "R" if m[0] == "L" else "L", tag)
        for tag in a
    }
    assert set(pairs.values()) == set(b)
    worst = {"IFC4": 0.0, "IFCX": 0.0}
    for tag in a:
        for fmt, first, second in zip(worst, a[tag], b[pairs[tag]], strict=True):
            mirrored = first.mirror((0, 1, 0))
            delta = volume(mirrored - second) + volume(second - mirrored)
            np.testing.assert_allclose(
                mirrored.bounding_box(), second.bounding_box(), atol=0.002, rtol=0
            )
            # IFC rounding on long saw planes scales with face area. Limit
            # the equivalent surface displacement to 0.00005 mm for cheeks.
            tolerance = (
                max(1.0, first.surface_area() * 0.00005) if "-WG-" in tag else 1.0
            )
            assert delta < tolerance, (
                tag,
                fmt,
                "mirrored occupied volume difference mm³",
                delta,
            )
            worst[fmt] = max(worst[fmt], delta)
    return worst


def negative_control(folder):
    with TemporaryDirectory(prefix="oss-aa-spil-negative-") as tmp:
        target = Path(tmp)
        victim = min(folder.glob("SP01-*.ngc"))
        for path in folder.iterdir():
            if not path.is_file():
                continue
            if path != victim:
                copyfile(path, target / path.name)
                continue
            posted = path.read_text(encoding="utf-8")
            broken = re.sub(
                r"^G1 Z-([0-9.]+)",
                lambda m: "G1 Z-" + str(min(1.0, float(m[1]))),
                posted,
                flags=re.MULTILINE,
            )
            assert posted != broken
            (target / path.name).write_text(broken, encoding="utf-8")
        try:
            audit(target)
        except AssertionError as error:
            failure = error.args[0]
            assert (
                isinstance(failure, tuple) and failure[1] == "uncut compared to BIM mm³"
            ), failure
            return {
                "case": str(folder),
                "file": victim.name,
                "limitedDepthMm": 1,
                "post": failure[0],
                "remainingMm3": failure[2],
            }
        raise AssertionError("insufficient cutting depth passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folders", nargs="+", type=Path)
    parser.add_argument(
        "--sources",
        type=Path,
        help="Compare standard-size stock to original AA ZIP archives",
    )
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--negative-control", action="store_true")
    args = parser.parse_args()
    all_cases = []
    for matrix in args.folders:
        cases = (
            [matrix]
            if (matrix / "stair.ifc").is_file()
            else sorted(p.parent for p in matrix.glob("*/[lr]*/stair.ifc"))
        )
        assert cases, matrix
        if cases != [matrix]:
            for code in {p.parent for p in cases}:
                assert {p.name for p in cases if p.parent == code} == {
                    "left",
                    "right",
                }, code
        all_cases.extend(cases)
    report = {"cases": {}}
    with ProcessPoolExecutor(args.workers) as pool:
        tasks = {
            folder: pool.submit(audit, folder, args.sources) for folder in all_cases
        }
        for folder, task in tasks.items():
            metrics = task.result()
            report["cases"][str(folder)] = metrics
            print(folder, json.dumps(metrics, sort_keys=True), flush=True)
    if args.negative_control:
        report["negativeControl"] = negative_control(all_cases[0])
        print("Negative control", report["negativeControl"], flush=True)
    report["mirroredAssemblyMaxDeltaMm3"] = {
        str(left.parent): check_mirror(left, left.with_name("right"))
        for left in all_cases
        if left.name == "left" and left.with_name("right") in all_cases
    }
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
