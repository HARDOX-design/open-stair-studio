"""Draw the actual finish passes for the inner stringer and tread 11 of BK-3110."""
import argparse
import json
import re
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
from shapely.geometry import LineString, Polygon, box


def finish_pass(program, member, depth):
    block = re.search(r"^\(Housing " + re.escape(member) + r" .*?\n(.*?)(?=^\(Housing |\Z)",
                      program, re.M | re.S).group(1)
    points = []
    for row in block.splitlines():
        if row.startswith("G0 X"):
            points = []
        match = re.match(r"G[01] X([-\d.]+) Y([-\d.]+)", row)
        if match:
            points.append(tuple(map(float, match.groups())))
        if row.startswith("G1 Z"):
            z = float(row.split()[1][1:])
        if row.startswith("G0 Z") and points and abs(z + depth) < .0001:
            return LineString(points)
    raise ValueError("Finish pass missing for " + member)


def draw(folder, output):
    job = json.loads((folder / "SP02.cam.json").read_text(encoding="utf-8"))
    face = next(s for s in job["setups"] if s["id"] == "xMin")
    nc = (folder / "SP02-xMin.ngc").read_text(encoding="utf-8")
    radius = job["cam"]["toolDiameter"] / 2
    rows = []
    for operation in face["operations"]:
        target = Polygon([(p["x"], p["y"]) for p in operation["contour"]])
        centre = finish_pass(nc, operation["partId"], operation["depth"])
        cut = centre.buffer(radius, quad_segs=64).intersection(box(0,0,face["length"],face["width"]))
        rows.append((operation["kind"], target, cut))

    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10})
    fig, (whole, detail) = plt.subplots(1, 2, figsize=(11.6, 4.1), width_ratios=[2.55, 1])
    fig.subplots_adjust(left=.065, right=.975, bottom=.21, top=.72, wspace=.31)
    fig.text(.065,.91,"Binnenboom en trede 11 in dezelfde spil",fontsize=20,weight="bold",color="#183b38")
    fig.text(.065,.828,"AA-BK-3110 linksom   /   spil B   /   vlak X−   /   gemeten uit de laatste NC-gang op 12 mm diepte",color="#365a59")
    colours = {"stringer":"#82b5ad", "tread":"#e8ad73"}
    for axis in (whole, detail):
        for kind, target, cut in rows:
            axis.fill(*cut.exterior.xy, color=colours[kind], alpha=.84)
            axis.plot(*target.exterior.xy, color="#2a3b40", linewidth=.9, linestyle="--")
        axis.set_aspect("equal")
        axis.ticklabel_format(useOffset=False)
        axis.grid(alpha=.15)
        axis.set_xlabel("Vanaf de spilvoet (mm)")
    x0, y0, x1, y1 = rows[0][1].bounds
    whole.set(xlim=(x0-12,x1+12), ylim=(-7,92), ylabel="Dwars op de spil (mm)",title="Huizen op het opspanvlak")
    whole.plot([x1],[y1],"o",markerfacecolor="none",markeredgecolor="#34474a",markersize=8)
    detail.set(xlim=(x1-4,x1+2),ylim=(y1-4,y1+2),title="Hoek van het boomhuis")
    detail.set_xticks([round(x1)-3,round(x1)-1,round(x1)+1])
    detail.set_yticks([round(y1)-3,round(y1)-1,round(y1)+1])
    legend = [Patch(color=colours["stringer"],label="Gefreesd boomhuis"),
              Patch(color=colours["tread"],label="Gefreesd tredehuis"),
              plt.Line2D([],[],color="#2a3b40",ls="--",label="Nominale opening")]
    fig.legend(handles=legend,loc="lower left",bbox_to_anchor=(.055,.012),ncol=3,frameon=False)
    fig.savefig(output,dpi=160,facecolor="white")
    plt.close(fig)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    draw(args.folder,args.output)
