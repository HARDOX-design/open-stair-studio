"""Reopen AA manufacturer archives and the CNC, IFC4 and IFCX workshop exports.
uv run --no-project --python 3.12 --with pytest --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx --with manifold3d python scripts/audit-aa-quarters.py SOURCE_ZIPS WORKSHOP [--ifcx-cli PATH] [--express]
"""

import argparse
import json
import re
from functools import cache
from itertools import combinations, pairwise
from pathlib import Path
from runpy import run_path
from zipfile import ZipFile

import ifcopenshell
import manifold3d
import numpy as np
from ifcopenshell import geom
from ifcopenshell.util.shape import get_faces, get_vertices
from ifcopenshell.validate import json_logger, validate
from shapely import difference, set_precision
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

TOOLS = Path(__file__).parent
workshop = run_path(TOOLS / "audit-open-workshop.py")
verify_ifcx = run_path(TOOLS / "verify-ifcx-independent.py")["verify"]
survey = run_path(TOOLS.parent / "research/planatlas/wood/measure-aa-quarters.py")
settings = geom.settings()
settings.set("use-world-coords", True)


def read_mesh(part):
    shape = geom.create_shape(settings, part)
    return get_vertices(shape.geometry).copy() * 1000, get_faces(shape.geometry).copy()


def top_outline(v, f):
    top = np.max(v[:, 2])
    flat = f[np.all(abs(v[f, 2] - top) < 0.005, axis=1)]
    return (
        unary_union([Polygon(v[t, :2]) for t in flat])
        .buffer(0.00001)
        .buffer(-0.00001)
        .simplify(0.0001)
    )


def source_parts(archive):
    code = archive.stem
    with ZipFile(archive) as zipfile:
        model = ifcopenshell.file.from_string(
            zipfile.read(code + ".ifc").decode("latin1")
        )
    return {
        p.Name: read_mesh(p)
        for p in model.by_type("IfcBuildingElementPart")
        if p.Name.startswith(("Trede ", "Boom ", "Stootbord "))
    }


def register(ref, actual):
    # Both exports may use a different global datum. Only one rigid plan
    # transformation and vertical translation is allowed for all assemblies.
    first = ref["Trede 1"][0]
    last = ref["Trede 16"][0]
    a, b = actual[0][0], actual[-1][0]
    options = []
    for perm in ((0, 1), (1, 0)):
        for sx in (1, -1):
            for sy in (1, -1):
                mat = np.eye(3)[[*perm, 2]] @ np.diag([sx, sy, 1])
                x = first @ mat
                shift = (a.max(0) + a.min(0) - x.max(0) - x.min(0)) / 2
                err = np.max(abs((last @ mat + shift).min(0) - b.min(0)))
                options.append((err, mat, shift))
    err, mat, shift = min(options, key=lambda t: t[0])
    assert err < 0.05, ("single global datum", err, mat, shift)
    return {name: (v @ mat + shift, f) for name, (v, f) in ref.items()}, np.linalg.det(
        mat
    )


def closed_solid(mesh):
    v, f = mesh
    body = manifold3d.Mesh64(
        np.array(v, dtype=np.float64, order="C", copy=True),
        np.array(f, dtype=np.uint64, order="C", copy=True),
    )
    body.merge()
    solid = manifold3d.Manifold(body)
    assert solid.status() == manifold3d.Error.NoError, solid.status()
    if solid.volume() < 0:
        body = manifold3d.Mesh64(
            np.array(v, dtype=np.float64, order="C", copy=True),
            np.array(f[:, ::-1], dtype=np.uint64, order="C", copy=True),
        )
        body.merge()
        solid = manifold3d.Manifold(body)
    return solid


def section(mesh, depth):
    result = Polygon()
    for loop in closed_solid(mesh).slice(depth).to_polygons():
        result = result.symmetric_difference(Polygon(loop).buffer(0))
    return result


