"""Rebuild both AA-BK-3110 sample assemblies from their posted LinuxCNC files.

uv run --python 3.12 --with pytest --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx --with manifold3d python scripts/audit-aa-post-coupon.py --pair SAMPLES FULL_PRODUCTION/AA-BK-3110 [--pair EDITED_SAMPLES EDITED_PRODUCTION/AA-BK-3110] [--report REPORT.json]

Each input has left/ and right/ subdirectories. The full-sized production
closing board is sawn; its eight cut-list corners and IFC4 are read separately.
All volumes use mm³, areas mm² and coordinates mm.
"""

import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import ifcopenshell
import manifold3d as md
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union

work = run_path(Path(__file__).with_name("audit-aa-newel-cnc.py"))
volume = work["volume"]
prism = work["prism"]
frame = work["frame"]
read = work["read"]
POST, TREAD, RISER = "spil-B", "trede-15", "sluitbord"
KEYS = (POST, TREAD, RISER)
TAGS = {POST: "-SP-B", TREAD: "-TD-15", RISER: "-UIT-SB", "nosing": "-UIT-WS"}


def section(solid, z):
    return work["polygon"](solid.slice(z))


def post_stock(plan, low, high):
    return prism(Polygon([(p["x"], p["y"]) for p in plan]), low, high)


def symmetric_volume(a, b):
    return volume(a - b) + volume(b - a)


def checked(value, limit, label):
    if value > limit:
        raise AssertionError((label, value, limit))
    return value


def full_reference(folder):
    """Derive the two trimming planes from the full-size assembly and stock."""
    model = ifcopenshell.open(folder / "stair.ifc")
    assert model.schema == "IFC4"
    products = [p for p in model.by_type("IfcProduct") if getattr(p, "Representation", None)]
    full = {}
    for key, suffix in TAGS.items():
        [part] = [p for p in products if p.Tag.endswith(suffix)]
        mesh = work["aa"]["read_mesh"](part)
        full[key] = work["aa"]["closed_solid"](mesh)
    post_job = read(folder / "SP02.cam.json")
    assert post_job["postId"].endswith(TAGS[POST])
    stock = post_job["stock"]
    seat = full[TREAD].bounding_box()[2]
    np.testing.assert_allclose(seat, full[RISER].bounding_box()[2], atol=0.001, rtol=0)
    # Keep both complete sockets, the intersecting nosing pocket and the two
    # end allowances. Derive the tongue cutoff from the full post side plane.
    low = seat - 30
    high = max(full[k].bounding_box()[5] for k in (TREAD, RISER, "nosing")) + 30
    blank = post_stock(stock["plan"], low, high)
    extent = np.array([s.bounding_box() for s in full.values()])
    lower, upper = extent[:, :3].min(axis=0) - 1, extent[:, 3:].max(axis=0) + 1
    upper[0] = blank.bounding_box()[3] + 140
    clip = work["box_between"](lower, upper)
    nominal = {POST: full[POST] ^ blank, TREAD: full[TREAD] ^ clip, RISER: full[RISER] ^ clip}

    cuts = []
    for setup in post_job["setups"]:
        posted = folder / ("SP02-" + setup["id"] + ".ngc")
        if not setup["operations"]:
            assert not posted.exists()
            continue
        program = work["nc"](posted)
        radius = work["radius"](program)
        transform = frame(setup["frame"])
        # Production post X runs foot to head. Drop only whole traces with
        # cutter envelopes outside the coupon band, independent of CAM labels.
        np.testing.assert_allclose(transform[:, 0], [0, 0, 1], atol=1e-8)
        bottom = {}
        for z, path in work["paths"](program):
            xs = np.asarray(path)[:, 0] + transform[2, 3]
            if xs.max() + radius < low or xs.min() - radius > high:
                continue
            coords = tuple(path)
            bottom[coords] = min(z, bottom.get(coords, 0))
        if bottom:
            levels = defaultdict(list)
            for trace, depth in bottom.items():
                levels[depth].append(work["swept"](trace, radius))
            cuts.append(work["cut_solid"]({d: unary_union(p) for d, p in levels.items()}, transform))
    assert cuts
    saw_sheet = read(folder / "SB16.cam.json")
    sawn = md.Manifold.hull_points(np.array([work["xyz"](p) for p in saw_sheet["stock"]["corners"]]))
    production = {
        POST: blank - md.Manifold.batch_boolean(cuts, md.OpType.Add),
        TREAD: work["nc_tread"](read(folder / "TD15.cam.json"), folder / "TD15.ngc") ^ clip,
        RISER: sawn ^ clip,
    }
    return blank, nominal, production, seat


