"""Measure the seven quarter-turn stairs published by AA Trappen.

uv run --python 3.12 --with ifcopenshell --with shapely python research/planatlas/wood/measure-aa-quarters.py CACHE
With --write, refresh the small comparison dataset used in the design panel.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.request import urlopen
from zipfile import ZipFile

import ifcopenshell
import ifcopenshell.geom
from ifcopenshell.util.shape import get_faces, get_vertices
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union

MODELS = ['AA-BK-2418','AA-BK-3012','AA-BK-3110','AA-BK-3210','AA-OK-3010','AA-OK-3110','AA-OK-3210']
TARGET = Path(__file__).resolve().parents[3] / 'src' / 'aa-quarter-plans.json'


def measure(folder, code):
    url = f'https://aatrappen.nl/wp-content/uploads/2022/12/{code}.zip'
    archive = folder / (code+'.zip')
    if not archive.exists():
        with urlopen(url, timeout=25) as response:
            archive.write_bytes(response.read())
    with ZipFile(archive) as files:
        payload = files.read(code+'.ifc')
    model = ifcopenshell.file.from_string(payload.decode('latin1'))
    upper = '-BK-' in code
    settings = ifcopenshell.geom.settings()
    settings.set('use-world-coords', True)
    wangs, treads, risers = {}, {}, []
    for part in model.by_type('IfcBuildingElementPart'):
        name = part.Name
        if not name.startswith(('Boom ', 'Trede ', 'Stootbord ')):
            continue
        shape = ifcopenshell.geom.create_shape(settings, part)
        raw = get_vertices(shape.geometry)*1000
        xy = -raw[:,:2] if upper else np.column_stack((raw[:,1],-raw[:,0]))
        if name.startswith('Boom '):
            wangs[name] = xy
        elif name.startswith('Stootbord '):
            risers.append(name)
        else:
            faces = get_faces(shape.geometry)
            top = raw[:,2].max()
            outline = unary_union([Polygon(xy[f]) for f in faces if np.all(abs(raw[f,2]-top)<.001)]).simplify(.001)
            assert outline.geom_type=='Polygon' and not outline.interiors
            treads[int(re.search(r'\d+', name)[0])] = (np.array(outline.exterior.coords[:-1]), top)
    assert set(treads)==set(range(1,17)) and len(wangs) in (3,4) and risers==['Stootbord 16']
    plan = np.vstack([*wangs.values(),*(p for p,_ in treads.values())])
    datum = plan.min(axis=0)
    nos = [treads[i][0] for i in range(1,16)]
    sloping = []
    for i,p in enumerate(nos,1):
        d = np.abs(np.roll(p,-1,axis=0)-p)
        if ((d.min(axis=1)>1) & (np.linalg.norm(d,axis=1)>100)).any():
            sloping.append(i)
    # At the straight flight, measure the physical overlap projected into
    # the outside stringer at the same station as the rectangular tread.
    straight = nos[0 if upper else -1]
    axis = 1 if upper else 0
    wang = wangs['Boom 1 Rechts' if upper else 'Boom 2 Rechts']
    overlap = wang[:,axis].max()-straight[:,axis].min() if upper else straight[:,axis].max()-wang[:,axis].min()
    assert 0 < overlap < np.ptp(wang[:,axis])
    return dict(code=code,url=url,sha256=sha256(payload).hexdigest(),turn='upper' if upper else 'lower',
                size=np.ptp(plan,axis=0).round(2).tolist(),rise=round(treads[2][1]-treads[1][1],3),
                width=float(round(np.ptp(straight[:,axis]),3)),overlap=round(overlap,3),
                diagonal=sloping,stringers=len(wangs),risers=len(risers),outlines=[(p-datum).round(2).tolist() for p in nos])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    args.cache.mkdir(parents=True,exist_ok=True)
    rows=[measure(args.cache,code) for code in MODELS]
    if args.write:
        TARGET.write_text(json.dumps(rows,indent=None,separators=(',',':')).replace('},{','},\n{')+'\n',encoding='utf8')
    else:
        assert rows==json.loads(TARGET.read_text(encoding='utf8'))
    for r in rows:
        print(r['code'],r['size'],r['rise'],r['width'],r['overlap'],r['diagonal'])