def check_case(folder, ref, cli, express):
    model = ifcopenshell.open(folder / "stair.ifc")
    if express:
        log = json_logger()
        validate(model, log, express_rules=True)
        assert not log.statements, log.statements[:2]
    metrics = verify_ifcx(folder / "stair.ifcx", settings, cli)
    layer = json.loads((folder / "stair.ifcx").read_text(encoding="utf-8"))
    ifcx = {
        node["attributes"]["openaec::ifc4::element"]["globalId"]: (
            np.array(m["points"]) * 1000,
            np.array(m["faceVertexIndices"]).reshape(-1, 3),
        )
        for node in layer["data"]
        if (m := node["attributes"].get("usd::usdgeom::mesh"))
    }
    bodies = [
        (p, read_mesh(p))
        for p in model.by_type("IfcProduct")
        if getattr(p, "Representation", None)
    ]
    boards = sorted(
        [
            mesh
            for p, mesh in bodies
            if abs(np.ptp(mesh[0][:, 2]) - 38) < 0.02
            and top_outline(*mesh).area > 40000
        ],
        key=lambda m: m[0][:, 2].max(),
    )
    assert len(boards) == 16, [(p.Name, np.ptp(v, axis=0)) for p, (v, f) in bodies]
    expected, det = register(ref, boards)
    exchange = {id(mesh): ifcx[p.GlobalId] for p, mesh in bodies}
    materials = {}
    for n, mesh in enumerate(boards, 1):
        target = expected[f"Trede {n}"]
        p = top_outline(*target)
        for candidate in (mesh, exchange[id(mesh)]):
            cv, cf = candidate
            bottom = (
                p
                if n < 16
                else difference(
                    set_precision(p, 0.001),
                    set_precision(top_outline(*expected["Stootbord 16"]), 0.001),
                    grid_size=0.001,
                )
            )
            for outline, reference in (
                (top_outline(cv, cf), p),
                (top_outline(cv * [1, 1, -1], cf), bottom),
                (section(candidate, (cv[:, 2].min() + cv[:, 2].max()) / 2), p),
            ):
                assert reference.buffer(0.025).covers(outline) and outline.buffer(
                    0.025
                ).covers(reference), (
                    folder,
                    n,
                    reference.boundary.hausdorff_distance(outline.boundary),
                )
        np.testing.assert_allclose(
            mesh[0][:, 2].min(), target[0][:, 2].min(), atol=0.02
        )
        if n < 16:
            materials[n] = check_tread_nc(folder / f"TD{n:02}", p)
    contacts = check_beams(folder, expected, bodies, boards, materials, exchange)
    check_welstuk(folder, expected)
    closure = next(mesh for p, mesh in bodies if p.Name == "Houten stootbord")
    actual = top_outline(*closure)
    target = top_outline(*expected["Stootbord 16"])
    assert target.boundary.hausdorff_distance(actual.boundary) < 0.025
    np.testing.assert_allclose(
        closure[0][:, 2].min(), expected["Stootbord 16"][0][:, 2].min(), atol=0.02
    )
    sb = json.loads((folder / "SB16.cam.json").read_text())["stock"]
    np.testing.assert_allclose(
        [sb["height"], sb["thickness"], sb["length"]],
        [192, 13, max(np.ptp(closure[0], axis=0))],
        atol=0.025,
    )
    clashes = check_assembly([(p.Name, mesh) for p, mesh in bodies])
    clashes_x = check_assembly([(p.Name, exchange[id(mesh)]) for p, mesh in bodies])
    return det, (*metrics, contacts, max(clashes, clashes_x))


def check_assembly(parts):
    solids = {}
    for name, mesh in parts:
        try:
            solids[name] = closed_solid(mesh)
        except AssertionError as e:
            raise AssertionError((name, str(e))) from e
    worst = 0.0
    for (name, a), (other, b) in combinations(solids.items(), 2):
        ab, bb = a.bounding_box(), b.bounding_box()
        if any(min(ab[i + 3], bb[i + 3]) - max(ab[i], bb[i]) <= 0 for i in range(3)):
            continue
        clash = abs((a ^ b).volume())
        assert clash < 5, (name, other, "overlap mm3", clash)
        worst = max(worst, clash)
    return worst


def check_tread_nc(base, target):
    job = json.loads(base.with_suffix(".cam.json").read_text(encoding="utf-8"))
    program = base.with_suffix(".ngc").read_text(encoding="utf-8")
    frame = job["boardFrame"]
    axes = [[frame[axis][k] for k in "xy"] for axis in ("xAxis", "yAxis")]
    origin = np.array([frame["origin"][k] for k in "xy"])
    read = workshop["read_contour"](base.with_suffix(".dxf"), "OSS-TREAD")
    dxf = Polygon(np.array(read.exterior.coords) @ axes + origin)
    assert target.boundary.hausdorff_distance(dxf.boundary) < 0.025, (base, "DXF")
    return cut_profile(program, job, target, base)


