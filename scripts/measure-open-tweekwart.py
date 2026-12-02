"""Measure the fifteen open tread outlines and both newels in the original De Vries IFC.

uv run --python 3.12 --with ifcopenshell --with numpy --with shapely python scripts/measure-open-tweekwart.py <manufacturer.ifc>
Append --write-fixture to update the test measurements from the identified source.
"""
import argparse
import hashlib
import json
from pathlib import Path
from runpy import run_path
import subprocess

import numpy as np
from shapely.geometry import Polygon


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "scripts/testdata/devries-open-tweekwart-contours.json"
SOURCE_SHA = "cc2f4875b230895e63cec6645a904329fb372628570ba7561b0036395f6f94be"
SOURCE_URL = "https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Tweekwart-Open-3160x1000-IFC.zip"


def measure(reference):
    if hashlib.sha256(reference.read_bytes()).hexdigest() != SOURCE_SHA:
        raise ValueError("Dit is niet het oorspronkelijke linkse open tweekwartmodel van De Vries.")
    survey = run_path(ROOT / "scripts/measure-newel-tweekwart.py")
    meshes = list(survey["measurement"]["meshes"](reference))
    cloud = np.vstack([vertices for vertices, _, _ in meshes])
    lo, hi = cloud.min(axis=0), cloud.max(axis=0)
    treads, newels = [], []
    for vertices, faces, kind in meshes:
        if kind != "IfcBuildingElementPart":
            continue
        v = np.column_stack((vertices[:, 1]-lo[1], hi[0]-vertices[:, 0], vertices[:, 2]-lo[2]))
        extent = np.ptp(v, axis=0)
        if abs(extent[2]-38) < .005:
            polygon = survey["outline"](v, faces)
            if polygon.geom_type != "Polygon" or polygon.interiors or not polygon.is_valid:
                raise ValueError("Ongeldige of onderbroken contour in bronmodel")
            coordinates = np.round(polygon.exterior.coords[:-1], 6).tolist()
            treads.append((float(v[:, 2].max()), coordinates))
        elif np.allclose(extent[:2], [66,114], atol=.001, rtol=0):
            newels.append({"min":v.min(axis=0).round(6).tolist(), "max":v.max(axis=0).round(6).tolist()})
    treads.sort(key=lambda row: row[0])
    newels.sort(key=lambda row: row["min"][1])
    assert len(treads) == 16 and len(newels) == 2
    return {"sha256":SOURCE_SHA, "source":SOURCE_URL, "units":"mm",
            "coordinateSystem":"X = world Y - 15.628 mm, Y = 3150 mm - world X, Z = world Z + 2900 mm (links)",
            "bounds":(hi-lo)[[1,0,2]].round(6).tolist(), "newels":newels,
            "treads":[xy for _, xy in treads[:-1]], "floorNosing":treads[-1][1]}


def studio(hand):
    source = """
import fs from 'node:fs';
import {readProject} from './src/project.js';
import {generateStairGeometry} from './src/stair.js';
const stair=readProject(JSON.parse(fs.readFileSync('examples/open-tweekwart-praktijk.oss.json'))).stair;
const g=generateStairGeometry({...stair,turnDirection:process.argv[1]});
console.log(JSON.stringify(g.treads.map(t=>t.points.map(p=>[p.x,Math.abs(p.y)]))));
"""
    data = subprocess.check_output(["node", "--input-type=module", "-e", source, hand], cwd=ROOT, text=True)
    return [Polygon(points) for points in json.loads(data)]


def save_fixture(data):
    # Keep each measured polygon on one readable row in the repository.
    header = {k:v for k,v in data.items() if k not in ("treads","floorNosing")}
    lines = json.dumps(header, ensure_ascii=False, indent=2).splitlines()[:-1]
    lines[-1] += ","
    lines += ['  "treads": [', ",\n".join("    "+json.dumps(p) for p in data["treads"]), '  ],',
              '  "floorNosing": '+json.dumps(data["floorNosing"]), "}"]
    FIXTURE.write_text("\n".join(lines)+"\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("--write-fixture", action="store_true")
    args = parser.parse_args()
    observed = measure(args.reference)
    if args.write_fixture:
        save_fixture(observed)
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert fixture["sha256"] == SOURCE_SHA and fixture["bounds"] == observed["bounds"]
    assert fixture["newels"] == observed["newels"]
    refs = [Polygon(poly) for poly in observed["treads"]]
    for a,b in zip(refs,fixture["treads"], strict=True):
        assert a.boundary.hausdorff_distance(Polygon(b).boundary) < .00001
    for hand in ["left","right"]:
        model = studio(hand)
        assert len(model) == 15 and all(p.is_valid and p.area > 0 for p in model)
        distances = [p.boundary.hausdorff_distance(q.boundary) for p,q in zip(model,refs,strict=True)]
        assert max(distances) < .001, (hand,distances)
        print(f"{hand}: TD01 {distances[0]:.6f} mm, maximaal TD01–TD15 {max(distances):.6f} mm")


if __name__ == "__main__":
    main()
