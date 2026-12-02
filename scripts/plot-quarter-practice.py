"""Plot registered original and exported left-hand quarters beside the two AA source plans.
uv run --python 3.12 --with ifcopenshell --with numpy --with shapely --with matplotlib python scripts/plot-quarter-practice.py ORIGINAL_IFC_FOLDER EXPORT_FOLDER
"""
from argparse import ArgumentParser
from pathlib import Path
from runpy import run_path
from hashlib import sha256
import json
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import Rectangle
import numpy as np
from shapely.geometry import LineString, Polygon

ROOT=Path(__file__).resolve().parents[1]
reader=run_path(ROOT/'scripts/plot-open-stringers.py')
meshes=reader['read_meshes']
contour=reader['contour']
INK='#233745'; SUPPLIER='#9d5520'; STUDIO='#127486'; CONTACT='#a23e38'; AA='#364e50'

def nl(n,decimals=0):
    return f'{n:,.{decimals}f}'.replace(',','_').replace('.',',').replace('_','.')

def parts(path,variant,original):
    selected={'TD':[], 'WG':[], 'SP':[]}
    for v,f,_ in meshes(path):
        if original:
            if variant=='upper':
                v=np.column_stack((2171.102-v[:,0],2100-v[:,1],v[:,2]+3000))
            else:
                v=np.column_stack((v[:,1]+2071.242,2200-v[:,0],v[:,2]+3000))
        dx,dy,dz=np.ptp(v,axis=0)
        if abs(dz-38)<.005 and v[:,2].max()<2999: role='TD'
        elif dz>2500 and max(dx,dy)<120: role='SP'
        elif dz>200 and max(dx,dy)>500: role='WG'
        else: continue
        selected[role].append((v,f))
    assert [len(selected[r]) for r in ['TD','WG','SP']]==[15,4,1]
    for items in selected.values():items.sort(key=lambda m:m[0][:,2].mean() if len(items)==1 else m[0][:,2].max())
    # The two exit cheeks terminate at the same floor level.
    selected['WG'].sort(key=lambda m:tuple(np.round(m[0].min(axis=0)[:2],1)))
    return {r:[contour(m,(0,1)) for m in items] for r,items in selected.items()}

def overlap(ax,a,b,fill,lw=1.4):
    error=a.boundary.hausdorff_distance(b.boundary)
    assert error<.002,(a.bounds,b.bounds,error)
    x,y=a.exterior.xy
    ax.fill(x,y,color=fill,zorder=1)
    ax.plot(x,y,color=SUPPLIER,lw=lw,zorder=2,solid_joinstyle='round')
    ax.plot(*b.exterior.xy,color=STUDIO,lw=lw*.65,ls=(0,(3,3)),zorder=3)
    return error

def flat_axes(fig,left,bottom,width,height):
    ax=fig.add_axes([left,bottom,width,height]);ax.set_aspect('equal');ax.axis('off')
    return ax

def plan_window(ax,w,h):
    # Every overview occupies an identical physical rectangle, centred on the
    # measured part envelope. A millimetre has one scale on all four plans.
    ax.set_xlim(w/2-1500,w/2+1500);ax.set_ylim(h/2-1600,h/2+1600)

def label_treads(ax,polygons,indices):
    for i in indices:
        center=polygons[i-1].representative_point()
        ax.text(center.x,center.y,str(i),ha='center',va='center',color=INK,fontsize=9,weight='bold',
                bbox=dict(facecolor='white',edgecolor='none',pad=1),zorder=6)

