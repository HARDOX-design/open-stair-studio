"""Compare an exported left-hand IFC4 with the original De Vries IFC.

uv run --with ifcopenshell --with shapely --with matplotlib python scripts/plot-open-stringers.py MANUFACTURER.ifc left/stair.ifc
"""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from runpy import run_path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import Rectangle
import numpy as np
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
read_meshes = run_path(ROOT / "scripts/measure-wel-tweekwart.py")["meshes"]
INK, SOURCE, MODEL = "#233849", "#985012", "#176e83"
PAPER, TIMBER, POST = "#ffffff", "#ebf2f4", "#f3ddc2"


def parts(path, supplier):
    if supplier:
        assert sha256(path.read_bytes()).hexdigest() == "cc2f4875b230895e63cec6645a904329fb372628570ba7561b0036395f6f94be"
    out = {"treads": [], "posts": [], "stringers": {}}
    for xyz, faces, kind in read_meshes(path):
        v = np.column_stack([xyz[:, 1]-15.628,3150-xyz[:, 0],xyz[:, 2]+2900]) if supplier else xyz
        dx, dy, dz = np.ptp(v, axis=0)
        if abs(dz-38)<.001 and v[:, 2].max()<2899:
            out["treads"].append((v, faces))
        elif max(dx, dy)<120 and dz>2000:
            out["posts"].append((v, faces))
        elif dz>200 and max(dx, dy)>500:
            if dx>dy:
                role = "entry" if v[:, 1].mean()<100 else "exit"
            else:
                role = "inner" if v[:, 0].mean()<100 else "outer"
            out["stringers"][role] = (v,faces)
    out["treads"].sort(key=lambda m:m[0][:, 2].min())
    out["posts"].sort(key=lambda m:m[0][:, 1].min())
    assert [len(out[k]) for k in ("treads","posts","stringers")]==[15,2,4]
    return out


def contour(mesh, axes):
    vertices, faces = mesh
    triangles = [Polygon(tri) for tri in np.round(vertices[:,axes], 6)[faces]]
    shape = unary_union([p for p in triangles if p.area>1e-8])
    return shape.buffer(.000002,join_style="mitre").buffer(-.000002,join_style="mitre").simplify(.00001)


def overlay(ax, pair, fill=TIMBER, transform=None):
    assert pair[0].boundary.hausdorff_distance(pair[1].boundary)<.002
    for i,p in enumerate(pair):
        x,y = p.exterior.xy
        if transform:
            x,y = transform(np.array(x),np.array(y))
        if i==0:
            ax.fill(x,y,color=fill,zorder=1)
        ax.plot(x,y,color=(SOURCE,MODEL)[i],lw=(2.1,1.05)[i],ls=("-",(0,(4,3)))[i],zorder=2+i)


def label(ax,text,xy,dest):
    ax.annotate(text,xy,xytext=dest,color=INK,fontsize=11,va="center",
                arrowprops=dict(arrowstyle="-",color=INK,lw=.9,shrinkA=2,shrinkB=2),
                bbox=dict(facecolor=PAPER,edgecolor="none",pad=1.2),zorder=6)