def cut_profile(program, job, target, base):
    frame = job["boardFrame"]
    axes = np.array([[frame[k][a] for a in "xy"] for k in ("xAxis", "yAxis")])
    origin = np.array([frame["origin"][a] for a in "xy"])
    offset = np.array([job["offset"][a] for a in "xy"])
    program = expand(program)
    paths = workshop["read_depth_passes"](program)
    assert min(z for z, _ in paths) < -38 and all(p == paths[0][1] for z, p in paths), (
        base
    )
    trace = (np.array(paths[0][1]) - offset) @ axes + origin
    radius = job["parameters"]["toolDiameter"] / 2
    assert np.linalg.norm(trace[-1] - trace[0]) < 0.001, base
    swept = LineString(trace).buffer(radius, quad_segs=96)
    # The remaining interior component reconstructs the physical tread.
    material = max(
        [
            Polygon(r)
            for poly in getattr(swept, "geoms", [swept])
            for r in poly.interiors
        ],
        key=lambda p: p.area,
    )
    reliefs = unary_union(
        [Polygon()]
        + [
            __import__("shapely")
            .geometry.Point(
                (np.array([r["center"][k] for k in "xy"]) - offset) @ axes + origin
            )
            .buffer(radius + 0.025)
            for r in job.get("reliefs", [])
        ]
    )
    assert material.difference(target.buffer(0.05)).area < 0.02, (
        base,
        "remaining stock",
        material.difference(target.buffer(0.05)).area,
    )
    assert target.difference(material.buffer(0.05)).difference(reliefs).area < 0.02, (
        base,
        "overcut",
    )
    return material


def check_welstuk(folder, expected):
    job = json.loads((folder / "Welstuk.cam.json").read_text())
    cap = top_outline(*expected["Trede 16"])
    riser = top_outline(*expected["Stootbord 16"])
    top = job["profile"]
    profile = cut_profile(
        (folder / "Welstuk-boven.ngc").read_text(),
        top,
        cap,
        folder / "Welstuk-boven.ngc",
    )
    underside = job["undersideFrame"]
    axes = np.array(
        [[underside[k][a] for a in "xyz"] for k in ("xAxis", "yAxis", "zAxis")]
    )
    origin = np.array([underside["origin"][a] for a in "xyz"])
    np.testing.assert_allclose(axes[2], [0, 0, -1], atol=1e-6)
    assert abs(np.linalg.det(axes) - 1) < 0.00001
    low = expected["Trede 16"][0][:, 2].min()
    high = expected["Stootbord 16"][0][:, 2].max()
    assert abs(low - origin[2]) < 0.02 and abs(high - low - 7) < 0.02
    program = expand((folder / "Welstuk-onder.ngc").read_text())
    paths = workshop["read_depth_passes"](program)
    assert abs(min(z for z, path in paths) + 7) < 0.001
    radius = float(re.search(r"end mill D([\d.]+)", program)[1]) / 2
    final = [
        (np.array(path) @ axes[:2, :2]) + origin[:2] for z, path in paths if z < -6.99
    ]
    removed = unary_union([LineString(p).buffer(radius, quad_segs=96) for p in final])
    assert riser.difference(removed.buffer(0.025)).area < 0.02, (
        folder,
        "uncut groove",
        riser.difference(removed.buffer(0.025)).area,
    )
    nominal = difference(
        set_precision(cap, 0.001), set_precision(riser, 0.001), grid_size=0.001
    )
    relief = unary_union(
        [Point(xy).buffer(1.6 * radius) for xy in riser.simplify(0.01).exterior.coords]
    )
    lost = (
        nominal.difference(profile.difference(removed).buffer(0.05))
        .difference(relief)
        .area
    )
    assert lost < 0.05, (folder, "underside gouge", lost)
    return len(paths)


