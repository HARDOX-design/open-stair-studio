"""Extract dividing stations from the 16 risers in each original IFC (all lengths in mm).
uv run --with ifcopenshell --with numpy --with shapely python scripts/measure-single-quarters.py SOURCE_FOLDER
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path

import numpy as np
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

ROOT=Path(__file__).resolve().parents[1]
MODELS={
    'upper':('Bovenkwart','6522649f1d233b44d077c19fd6188aef7246d82526415adf97e6d2461b7470eb'),
    'lower':('Onderkwart','78b53bc49982023c3a75e4604a9f811e77907ec12d09692b38fdbafe686b2a6b'),
}
def measure(model, source):
    assert sha256(source.read_bytes()).hexdigest()==MODELS[model][1]
    parts=list(run_path(ROOT/'scripts/measure-wel-tweekwart.py')['meshes'](source))
    boards,treads=[],[]
    for v,faces,_ in parts:
        v=np.column_stack((2171.102-v[:,0],2100-v[:,1],v[:,2]+3000)) if model=='upper' else np.column_stack((v[:,1]+2071.242,2200-v[:,0],v[:,2]+3000))
        h=np.ptp(v[:,2])
        if h>190:continue
        top=v[:,2].max()
        poly=unary_union([Polygon(v[t,:2]) for t in faces if all(abs(v[t,2]-top)<1e-7)]).simplify(1e-6)
        (treads if abs(h-38)<1e-5 else boards).append((top,np.round(poly.exterior.coords[:-1],6).tolist()))
    treads.sort(); boards.sort()
    assert len(treads)==len(boards)==16
    lines=[]
    for _,verts in boards:
        p=np.array(verts)
        edges=np.roll(p,-1,axis=0)-p
        indexes=sorted(range(len(p)),key=lambda j:np.linalg.norm(edges[j]),reverse=True)[:2]
        edge=edges[indexes[0]]
        normal=np.array([-edge[1],edge[0]])/np.linalg.norm(edge)
        if sum(normal)<0:normal*=-1
        i=min(indexes,key=lambda j:p[j]@normal)
        a,b=p[i],p[(i+1)%len(p)]
        if np.linalg.norm(a)<np.linalg.norm(b): a,b=b,a
        lines.append([*a.tolist(),*b.tolist()])
    return {'sha256':MODELS[model][1], 'lines':lines,'treads':[poly for _,poly in treads],'boards':[poly for _,poly in boards]}
if __name__=='__main__':
    parser=ArgumentParser(description=__doc__);parser.add_argument('directory',type=Path)
    parser.add_argument('--fixture',type=Path);args=parser.parse_args()
    result={}
    for name,(prefix,_) in MODELS.items():
        src=next(args.directory.glob(prefix+'*_L.ifc')); result[name]=measure(name,src)
        print(name,'stootbordvlakken per optrede:',json.dumps(result[name]['lines']))
    if args.fixture:
        entries=[]
        for key,values in result.items():
            fields=['    "sha256": '+json.dumps(values['sha256'])]
            for field in ('lines','treads','boards'):
                rows=',\n'.join('      '+json.dumps(row) for row in values[field])
                fields.append(f'    "{field}": [\n'+rows+'\n    ]')
            entries.append('  "'+key+'": {\n'+',\n'.join(fields)+'\n  }')
        args.fixture.write_text('{\n'+',\n'.join(entries)+'\n}\n',encoding='utf8')