if __name__=="__main__":
    cli=ArgumentParser(description=__doc__)
    cli.add_argument("reference",type=Path)
    cli.add_argument("export",type=Path)
    cli.add_argument("--output",type=Path,default=ROOT/"docs/open-tweekwart-spil-en-wangen.png")
    args=cli.parse_args()
    pair=[parts(args.reference,True),parts(args.export,False)]
    plt.rcParams.update({"font.family":"DejaVu Sans","text.color":INK,"axes.labelcolor":INK,
                         "xtick.color":INK,"ytick.color":INK,"axes.edgecolor":"#9cade0"})
    fig=plt.figure(figsize=(13,9),facecolor=PAPER)
    def text(x,y,s,size=11,weight="regular",**opts):
        fig.text(x,y,s,size=size,weight=weight,**opts)
    text(.05,.938,"Open tweekwartstrap",26,"bold")
    text(.05,.899,"Trede 1, onderspil en wangverloop uit twee IFC-modellen",15)
    fig.legend(handles=[Line2D([],[],color=SOURCE,lw=2.4,label="De Vries  ·  IFC2x3"),
                        Line2D([],[],color=MODEL,lw=1.6,ls=(0,(4,3)),label="Open Stair Studio  ·  IFC4")],
               frameon=False,loc="upper right",bbox_to_anchor=(.96,.963),fontsize=12)
    fig.add_artist(Line2D([.05,.95],[.87,.87],transform=fig.transFigure,color="#c8d4d9",lw=1))
    text(.05,.821,"Plattegrond",17,"bold")
    text(.05,.785,"Linksom  ·  3.140 × 984,372 mm")
    plan=fig.add_axes([.05,.119,.198,.64])
    plan.set_aspect("equal"); plan.axis("off")
    for family in ("stringers","treads","posts"):
        for key in (pair[0][family] if family=="stringers" else range(len(pair[0][family]))):
            shapes=[contour(model[family][key],(0,1)) for model in pair]
            overlay(plan,shapes,POST if family=="posts" else TIMBER)
    plan.set(xlim=(-130,1150),ylim=(-80,3210))
    plan.add_patch(Rectangle((-29,866),171,205,fill=False,ec=INK,lw=1.3,zorder=6))
    label(plan,"detail",(142,968),(310,907))
    for i in (0,7,14):
        tread=contour(pair[0]["treads"][i],(0,1))
        center=tread.representative_point()
        plan.text(center.x,center.y,str(i+1),ha="center",va="center",fontsize=10,color=INK,zorder=5,
                  bbox=dict(facecolor=PAPER,edgecolor="none",pad=1.5))
    text(.315,.821,"Trede 1 tegen de onderspil",17,"bold")
    detail=fig.add_axes([.30,.54,.28,.236])
    detail.set_aspect("equal"); detail.axis("off")
    for family in ("treads","posts"):
        overlay(detail,[contour(model[family][0],(0,1)) for model in pair],POST if family=="posts" else TIMBER)
    detail.set(xlim=(-25,142),ylim=(866,1071))
    detail.text(37,990,"SP",ha="center",va="center",fontsize=12,weight="bold")
    detail.text(48,881,"TD01",ha="center",va="center",fontsize=11,weight="bold")
    tread=contour(pair[0]["treads"][0],(0,1))
    post=contour(pair[0]["posts"][0],(0,1))
    edges=[LineString([a,b]) for a,b in zip(tread.exterior.coords,list(tread.exterior.coords)[1:])]
    contact=[e for e in edges if post.boundary.buffer(.00001).covers(e)]
    assert len(contact)==2
    contact.sort(key=lambda e:-np.ptp(np.asarray(e.coords)[:,0]))
    for i,(name,face,caption) in enumerate(zip(("A","B"),contact,("Dwarsvlak","Langsvlak"))):
        detail.plot(*face.xy,color="#a33736",lw=3,zorder=5)
        label(detail,name,face.centroid.coords[0],((-13,928),(101,944))[i])
        length=f"{face.length:.3f}".replace(".",",")
        text(.588,.738-i*.047,f"{name}   {caption}       {length} mm",13,"bold")
    text(.588,.625,"De twee rechte flanken van de uitsparing\nsluiten aan op de spil van 66 × 114 mm.",12,linespacing=1.6)
    text(.315,.478,"Uitgevouwen buitenwang",17,"bold")
    text(.315,.439,"Boven- en onderlijn van de drie wangdelen, van vloer tot vloer.")
    elev=fig.add_axes([.34,.115,.445,.285])
    elev.set_aspect("equal",anchor="W")
    limits=[(38,946.372),(38,3102)]
    shoulder=limits[0][1]
    upper_joint=shoulder+limits[1][1]-limits[1][0]
    def station(role,s,z):
        return ({"entry":s,"outer":shoulder+s-38,"exit":upper_joint+shoulder-s}[role],z)
    for role in ("entry","outer","exit"):
        projection=(1,2) if role=="outer" else (0,2)
        overlay(elev,[contour(model["stringers"][role],projection) for model in pair],
                transform=lambda s,z:station(role,s,z))
    for x in (shoulder,upper_joint):
        elev.axvline(x,color="#8ba1a9",ls=(0,(2,3)),lw=.9,zorder=0)
    elev.set(xlim=(-40,5010),ylim=(-50,3020),xticks=[0,2000,4000],yticks=[0,1000,2000,2900])
    elev.grid(axis="y",color="#e3eaed"); elev.set_axisbelow(True)
    elev.spines[["top","right"]].set_visible(False); elev.tick_params(labelsize=9)
    elev.set_xlabel("Afstand langs de binnenzijde van de buitenwang (mm)",fontsize=9)
    elev.set_ylabel("Hoogte (mm)",fontsize=9)
    text(.755,.326,"Twee buitenhoeken",13,"bold")
    text(.755,.238,"De lange wang grijpt aan\nbeide einden 12 mm in de\nsponning van het kwart.",11,linespacing=1.65)
    text(.05,.048,"Linkse fabrieks-IFC en heropende linkse Studio-export. Beide modellen gebruiken hetzelfde vaste nulpunt en dezelfde schaal per aanzicht.",10)
    fig.savefig(args.output,dpi=165,facecolor=PAPER)