def main():
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('sources',type=Path);cli.add_argument('exports',type=Path)
    cli.add_argument('--output',type=Path,default=ROOT/'docs/kwarttrappen-praktijk.png');args=cli.parse_args()
    variants=[('upper','Bovenkwart','AA-BK-2418'),('lower','Onderkwart','AA-OK-3010')]
    aa={r['code']:r for r in json.loads((ROOT/'src/aa-quarter-plans.json').read_text(encoding='utf8'))}
    signatures=json.loads((ROOT/'scripts/testdata/devries-single-quarters.json').read_text(encoding='utf8'))
    plt.rcParams.update({'font.family':'DejaVu Sans','text.color':INK})
    fig=plt.figure(figsize=(13,10.6),facecolor='white')
    def text(x,y,s,fontsize,**opts):fig.text(x,y,s,fontsize=fontsize,**opts)
    def rule(y):
        fig.add_artist(Line2D([.04,.965],[y,y],transform=fig.transFigure,lw=.8,color='#ccd6da'))
    text(.04,.943,'Houten kwarttrappen',27,weight='bold')
    text(.04,.908,'Verdrijving en spilcontact in bovenaanzicht  ·  linksom bij oplopen',14)
    fig.legend(handles=[Line2D([],[],lw=2.4,color=SUPPLIER,label='De Vries  ·  bron-IFC'),
                        Line2D([],[],lw=1.6,color=STUDIO,ls=(0,(3,3)),label='Open Stair Studio  ·  IFC4')],
               frameon=False,loc='upper right',bbox_to_anchor=(.97,.983),fontsize=11)
    rule(.889)
    for col,title in zip([.04,.36,.686],['De Vries en Studio','Detail van trede 8','AA Trappen']):
        text(col,.856,title,16,weight='bold')
    text(.04,.831,'Vijftien tredebladen en vier wangen',10)
    text(.36,.831,'De rode lijn markeert het spilcontact',10)
    text(.686,.831,'Gemeten tredebladen uit de bron-IFC',10)
    metric=[]
    for j,(v,title,code) in enumerate(variants):
        original=next(args.sources.glob(title+'*_L.ifc'));export=args.exports/title.lower()/'left/stair.ifc'
        assert sha256(original.read_bytes()).hexdigest()==signatures[v]['sha256']
        one,two=parts(original,v,True),parts(export,v,False)
        top=.794-.359*j;bottom=.481-.359*j
        plan=flat_axes(fig,.045,bottom,.266,.275)
        for r in ('WG','TD','SP'):
            for idx,(a,b) in enumerate(zip(one[r],two[r],strict=True)):
                fill={'WG':'#c8d4d2','TD':'#f1eadc','SP':'#e9cba0'}[r]
                if r=='TD' and idx==7:fill='#e8bc8b'
                metric.append(overlap(plan,a,b,fill))
        box=np.array([p.bounds for p in one['WG']])
        w,h=box[:,2].max()-box[:,0].min(),box[:,3].max()-box[:,1].min()
        text(.04,top,f'{title}   {nl(w,1)} × {nl(h)} mm',11.7,weight='bold')
        label_treads(plan,one['TD'],[1,8,15]);plan_window(plan,w,h)
        post=one['SP'][0];p0,q0,p1,q1=post.bounds
        plan.add_patch(Rectangle((p0-33,q0-33),p1-p0+66,q1-q0+66,fill=False,ec=CONTACT,lw=1.1,zorder=5))
        detail=flat_axes(fig,.356,bottom+.03,.267,.212)
        for k,p in enumerate(one['WG']):overlap(detail,p,two['WG'][k],'#c8d4d2',1.5)
        tread=one['TD'][7]
        overlap(detail,tread,two['TD'][7],'#e8bc8b',2.1)
        overlap(detail,post,two['SP'][0],'#e9cba0',2.1)
        center=post.centroid
        detail.set_xlim(center.x-125,center.x+160);detail.set_ylim(center.y-160,center.y+110)
        detail.text(center.x,center.y,'spil',ha='center',va='center',fontsize=10.5,weight='bold',zorder=7)
        detail.text(center.x+85,center.y-115,'TD08',ha='center',fontsize=10.5,weight='bold',zorder=7)
        sides=[]
        for a,b in zip(tread.exterior.coords,list(tread.exterior.coords)[1:]):
            seg=LineString([a,b])
            if seg.length>.001 and post.boundary.buffer(.001).covers(seg):
                sides.append(seg);detail.plot(*seg.xy,color=CONTACT,lw=2.7,zorder=5)
        text(.36,top,f'Hoekspil   {nl(p1-p0)} × {nl(q1-q0)} mm',11.7,weight='bold')
        text(.36,bottom+.004,'Contact TD08   '+nl(sum(s.length for s in sides),2)+' mm',10.7,color=CONTACT,weight='bold')
        ref=aa[code];plots=[Polygon(loop) for loop in ref['outlines']]
        aa_ax=flat_axes(fig,.684,bottom,.266,.275)
        for n,p in enumerate(plots,1):
            aa_ax.fill(*p.exterior.xy,fc='#c8d7d2' if n in ref['diagonal'] else '#f0f3ed',ec=AA,lw=.82)
        plan_window(aa_ax,*ref['size']);label_treads(aa_ax,plots,[1,8,15])
        text(.686,top,code+'   '+nl(ref['size'][0],1)+' × '+nl(ref['size'][1])+' mm',11.7,weight='bold')
        text(.686,bottom-.006,'Schuine tredekanten   TD'+str(min(ref['diagonal'])).zfill(2)+'–TD'+str(max(ref['diagonal'])).zfill(2),10,color=AA)
        if j==0:rule(bottom-.024)
    rule(.092)
    text(.04,.06,'De vier overzichtsplannen hebben dezelfde schaal. Het detail vergroot de fabriekscontour en de heropende Studio-contour op hetzelfde nulpunt.',10)
    text(.04,.034,'De Vries levert de twee gesloten kwarttrappen. De open modellen van AA tonen een andere verdeling en de koppen die 12 mm in de wangen steken.',10)
    fig.savefig(args.output,dpi=170)
    print('Grootste gemeten verschil in de getekende contouren:',max(metric),'mm')
if __name__=='__main__':main()
