"""Meet de tredevlakken en totale buitenmaat van de zeven houten De Vries IFC's.

Gebruik: uv run --with ifcopenshell --with shapely python meet-praktijkplattegronden.py BRONMAP
BRONMAP bevat de uitgepakte linkse IFC's (*-L.IFC of *_L.ifc).
"""
import argparse
import hashlib
import json
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom as geom
from ifcopenshell.util.shape import get_faces, get_vertices
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union


def inspect(path):
    model = ifcopenshell.open(str(path))
    options = geom.settings()
    options.set("use-world-coords", True)
    bounds, stairs, straight_parts = [], [], []
    for product in model.by_type("IfcBuildingElementPart"):
        body = geom.create_shape(options, product)
        vertices = get_vertices(body.geometry) * 1000
        bounds.extend([vertices.min(axis=0), vertices.max(axis=0)])
        if path.name.lower().startswith("steektrap"):
            straight_parts.append(vertices)
        if abs(np.ptp(vertices[:, 2])-38) > .01:
            continue
        top = vertices[:, 2].max()
        triangles = vertices[get_faces(body.geometry)]
        face = unary_union([Polygon(tri[:, :2]) for tri in triangles if np.max(abs(tri[:, 2]-top)) < .01])
        if face.geom_type != "Polygon" or face.interiors:
            raise ValueError(f"Onverwachte bovencontour bij {product.GlobalId}")
        stairs.append({"z": round(top, 2), "xy": np.round(face.exterior.coords[:-1], 2).tolist()})
    if len(stairs) != 16 or not bounds:
        raise ValueError(f"Verwacht 15 tredebladen en een welstuk in {path}")
    result = {"bestand": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
              "buitenmaat": np.ptp(bounds, axis=0).round(2).tolist(), "bladen": sorted(stairs, key=lambda p: p["z"])}
    if straight_parts:
        nose = max(p[0] for p in result["bladen"][0]["xy"])
        middle = (np.max(bounds, axis=0)[1]+np.min(bounds, axis=0)[1])/2
        floor = np.min(bounds, axis=0)[2]
        result["onderdelen"] = []
        for vertices in straight_parts:
            xyz = np.column_stack([nose-vertices[:, 0], vertices[:, 1]-middle, vertices[:, 2]-floor])
            part = {"min": xyz.min(axis=0).round(3).tolist(), "max": xyz.max(axis=0).round(3).tolist()}
            if np.ptp(xyz[:, 2]) > 2500:
                part["wangprofiel"] = np.unique(xyz[:, [0, 2]].round(3), axis=0).tolist()
            result["onderdelen"].append(part)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("map", type=Path)
    args = parser.parse_args()
    files = sorted(p for p in args.map.rglob("*") if p.suffix.lower() == ".ifc" and p.stem.lower().endswith(("-l", "_l")))
    measurements = [inspect(p) for p in files]
    if len(measurements) != 7:
        raise ValueError("Verwacht de zeven houten De Vries-catalogusmodellen (linkse uitvoering).")
    Path(__file__).with_name("praktijkplattegronden.json").write_text(
        json.dumps(measurements, ensure_ascii=False, indent=1)+"\n", encoding="utf-8")