def require_mode(program):
    code = re.sub(r"\([^)]*\)", "", program)
    for mode in ("G21", "G17", "G90", "G54"):
        assert re.search(rf"\b{mode}\b", code), ("missing NC setup", mode)
    for line in code.splitlines():
        assert not re.search(r"\bG(?:0?[23]|20|4[12]|5[259]|9[12])\b", line), line
    assert re.search(r"\bM(?:2|30)\b", code)


def machine_piece(key, spec, path):
    [setup] = spec["setups"]
    transform = frame(setup["frame"])
    program = work["nc"](path)
    require_mode(program)
    radius = work["radius"](program)
    assert abs(2 * radius - setup["cam"]["toolDiameter"]) < 0.0001, (key, "NC/sheet tool mismatch")
    raw = spec["stock"]
    if key == POST:
        blank = post_stock(spec["plan"], spec["lowerZ"], spec["upperZ"])
        return blank - work["cutter"](program, radius, transform, path)
    plan = work["profile"](program, radius, raw["thickness"])
    low_x, low_y, high_x, high_y = plan.bounds
    assert low_x >= -0.001 and low_y >= -0.001, (key, "profile outside stock", plan.bounds)
    assert high_x <= raw["length"] + 0.001 and high_y <= raw["width"] + 0.001
    return prism(plan, -raw["thickness"], 0).transform(transform)


def check_fit(parts, nominal, production, blank, seat):
    measurements = {}
    for key in KEYS:
        actual = parts[key]
        # Stock cutting corners can introduce small NC rounding errors.
        # Compare both complete clipped products and the untrimmed joint.
        delta = symmetric_volume(actual, production[key])
        bounds = float(np.max(np.abs(np.array(actual.bounding_box()) - nominal[key].bounding_box())))
        checked(bounds, 0.05, key + " assembly datum or extent, mm")
        measurements[key] = {
            "boundsWorldMm": list(actual.bounding_box()),
            "maxBoundsDeltaToIfcMm": bounds,
            "deltaToPostedProductionOrSawSheetMm3": delta,
            "extraAgainstIfcMm3": volume(actual - nominal[key]),
            "missingAgainstIfcMm3": volume(nominal[key] - actual),
        }
        # Post operations are identical in the trimmed band. Cutter rounding
        # with a newly compensated board perimeter has up to 0.05 mm deviation
        # at a corner. Check the joint separately from the fresh crosscut.
        checked(delta, max(1, production[key].surface_area() * 0.0005), key + " production delta, mm3")
        checked(measurements[key]["extraAgainstIfcMm3"], 5, key + " IFC excess, mm3")

    for a, b in ((POST, TREAD), (POST, RISER), (TREAD, RISER)):
        clash = volume(parts[a] ^ parts[b])
        measurements[a + "/" + b] = {"clashMm3": checked(clash, 5, a + "/" + b + " clash, mm3")}
    # Derive the real mating line from the two reopened IFC bottom faces.
    # Verify an entire 4 mm strip straddling this seam in the actual wood.
    nominal_plan = {k: section(nominal[k], seat + 0.001) for k in (TREAD, RISER)}
    stock = section(blank, seat)
    line = nominal_plan[TREAD].boundary.intersection(nominal_plan[RISER].boundary).intersection(stock)
    assert line.length > 1, "disconnected tread and closing board in reference"
    strip = line.buffer(2, cap_style="flat").intersection(stock)
    support = section(parts[POST], seat - 0.001)
    gap = line.difference(support).length
    damage = strip.difference(support).area
    checked(gap, 0.005, "undercut shared bearing line, mm")
    checked(damage, 0.01, "undercut strip crossing shared bearing line, mm2")
    # Test the abutment itself halfway up the tread thickness as well. A
    # positive gap between shortened mating edges can pass a zero-clash test.
    mid = (seat + nominal[TREAD].bounding_box()[5]) / 2
    profiles = [section(parts[k], mid) for k in (TREAD, RISER)]
    joint_gap = max(
        sum(p.distance(line.interpolate(t, normalized=True)) for p in profiles)
        for t in (0.05, 0.25, 0.5, 0.75, 0.95)
    )
    checked(joint_gap, 0.025, "tread/closing board mating gap, mm")
    measurements["sharedBearing"] = {
        "seatWorldZMm": seat,
        "seamInsideStockMm": line.length,
        "unbackedSeamMm": gap,
        "seamStripAreaMm2": strip.area,
        "missingWoodInSeamStripMm2": damage,
        "measuringPlaneBelowSeatMm": 0.001,
        "maxMatingEdgeGapAtFiveStationsMm": joint_gap,
    }
    for key in (TREAD, RISER):
        area = section(parts[key], seat + 0.001).intersection(support).area
        ideal = nominal_plan[key].intersection(stock).area
        assert ideal > 10 and area / ideal > 0.9, (key, "insufficient seat", area, ideal)
        measurements[key]["nominalSeatMm2"] = ideal
        measurements[key]["supportedSeatMm2"] = area
        insertion = parts[key] ^ blank
        expected = production[key] ^ blank
        measurements[key]["insertedVolumeMm3"] = volume(insertion)
        measurements[key]["insertionDeltaToProductionMm3"] = checked(
            symmetric_volume(insertion, expected), 3, key + " inserted shape, mm3"
        )
    return measurements