def tread_section(plan, bottom, top, frame, depth):
    origin, axes = frame
    normal = axes[2, :2]
    assert abs(np.linalg.norm(normal) - 1) < 1e-6
    parallel = np.array([-normal[1], normal[0]])
    centre = origin[:2] + normal * depth
    segment = plan.intersection(
        LineString((centre - 100000 * parallel, centre + 100000 * parallel))
    )
    result = []
    for edge in getattr(segment, "geoms", [segment]):
        if edge.geom_type != "LineString" or edge.length < 0.001:
            continue
        a, b = edge.coords[0], edge.coords[-1]
        v = np.array([[*a, bottom], [*b, bottom], [*b, top], [*a, top]])
        result.append(Polygon(((v - origin) @ axes.T)[:, :2]))
    return unary_union(result)


def check_beams(folder, expected, bodies, boards, materials, exchange):
    source_beams = {n: m for n, m in expected.items() if n.startswith("Boom ")}
    exported = {
        p.Name: m for p, m in bodies if p.is_a("IfcMember") and "-WG-" in str(p.Name)
    }
    assert len(exported) == len(source_beams)
    results = [
        check_beam(path, source_beams, exported, boards, materials, exchange)
        for path in sorted(folder.glob("WG*.cam.json"))
    ]
    assert sorted(name for name, count, solid in results) == sorted(source_beams)
    if len(results) > 1:
        (n, a), (m, b) = [
            (name, solid) for name, count, solid in results if "Rechts" in name
        ]
        intersection = abs((a ^ b).volume())
        assert intersection < 5, (folder, "CNC outer corner mm3", n, m, intersection)
        # Closing either shoulder by 0.05 mm must generate a measurable
        # bearing area. A detached or over-short plate would pass a clash test.
        for axis in (0, 1):
            shifts = [np.eye(3)[axis] * sign * 0.05 for sign in (-1, 1)]
            bearing = (
                max(abs((a ^ b.translate(shift)).volume()) for shift in shifts) / 0.05
            )
            assert bearing > 20, (folder, "CNC outer-corner bearing mm2", axis, bearing)
    return sum(count for name, count, solid in results)


def milled_solid(machined, depth_limits, origin, axes):
    parts = []
    for low, high in pairwise(depth_limits):
        result = machined((low + high) / 2)
        paths = []
        for p in getattr(result, "geoms", [result]):
            if p.geom_type != "Polygon" or p.area < 0.0001:
                continue
            paths.append(np.array(p.exterior.coords)[:-1])
            paths.extend(np.array(r.coords)[:-1] for r in p.interiors)
        section = manifold3d.CrossSection(paths, manifold3d.FillRule.EvenOdd)
        if not section.is_empty():
            parts.append(section.extrude(high - low).translate((0, 0, low)))
    return manifold3d.Manifold.batch_boolean(parts, manifold3d.OpType.Add).transform(
        np.column_stack((axes.T, origin))
    )


