"""Render the published nose stations and Studio measurements in one frame."""
import json
import subprocess
from pathlib import Path

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D

folder = Path(__file__).resolve().parent
records = json.loads((folder/'records.json').read_text(encoding='utf-8'))
r = next(r for r in records if r.get('modelCode') == 'S5HL6N-RH')
result = subprocess.run(['node', str(folder/'verify-half-landing.mjs')], check=True, capture_output=True, encoding='utf-8')
case = next(c for c in json.loads(result.stdout)['observations'] if c['model'] == r['modelCode'])
dims = r['dimensionsMm']
green, amber, ink = '#006c65', '#a94e05', '#18393d'
fig, (plan, errors) = plt.subplots(1, 2, figsize=(10.8, 5.65), gridspec_kw={'width_ratios':[1.15,1]})
fig.subplots_adjust(left=.09, right=.97, top=.78, bottom=.18, wspace=.32)
fig.text(.065,.93,'Houten halfslagtrap met bordes',fontsize=22,weight='bold',color=ink)
fig.text(.065,.87,'Stairplan S5HL6N-RH   ·   bovenaanzicht en afwijking per trede',fontsize=12,color=ink)
for start, rows, differences, first in [
    (0, case['sourceLowerNosesMm'], case['lowerNoseDeltasMm'], 1),
    (dims['overallWidth']-dims['flightWidth'], case['sourceUpperNosesMm'], case['upperNoseDeltasMm'], 7),
]:
    levels = [first+i for i in range(len(rows))]
    for level, y, delta in zip(levels,rows,differences):
        # Segment length is illustrative. Only the longitudinal location was measured.
        x0, x1 = start+55, start+dims['flightWidth']-55
        plan.plot([x0,x1],[y,y],color=green,lw=3)
        plan.plot([x0,x1],[y+delta,y+delta],color=amber,lw=1.8,ls='--')
        plan.text(x1+16, y+14, str(level), fontsize=8, color=ink)
    errors.scatter([abs(v) for v in differences],levels,s=43,color=green if first==1 else amber,zorder=3)
plan.hlines(dims['entryToRear'],0,dims['overallWidth'],color=green,linewidth=2)
plan.hlines(case['entryToRearMm'],0,dims['overallWidth'],color=amber,linewidth=1.5,linestyle='--')
plan.text(dims['overallWidth']/2,1550,'Bordes 6',ha='center',color=ink)
plan.set(xlim=(-90,1910),ylim=(-120,2120),ylabel='Langsmaat vanaf de onderste neus (mm)',xticks=[])
plan.set_aspect('equal',adjustable='box')
errors.axvspan(0,2,color='#e0eee9',zorder=0)
errors.set(xlim=(-.12,2.9),ylim=(12.8,.3),yticks=[1,2,3,4,5,7,8,9,10,11,12],xlabel='Absolute afwijking (mm)',ylabel='Tredenummer')
errors.grid(axis='x',alpha=.22)
for ax in [plan,errors]:
    ax.spines[['right','top']].set_visible(False)
    ax.tick_params(labelsize=9,colors=ink)
plan.legend(handles=[Line2D([0],[0],color=green,lw=2,label='Bronblad'),Line2D([0],[0],color=amber,lw=2,linestyle='--',label='Studio')],loc='upper center',bbox_to_anchor=(.5,-.02),ncol=2,frameon=False,fontsize=9)
fig.text(.065,.035,'Bordesdiepte 864 mm · retourvlucht 40 mm versprongen · één beeldpunt op dit bronblad is 1,97 mm.',fontsize=10,color=ink)
fig.savefig(folder/'halfslag-vergelijking.png',dpi=155,facecolor='white')
