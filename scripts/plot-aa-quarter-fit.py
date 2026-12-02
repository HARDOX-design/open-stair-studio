"""Draw two production plans and an assembled tread/stringer section from the written IFC4.

uv run --no-project --with ifcopenshell --with matplotlib --with shapely python scripts/plot-aa-quarter-fit.py WORKSHOP OUTPUT.png
"""
import sys
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom as geom
from ifcopenshell.util.shape import get_faces, get_vertices
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from shapely.geometry import MultiPoint, Polygon, box
from shapely.ops import polygonize, unary_union


def read_parts(folder, code):
    m=ifcopenshell.open(str(folder/code/"left"/"stair.ifc"))
    settings=geom.settings()
    settings.set("use-world-coords",True)
    result={}
    for p in m.by_type("IfcElement"):
        if not p.Representation or not getattr(p,"Tag",None):
            continue
        shape=geom.create_shape(settings,p)
        result[p.Tag.removeprefix(code+"-")]=(get_vertices(shape.geometry).copy()*1000,get_faces(shape.geometry).copy())
    return result


def section_x(mesh,x):
    vertices,faces=mesh
    lines=[]
    for tri in vertices[faces]:
        points=[]
        for a,b in zip(tri,np.roll(tri,-1,axis=0)):
            if (a[0]<x)!=(b[0]<x):
                p=a+(b-a)*((x-a[0])/(b[0]-a[0]))
                points.append(tuple(p[1:].round(5)))
        if len(points)==2 and points[0]!=points[1]:
            lines.append(points)
    return unary_union(list(polygonize(lines)))


def paint(ax,poly,colour,edge="#35434a"):
    for part in getattr(poly,"geoms",[poly]):
        if not isinstance(part,Polygon) or part.is_empty:
            continue
        ax.fill(*part.exterior.xy,fc=colour,ec=edge,lw=1.1)
        for hole in part.interiors:
            ax.fill(*hole.xy,fc="white",ec=edge,lw=1)


def plan(ax,parts,corner):
    for tag,(v,f) in sorted(parts.items()):
        if tag.startswith("TD-"):
            z=v[:,2].max()
            faces=f[(abs(v[f,2]-z)<.005).all(axis=1)]
            poly=unary_union([Polygon(v[t,:2]) for t in faces]).buffer(0)
            paint(ax,poly,"#e8b468" if tag==corner else "#f0e5d1")
            if tag in ["TD-01",corner,"TD-15"]:
                c=poly.representative_point()
                ax.text(c.x,c.y,str(int(tag[-2:])),ha="center",va="center",fontsize=9,fontweight="bold")
    for tag,(v,_) in parts.items():
        if tag.startswith(("WG-","SP-")):
            paint(ax,MultiPoint(v[:,:2]).convex_hull,"#527487" if tag.startswith("WG-") else "#243944")
    ax.axis("equal")
    ax.axis("off")


if __name__=="__main__":
    folder=Path(sys.argv[1])
    fig,axes=plt.subplots(1,3,figsize=(14.5,6),gridspec_kw={"width_ratios":[1.22,1,1.03]})
    fig.subplots_adjust(left=.035,right=.975,top=.74,bottom=.17,wspace=.19)
    fig.text(.035,.925,"AA Trappen  |  Drie en vier wangen",fontsize=23,weight="bold",color="#243944")
    fig.text(.035,.865,"Linksom bij oplopen. De kleur markeert de trede die in beide buitenwangen steekt.",fontsize=12,color="#344953")
    for ax,code,label,corner in zip(axes[:2],["AA-BK-3110","AA-OK-3010"],["Bovenkwart  ·  3 wangen","Onderkwart  ·  4 wangen"],["TD-13","TD-04"]):
        parts=read_parts(folder,code)
        plan(ax,parts,corner)
        ax.set_title(code+"\n"+label,loc="left",fontsize=13,weight="bold",color="#243944")
    ax=axes[2]
    ax.set_title("Doorsnede bij trede 2\nAA-OK-3010",loc="left",fontsize=13,weight="bold",color="#243944")
    td=parts["TD-02"]
    w=parts["WG-R1"]
    y0=w[0][:,1].min()
    y1=w[0][:,1].max()
    ztop=td[0][:,2].max()
    bottom=td[0][:,2].min()
    x=np.mean(td[0][:,0])
    # For the cornering lower flight the longitudinal mid-point must be
    # chosen at the *stringer*, inside the machined mouth of this tread.
    edge=td[0][td[0][:,1]<y1+.01,0]
    x=(edge.min()+edge.max())/2
    tongue=section_x(td,x)
    timber=section_x(w,x)
    face=tongue.bounds[0]
    assert abs(y1-face-12)<.015 and abs(y1-y0-38)<.015
    clip=box(y0-4,bottom-24,y1+70,ztop+24)
    paint(ax,timber.intersection(clip),"#8da9b8")
    paint(ax,tongue.intersection(clip),"#e8b468")
    for left,right,h,label in [(y0,y1,bottom-32,"38 mm"),(face,y1,ztop+34,"12 mm")]:
        ax.plot([left,left],[h-4,h+4],color="#263b44",lw=1)
        ax.plot([right,right],[h-4,h+4],color="#263b44",lw=1)
        ax.plot([left,right],[h,h],color="#263b44",lw=1)
        above=h>ztop
        ax.text((left+right)/2,h+(4 if above else -3),label,ha="center",va="bottom" if above else "top",fontsize=11,weight="bold")
    ax.text(y1+23,(ztop+bottom)/2,"Trede",va="center",fontsize=11)
    ax.set_xlim(y0-8,y1+72)
    ax.set_ylim(bottom-44,ztop+48)
    ax.set_aspect("equal")
    ax.axis("off")
    fig.text(.035,.075,"Geometrie uit de heropende IFC4-bestanden van Open Stair Studio. De doorsnede toont de gefreesde buitenwang en de gemonteerde trede.",fontsize=10,color="#344953")
    fig.savefig(sys.argv[2],dpi=160,facecolor="white")
