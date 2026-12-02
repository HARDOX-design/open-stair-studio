"""Measure the visible inside arrises of the four open De Vries stringers (mm).

uv run --python 3.12 --with ifcopenshell --with shapely python scripts/measure-open-stringers.py supplier.ifc
The generated module contains the two polylines of each plank between shoulders.
"""
import argparse
import hashlib
import json
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import numpy as np
from ifcopenshell.util.shape import get_vertices, get_faces
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

SOURCE_SHA = "cc2f4875b230895e63cec6645a904329fb372628570ba7561b0036395f6f94be"
ROOT = Path(__file__).resolve().parents[1]


def measure(source):
    assert hashlib.sha256(source.read_bytes()).hexdigest() == SOURCE_SHA
    model = ifcopenshell.open(str(source))
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords", True)
    parts = []
    for product in model.by_type("IfcBuildingElementPart"):
        shape = ifcopenshell.geom.create_shape(settings, product)
        parts.append((get_vertices(shape.geometry)*1000, get_faces(shape.geometry)))
    cloud = np.vstack([points for points, _ in parts])
    low, high = cloud.min(axis=0), cloud.max(axis=0)
    result = {}
    for points, indices in parts:
        xyz = np.column_stack((points[:, 1]-low[1], high[0]-points[:, 0], points[:, 2]-low[2]))
        ext = np.ptp(xyz, axis=0)
        if min(ext[:2]) > 38.001 or max(ext[:2]) < 500 or ext[2] < 300:
            continue
        along = int(ext[1] > ext[0])
        across = 1-along
        if along:
            role = "inner" if xyz[:, 0].mean() < 100 else "outer"
        else:
            role = "entry" if xyz[:, 1].mean() < 100 else "exit"
        inside = (max if role in ("inner", "entry") else min)(xyz[:, across])
        triangles = [Polygon(xyz[t][:, [along, 2]]) for t in indices
                     if max(abs(xyz[t, across]-inside)) < .001]
        shape = unary_union(triangles).simplify(.00001)
        assert shape.geom_type == "Polygon" and not shape.interiors
        sx, lowz, ex, highz = shape.bounds
        upper, lower = [], []
        for x, z in shape.exterior.coords[:-1]:
            x = min(ex,max(sx,x))
            section = shape.intersection(LineString([(x,lowz-1),(x,highz+1)]))
            lo, hi = section.bounds[1::2]
            target = upper if abs(hi-z) < .001 else lower
            assert min(abs(hi-z),abs(lo-z)) < .001
            target.append([round(x,6),round(z,6)])
        result[role] = {"upper": sorted(upper), "lower": sorted(lower)}
    assert set(result) == {"entry","outer","exit","inner"}
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("--output", type=Path, default=ROOT/"src"/"open-stringer-sections.js")
    args = cli.parse_args()
    sections = measure(args.source)
    lines = ["// Inside upper and lower saw lines in registered plan station / elevation (mm).",
             "// Measured from the open 3160 x 1000 De Vries IFC. See scripts/measure-open-stringers.py.",
             "export const openStringerSections = {"]
    for name in ("entry","outer","exit","inner"):
        lines.append(f"  {name}: {{")
        for edge, points in sections[name].items():
            chunks = [json.dumps(points[i:i+4],separators=(',',':'))[1:-1] for i in range(0,len(points),4)]
            lines.extend([f"    {edge}: [", ",\n".join("      "+chunk for chunk in chunks), "    ],"])
        lines.append("  },")
    args.output.write_text("\n".join([*lines,"};",""]), encoding="utf8")
