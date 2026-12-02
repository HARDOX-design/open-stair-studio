"""Measure the non-tread timber and the registration of the AA quarter flights.

uv run --no-project --python 3.12 --with ifcopenshell --with shapely python research/planatlas/wood/measure-aa-quarter-stock.py CACHE [--write]
"""
import argparse
import json
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

import ifcopenshell
import ifcopenshell.geom
from ifcopenshell.util.shape import get_vertices
import numpy as np


ROOT = Path(__file__).resolve().parents[3]
TARGET = ROOT / "src/aa-quarter-stock.json"


def survey(folder, plan):
    code=plan["code"]
    with ZipFile(folder / (code+".zip")) as archive:
        data=archive.read(code+".ifc")
    assert sha256(data).hexdigest()==plan["sha256"]
    model=ifcopenshell.file.from_string(data.decode("latin-1"))
    settings=ifcopenshell.geom.settings()
    settings.set("use-world-coords",True)
    products={}
    for part in model.by_type("IfcBuildingElementPart"):
        key=part.Name
        if key not in ["A","B","C"] and not key.startswith(("Boom ","Trede ","Stootbord ")):
            continue
        shape=ifcopenshell.geom.create_shape(settings,part)
        pts=get_vertices(shape.geometry)*1000
        pts[:,:2]=-pts[:,:2] if plan["turn"]=="upper" else np.column_stack((pts[:,1],-pts[:,0]))
        products[key]=pts
    origin=np.vstack([v for k,v in products.items() if k not in ["A","B","C"]]).min(axis=0)
    products={k:v-origin for k,v in products.items()}
    def bounds(name):
        p=products[name]
        return np.r_[p.min(axis=0),p.max(axis=0)].round(3).tolist()
    posts={}
    for name in ["A","B","C"]:
        if name not in products: continue
        p=products[name]
        low,high=p[:,2].min(),p[:,2].max()
        ends=p[np.abs(p[:,2]-low)<.001,:2]
        center=ends.mean(axis=0)
        ordered=ends[np.argsort(np.arctan2(ends[:,1]-center[1],ends[:,0]-center[0]))]
        assert len(ordered)==8
        posts[name]=dict(plan=ordered.round(3).tolist(),bottom=round(low,3),top=round(high,3))
    return dict(posts=posts,cap=bounds("Trede 16"),riser=bounds("Stootbord 16"),
                beams={name:bounds(name) for name in sorted(products) if name.startswith("Boom ")})


if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("cache",type=Path)
    ap.add_argument("--write",action="store_true")
    args=ap.parse_args()
    plans=json.loads((ROOT/"src/aa-quarter-plans.json").read_text(encoding="utf-8"))
    stock={plan["code"]:survey(args.cache,plan) for plan in plans}
    if args.write:
        TARGET.write_text(json.dumps(stock,separators=(",",":")).replace('},"AA-','},\n"AA-')+"\n",encoding="utf-8")
    else:
        assert json.loads(TARGET.read_text(encoding="utf-8"))==stock
