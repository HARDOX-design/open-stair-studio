"""Extract the four finished cheek profiles from each closed De Vries quarter stair.

uv run --python 3.12 --with ifcopenshell --with shapely python scripts/measure-single-quarter-stringers.py SUPPLIER_DIRECTORY
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import numpy as np
from ifcopenshell.util.shape import get_vertices, get_faces
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union


SOURCE = {
    "upper": ("Bovenkwart-Dicht-2100x2100x1000x1000_L.ifc", "6522649f1d233b44d077c19fd6188aef7246d82526415adf97e6d2461b7470eb"),
    "lower": ("Onderkwart-Dicht-2200x2000x1000x1000_L.ifc", "78b53bc49982023c3a75e4604a9f811e77907ec12d09692b38fdbafe686b2a6b"),
}
OUTPUT = Path(__file__).resolve().parents[1] / "src" / "single-quarter-sections.js"


def arrises(points, faces, axis, inside):
    across = 1-axis
    face = unary_union([
        Polygon(points[triangle][:, [axis, 2]]) for triangle in faces
        if max(abs(points[triangle, across]-inside)) < .001
    ]).simplify(.00001)
    assert face.geom_type == "Polygon" and not face.interiors
    x0, z0, x1, z1 = face.bounds
    lines = {"upper": [], "lower": []}
    for x, z in face.exterior.coords[:-1]:
        section = face.intersection(LineString([(x, z0-1), (x, z1+1)]))
        lo, hi = section.bounds[1::2]
        assert min(abs(lo-z), abs(hi-z)) < .001
        lines["upper" if abs(hi-z)<.001 else "lower"].append([round(x,6), round(z,6)])
    return {key:sorted(edge) for key,edge in lines.items()}


def measure(path, variant):
    assert sha256(path.read_bytes()).hexdigest() == SOURCE[variant][1]
    settings=ifcopenshell.geom.settings()
    settings.set("use-world-coords",True)
    parts=[]
    model=ifcopenshell.open(path)
    for part in model.by_type("IfcBuildingElementPart"):
        shape=ifcopenshell.geom.create_shape(settings,part)
        parts.append((get_vertices(shape.geometry)*1000,get_faces(shape.geometry)))
    cloud=np.vstack([p for p,_ in parts])
    low,high = cloud.min(axis=0),cloud.max(axis=0)
    records=[]
    for v,f in parts:
        coords = [high[0]-v[:,0],high[1]-v[:,1]] if variant=="upper" else [v[:,1]-low[1],high[0]-v[:,0]]
        records.append((np.column_stack([*coords,v[:,2]-low[2]]),f))
    treads = sorted((v[:,2].max(),v) for v,_ in records if abs(np.ptp(v[:,2])-38)<.001 and v[:,2].max()<2999)
    assert len(treads)==15
    result={}
    for v,f in records:
        extent=np.ptp(v,axis=0)
        if extent[2]<300 or max(extent[:2])<500: continue
        axis=int(extent[1]>extent[0])
        across=1-axis
        outer = v[:,across].mean()<100 if axis==0 else v[:,across].mean()>1500
        side = "outer" if outer else "inner"
        role=side+("-entry" if axis==0 else "-exit")
        inside=(max if outer==(axis==0) else min)(v[:,across])
        section=arrises(v,f,axis,inside)
        s0, s1 = section["upper"][0][0],section["upper"][-1][0]
        noses=[]
        for index,(_,tread) in enumerate(treads,1):
            cheek=tread[abs(tread[:,across]-inside)<.001,axis]
            if len(cheek) and s0+.01 < min(cheek) < s1-.01:
                noses.append([index,round(min(cheek),6)])
        result[role]={**section,"noses":noses}
    assert set(result)=={"outer-entry","outer-exit","inner-entry","inner-exit"}
    return result


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--output",type=Path,default=OUTPUT)
    args=parser.parse_args()
    lines=["// De Vries inside-face arrises and tread stations, in ascending run coordinates (mm).",
           "// Regenerate with scripts/measure-single-quarter-stringers.py.","export const quarterStringerSections = {"]
    for kind,(name,_) in SOURCE.items():
        sections=measure(args.directory/name,kind)
        lines.append(f"  {kind}: {{")
        for role in ("outer-entry","outer-exit","inner-entry","inner-exit"):
            lines.append(f"    '{role}': {{")
            for label,coords in sections[role].items():
                lines.append("      "+label+": [")
                for i in range(0,len(coords),4):
                    lines.append("        "+json.dumps(coords[i:i+4],separators=(',',':'))[1:-1]+",")
                lines.append("      ],")
            lines.append("    },")
        lines.append("  },")
    args.output.write_text("\n".join([*lines,"};",""]),encoding="utf8")
