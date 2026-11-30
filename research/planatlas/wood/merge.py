"""Merge the publisher records and apply the manually transcribed dimension lines."""
import json
import os
from pathlib import Path
HERE=Path(__file__).resolve().parent
CACHE=Path(os.environ.get('TEMP','/tmp'))/'oss-planatlas-wood'
records=json.loads((CACHE/'stairplan-records.json').read_text(encoding='utf8'))
# Manufacturer's dimension line in millimetres; each entry read on its own plan.
runs=[253,476,699,922,1145,1368,1591,1814,2037,2260,2483,2706,2929]
for row in records:
    if '/Stair-layouts-Straight.pdf#' in row['url']:
        n=int(row['url'].split('=')[-1])-3
        row.update(treads=n,modelCode=f'S{n}N')
        row['dimensionsMm']['planRun']=runs[n-1]
        row['title']=f'S{n}N · houten steektrap'
        row['measurement']='Horizontale maatlijn langs de traploop tot de uittrede, uit de planplaat gelezen.'
    if 'half-landing-no-handrails.pdf#page=6' in row['url']:
        hand='LH' if row['handOfTurn']=='links' else 'RH'
        row.update(modelCode='S5HL6N-'+hand, title='S5HL6N-'+hand+' · halfslagtrap met bordes')
        row['dimensionsMm'].update(overallWidth=1778,flightWidth=858,entryToRear=1979,
                                   floorEdgeToRear=2192,entryToFloorEdge=213)
        row['landingLevel']=6
        row['floorLevel']=13
        # Both original drawings have the same vertical raster coordinates and opposite flight sides.
        row['drawingPixels']={
            'reference':'Oorspronkelijk rechter planpaneel van PDF-blad 6. Y groeit naar de onderrand van de pagina.',
            'lowerFlightSampleX':832 if hand=='LH' else 352,
            'upperFlightSampleX':352 if hand=='LH' else 832,
            'backEdgeY':205.5,'entryNoseY':1207.5,
            'lowerNoseY':[1207.5,1094.5,981.5,868.5,755.5],
            'upperNoseY':[622.5,734.5,847.5,961.5,1074.5,1187.5]}
records+=json.loads((CACHE/'pear-records.json').read_text(encoding='utf8'))
schedules=json.loads((CACHE/'pear-schedules.json').read_text(encoding='utf8'))
for row in records:
    if row['source']=='Pear Stairs':
        row['locator']='Projectgalerij · '+row['assetUrl'].rsplit('/',1)[-1]
    if row['id'] in schedules:
        values=schedules[row['id']]
        if row['id']=='pear-0848-1a9daa':
            # Printed value reads 202.9. Sparse OCR recognized the 2 as a 1.
            values['rise']=202.9
        row['dimensionsMm']={key:values[key] for key in ('floorHeight','going','rise')}
        row['pitchDegrees']=values['pitchDegrees']
        row['measurement']='Verdiepingshoogte, aantrede, optrede en hellingshoek uit de maattabel op de projecttekening.'
assert len({r['id'] for r in records})==len(records)
(HERE/'records.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(len(records),'houtreferenties')
