"""Draw a measured section directly through the exported end plate and its left seat.
Run with uv run --python 3.12 --with ifcopenshell --with matplotlib --with trimesh --with scipy --with networkx python thisfile.py
"""
import json
from pathlib import Path
from zipfile import ZipFile

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element
from ifcopenshell.util.shape import get_faces, get_vertices
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
import numpy as np
import trimesh

here = Path(__file__).resolve().parent
with ZipFile(here.parents[2] / 'output/bim/Staircon-glazen-trap.zip') as archive:
    path = next(n for n in archive.namelist() if n.endswith('.ifc'))
    model = ifcopenshell.file.from_string(archive.read(path).decode('ascii'))
parts = {e.Tag.split('/')[-1]: e for e in model.by_type('IfcElement') if e.Representation and e.Tag}
config = ifcopenshell.geom.settings()
config.set('use-world-coords', True)


def shape(key):
    solid = ifcopenshell.geom.create_shape(config, parts[key])
    return trimesh.Trimesh(vertices=get_vertices(solid.geometry).copy()*1000,
                           faces=get_faces(solid.geometry).copy(), process=True)


panel = shape('eindplaat-glas-3')
band = shape('eindplaat-L-glasband')
floor_edge = panel.bounds[1,0]-ifcopenshell.util.element.get_psets(parts['eindplaat-glas-3'])['OSS_Eindplaat']['Overlap met vloer']
datum = panel.bounds[1,2]
cut_y = shape('wang-L-glas-1').bounds[:,1].mean()
fig, ax = plt.subplots(figsize=(8.1,5.1))
fig.subplots_adjust(left=.10,right=.74,top=.82,bottom=.17)
ink = '#203d43'
colors = {'Glas':'#aad8dc','Folie':'#468d9a','Elastomeer':'#34434a','Staal':'#afb9bf'}
ax.axvline(0,ls='--',lw=1,color='#786148',zorder=1)
ax.axhline(0,lw=.65,color='#8a9f9e',zorder=1)
for k in parts:
    if not (k.startswith(('eindplaat-','kop','wang-L-')) and 'R-' not in k and '-R' not in k):
        continue
    m = shape(k)
    if not (m.bounds[0,1]<cut_y<m.bounds[1,1]):
        continue
    sec = m.section(plane_normal=[0,1,0],plane_origin=[floor_edge,cut_y,datum])
    if sec is None: continue
    color = 'Elastomeer' if 'band' in k or 'blok' in k else 'Folie' if 'folie' in k else 'Glas' if 'glas-' in k else 'Staal'
    for path in sec.discrete:
        ax.fill(path[:,0]-floor_edge,path[:,2]-datum,facecolor=colors[color],edgecolor=ink,linewidth=.45,zorder=2)
xmin, xmax = panel.bounds[:,0]-floor_edge
bmin, bmax = band.bounds[:,0]-floor_edge


def dimension(x0,x1,z,text):
    ax.plot([x0,x1],[z,z],color=ink,linewidth=.7)
    ax.vlines([x0,x1],z-2,z+2,color=ink,linewidth=.7)
    ax.text((x0+x1)/2,z+2,text,ha='center',va='bottom',color=ink,fontsize=9)


dimension(xmin,0,9,'41,42')
dimension(0,xmax,9,'38,10')
reference = json.loads((here.parent/'extra/records.json').read_text(encoding='utf-8'))
drawing = next(r['floorPlate'] for r in reference if r.get('floorPlate'))
assert np.allclose([xmin,xmax,datum],[-41.42,38.10,drawing['elevationMm']],atol=.002)
assert np.allclose([bmin-xmin,xmax-bmax],[19.99,10.10],atol=.002)
ax.set(xlim=(-104,80),ylim=(-148,27),xlabel='Afstand vanaf de sparingsrand (mm)',ylabel='Hoogte t.o.v. verdiepingsvloer (mm)')
ax.set_aspect('equal',adjustable='box')
ax.spines[['right','top']].set_visible(False)
ax.tick_params(labelsize=9)
fig.text(.065,.93,'Glazen eindplaat aan de verdiepingsvloer',fontsize=17,weight='bold',color=ink)
fig.text(.065,.873,'Langsdoorsnede door de linker oplegband en glaswang · peil +3.073,40 mm',fontsize=10,color=ink)
fig.text(.742,.746,'Maten in de IFC4',fontsize=11,weight='bold',color=ink)
for y,label,value in [(.66,'Eindplaat','79,52 mm'),(.55,'Bovenste oplegband','49,43 mm'),(.44,'Overstek vóór de band','19,99 mm'),(.33,'Overstek achter de band','10,10 mm')]:
    fig.text(.742,y,label,fontsize=8.5,color=ink)
    fig.text(.742,y-.042,value,fontsize=12,weight='bold',color=ink)
ax.legend(handles=[Patch(facecolor=c,label=k) for k,c in colors.items()],loc='upper center',bbox_to_anchor=(.5,-.17),ncol=4,frameon=False,fontsize=8)
fig.text(.742,.16,'Streeplijn = sparingsrand',fontsize=8,color='#786148')
fig.savefig(here/'staircon-eindplaat.png',dpi=180,facecolor='white')