def audit(folder, reference):
    job = read(folder / "proefstuk.cam.json")
    assert job["modelCode"] == "AA-BK-3110" and job["hand"] == folder.name
    assert read(reference / "stair.oss.json")["stair"]["turnDirection"] == folder.name
    specs = {p["key"]: p for p in job["parts"]}
    assert len(job["parts"]) == len(specs) == 3 and set(specs) == set(KEYS)
    prefix = "linksom" if folder.name == "left" else "rechtsom"
    programs = {}
    for key, spec in specs.items():
        [setup] = spec["setups"]
        assert spec["sourceId"].endswith(TAGS[key])
        programs[key] = folder / (prefix + "-" + key + "-" + setup["id"] + ".ngc")
    assert set(programs.values()) == set(folder.glob("*.ngc"))
    with ZipFile(folder / (job["fileStem"] + ".zip")) as package:
        packaged = {n for n in package.namelist() if n.endswith(".ngc")}
        assert packaged == {p.name for p in programs.values()}
        for path in [*programs.values(), folder / "proefstuk.cam.json"]:
            assert package.read(path.name) == path.read_bytes(), ("package differs", path.name)
    parts = {k: machine_piece(k, specs[k], programs[k]) for k in KEYS}
    blank, nominal, production, seat = full_reference(reference)
    check = (nominal, production, blank, seat)
    row = check_fit(parts, *check)
    row["programSHA256"] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in programs.values()}
    return row, parts, check, specs, programs


def negative_controls(left, right):
    _, correct, reference, specs, paths = left
    controls = {}
    with TemporaryDirectory(prefix="oss-aa-coupon-negative-") as tmp:
        victim = Path(tmp) / paths[POST].name
        posted = paths[POST].read_text(encoding="utf-8")
        shallow = re.sub(r"^G1 Z-([0-9.]+)", lambda m: "G1 Z-" + str(min(1.0, float(m[1]))),
                         posted, flags=re.MULTILINE)
        assert shallow != posted
        for name, program in [
            ("postDepthLimitedTo1mm", shallow),
            ("oppositeHandProgramOnLeftDatum", right[4][POST].read_text(encoding="utf-8")),
        ]:
            victim.write_text(program, encoding="utf-8")
            broken = {**correct, POST: machine_piece(POST, specs[POST], victim)}
            try:
                check_fit(broken, *reference)
            except AssertionError as error:
                failure = error.args[0]
                assert isinstance(failure, tuple) and failure[0] == POST + " production delta, mm3", failure
                controls[name] = {
                    "rejectedBy": failure[0],
                    "differenceMm3": failure[1],
                    "treadClashMm3": volume(broken[POST] ^ broken[TREAD]),
                    "closingBoardClashMm3": volume(broken[POST] ^ broken[RISER]),
                }
            else:
                raise AssertionError(("corrupted posted NC accepted", name))
    return controls


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pair", nargs=2, action="append", type=Path, required=True,
                        metavar=("SAMPLES", "PRODUCTION"))
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    report = {}
    for i, (samples, production) in enumerate(args.pair):
        cases = {}
        for hand in ("left", "right"):
            cases[hand] = audit(samples / hand, production / hand)
            print(samples.name, hand, "checked", flush=True)
        left, right = cases["left"], cases["right"]
        mirror = {}
        for key in KEYS:
            shape = left[1][key].mirror((0, 1, 0))
            mirror[key] = checked(symmetric_volume(shape, right[1][key]), max(1, shape.surface_area() * 0.0005),
                                  key + " mirrored posted pieces, mm3")
        row = {**{hand: c[0] for hand, c in cases.items()}, "mirrorDeltaMm3": mirror}
        if i == 0:
            row["negativeControls"] = negative_controls(left, right)
        report[samples.name] = row
    output = json.dumps(report, ensure_ascii=False, indent=2)
    if args.report:
        args.report.write_text(output + "\n", encoding="utf-8")
    else:
        print(output)
