"""Project the stair mesh in Evolood's licensed GLB. Usage: uv run --with trimesh --with shapely evolood.py model.glb output.svg"""

import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

import numpy as np
import trimesh
from shapely import Polygon, union_all


def tread_outlines(path):
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != "d225fe10b59ea95c515538a0f6d87e137a52251e92337a2bbe98cd0c7e2ece8e":
        raise ValueError("Dit bestand komt niet overeen met het gepubliceerde bronmodel.")
    scene = trimesh.load_scene(path)
    # This particular model groups tread skins separately from the surrounding building.
    transform, mesh_id = scene.graph["Material2_4"]
    mesh = scene.geometry[mesh_id].copy()
    mesh.apply_transform(transform)
    levels = defaultdict(list)
    for triangle in mesh.triangles:
        if np.ptp(triangle[:, 1]) > 0.001:
            continue
        polygon = Polygon(triangle[:, [0, 2]].round(4))
        if polygon.area > 0.005:
            levels[round(float(triangle[:, 1].mean()), 3)].append(polygon)
    shapes = [union_all(polygons, grid_size=0.005) for _, polygons in sorted(levels.items())]
    # The export includes coincident front/back triangles on top and bottom of each board.
    if len(shapes) != 32 or any(not low.equals(high) for low, high in zip(shapes[::2], shapes[1::2])):
        raise ValueError("De boven- en ondercontouren komen niet overeen.")
    return shapes[1::2]


def normalize(shapes):
    x0, y0, x1, y1 = union_all(shapes).bounds
    length = max(x1 - x0, y1 - y0)
    return [
        [
            [[round((x - x0) / length, 7), round((y - y0) / length, 7)] for x, y in ring.coords]
            for ring in [shape.exterior, *shape.interiors]
        ]
        for shape in shapes
    ]


def draw(polygons, destination):
    svg = ET.Element("svg", xmlns="http://www.w3.org/2000/svg", viewBox="0 0 520 560")
    ET.SubElement(svg, "title").text = "Colle degli Ulivi · orthogonale projectie van zestien tredeplaten"
    ET.SubElement(svg, "rect", width="520", height="560", fill="white")
    for index, rings in enumerate(polygons):
        paths = []
        for ring in rings:
            coords = [f"{50 + 440*x:.3f},{24 + 440*y:.3f}" for x, y in ring]
            paths.append("M" + " L".join(coords) + " Z")
        tint = f"#{235 - index:02x}{219 - index:02x}{187 - index:02x}"
        ET.SubElement(svg, "path", {
            "d": " ".join(paths), "fill": tint,
            "stroke": "#3b3024", "stroke-width": "1.1", "fill-rule": "evenodd",
        })
    for y, line in [
        (493, "Colle degli Ulivi · loodrecht bovenaanzicht van de tredeplaten"),
        (515, "Bronmodel © Evolood Timber Engineering, CC BY 4.0."),
        (535, "Projectie door Open Stair Studio. Zonder bouwkundige schaal."),
    ]:
        ET.SubElement(svg, "text", {
            "x": "22", "y": str(y), "font-family": "sans-serif", "font-size": "13", "fill": "#202020",
        }).text = line
    ET.ElementTree(svg).write(destination, encoding="utf-8", xml_declaration=True)


if __name__ == "__main__":
    outlines = normalize(tread_outlines(Path(sys.argv[1])))
    draw(outlines, Path(sys.argv[2]))
    print(json.dumps(outlines))