def check_beam(path, source_beams, exported, boards, materials, exchange):
    contacts = 0
    job = json.loads(path.read_text(encoding="utf-8"))
    frame = job["part"]["frame"]
    origin = np.array([frame["origin"][k] for k in "xyz"])
    axes = np.array([[frame[a][k] for k in "xyz"] for a in ("xAxis", "yAxis", "zAxis")])
    np.testing.assert_allclose(np.linalg.det(axes), 1, atol=0.00001)
    board = workshop["read_contour"](
        path.with_name(path.name.replace(".cam.json", ".dxf")),
        "OSS-WANG-EINDCONTOUR",
    )

    def local(mesh):
        return ((mesh[0] - origin) @ axes.T, mesh[1])

    def error(mesh):
        v, f = local(mesh)
        return max(
            abs(v[:, 2].max()),
            abs(v[:, 2].min() + 38),
            board.boundary.hausdorff_distance(
                workshop["silhouette"]((v, f), (0, 1)).boundary
            ),
        )

    name = min(source_beams, key=lambda n: error(source_beams[n]))
    beam = exported[job["part"]["id"]]
    assert error(source_beams[name]) < 0.04, (
        path,
        name,
        error(source_beams[name]),
        error(beam),
    )
    local_beam = local(beam)
    local_ifcx = local(exchange[id(beam)])
    program = expand(
        path.with_name(path.name.replace(".cam.json", ".ngc")).read_text(
            encoding="utf-8"
        )
    )
    before, after = program.split("(Outside profile)", 1)
    profiles = workshop["read_depth_passes"](after)
    assert min(z for z, p in profiles) < -38 and all(
        p == profiles[0][1] for z, p in profiles
    ), path
    radius = float(re.search(r"Centre-cut tool D([\d.]+)", program)[1]) / 2
    cut_board = Polygon(profiles[0][1]).buffer(-radius, quad_segs=96)
    slots = workshop["read_depth_passes"](before)
    slot_depths = {}
    for z, path_points in slots:
        key = tuple(path_points)
        slot_depths[key] = min(z, slot_depths.get(key, 0))

    @cache
    def machined(depth):
        cuts = [p for p, z in slot_depths.items() if z < depth]
        return cut_board.difference(
            unary_union([LineString(p).buffer(radius, quad_segs=96) for p in cuts])
        )

    @cache
    def bim(depth):
        return section(local_beam, depth)

    for depth in (-0.05, -6, -11.95, -12.05):
        bi = bim(depth)
        bx = section(local_ifcx, depth)
        assert bi.buffer(0.025).covers(bx) and bx.buffer(0.025).covers(bi), (
            path,
            depth,
            "IFCX section",
            bi.area,
            bx.area,
            bi.bounds,
            bx.bounds,
            bi.difference(bx.buffer(0.025)).area,
            bx.difference(bi.buffer(0.025)).area,
        )
    for n, mesh in enumerate(boards[:15], 1):
        plan = top_outline(*mesh)
        low, high = mesh[0][:, 2].min(), mesh[0][:, 2].max()

        def tongue(p, d, low=low, high=high):
            return tread_section(p, low, high, (origin, axes), d).intersection(board)

        if tongue(plan, -0.05).area < 0.1:
            continue
        contacts += 1
        for d in (-0.05, -6, -11.95):
            original = tongue(plan, d)
            physical = tongue(materials[n], d)
            assert original.area > 0.1, (name, n, d)
            for test, part, host in (
                ("IFC", original, bim(d)),
                ("NC", physical, machined(d)),
            ):
                clash = part.intersection(host.buffer(-0.05)).area
                assert clash < 0.02, (
                    path,
                    name,
                    n,
                    d,
                    test,
                    "collision mm2",
                    clash,
                )
        seat = tongue(plan, -11.95)
        assert tongue(plan, -12.05).area < 0.05, (
            name,
            n,
            "tread exceeds house depth",
        )
        for test, host in (("IFC", bim(-12.05)), ("NC", machined(-12.05))):
            unsupported = seat.difference(host.buffer(0.05)).area
            assert unsupported < 0.05, (
                path,
                name,
                n,
                test,
                "unsupported mm2",
                unsupported,
            )
    depths = sorted({-38.0, 0.0, *(max(z, -38.0) for z in slot_depths.values())})
    solid = milled_solid(machined, depths, origin, axes) if "Rechts" in name else None
    return name, contacts, solid


def expand(program):
    blocks = dict(
        re.findall(
            r"^(o\d+) sub\s*\n(.*?)^\1 endsub\s*$", program, re.MULTILINE | re.DOTALL
        )
    )
    program = re.sub(
        r"^o(\d+) sub\s*\n.*?^o\1 endsub\s*$",
        "",
        program,
        flags=re.MULTILINE | re.DOTALL,
    )
    return re.sub(r"^(o\d+) call$", lambda m: blocks[m[1]], program, flags=re.MULTILINE)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("exports", type=Path)
    parser.add_argument("--ifcx-cli", type=Path)
    parser.add_argument("--express", action="store_true")
    parser.add_argument("--code")
    args = parser.parse_args()
    for row in json.loads(survey["TARGET"].read_text()):
        code = row["code"]
        if args.code and code != args.code:
            continue
        assert survey["measure"](args.sources, code) == row
        refs = source_parts(args.sources / (code + ".zip"))
        signs = []
        for hand in ("left", "right"):
            sign, metrics = check_case(
                args.exports / code / hand, refs, args.ifcx_cli, args.express
            )
            signs.append(sign)
            print(code, hand, metrics, flush=True)
        assert signs[0] * signs[1] < 0, (code, signs)
