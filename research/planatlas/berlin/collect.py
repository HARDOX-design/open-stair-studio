"""Read EPSG:25833 GeoJSON for cc_treppe from the Berlin WFS. Dimensions are metric."""
import json
import sys
from pathlib import Path
from urllib.parse import urlencode

from shapely import normalize, set_precision
from shapely.geometry import shape

SERVICE = 'https://gdi.berlin.de/services/wfs/strassenbefahrung?'
PARAMS = dict(service='WFS', version='2.0.0', request='GetFeature',
              typeNames='strassenbefahrung:cc_treppe', outputFormat='application/json', srsName='EPSG:25833')
OUT = Path(__file__).resolve().parent


def collect(path):
    dataset = json.loads(Path(path).read_text(encoding='utf-8'))
    assert '25833' in dataset['crs']['properties']['name']
    assert len(dataset['features']) == int(dataset['numberMatched'])
    records, seen = [], set()
    for item in dataset['features']:
        info = item['properties']
        if info['material'] != '01' or not info['trs'] or not info['trs'].strip():
            continue
        try:
            steps = float(info['trs'])
        except ValueError:
            continue
        if not steps.is_integer() or steps < 2:
            continue
        geom = shape(item['geometry'])
        if not geom.is_valid or geom.is_empty:
            continue
        signature = normalize(set_precision(geom,.001)).wkb
        if signature in seen:
            continue
        seen.add(signature)
        parts = [geom] if geom.geom_type=='Polygon' else list(geom.geoms)
        x0, y0 = geom.bounds[:2]
        polygons = [[[[round((x-x0)*1000,2),round((y-y0)*1000,2)] for x,y in ring.coords[:-1]]
                     for ring in [part.exterior,*part.interiors]] for part in parts]
        ref = item['id']
        records.append({
            'id':'berlin-'+ref, 'title':f"Betonnen buitentrap · {int(steps)} treden · {info['gis_id']}",
            'source':'Geoportal Berlin / Straßenbefahrung 2014',
            'url':SERVICE+urlencode({**PARAMS,'resourceID':ref}), 'locator':ref+' · '+info['gis_id'],
            'categories':['beton'], 'countKind':'meetcontour',
            'evidence':'Ingemeten Treppe. Materiaalcode 01 = Beton volgens de attribuutspecificatie. TRS = aantal treden.',
            'originM':[x0,y0], 'crs':'EPSG:25833','stairPolygonsMm':polygons,'steps':int(steps),
            'sourceAreaM2':info['shape_area'],'publishedAreaM2':info['flaeche'],'sourcePerimeterM':info['shape_length'],
        })
    (OUT/'records.json').write_text(json.dumps(records,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf-8')
    print(len(records),'distinct surveyed concrete stair footprints')


if __name__ == '__main__':
    collect(sys.argv[1])
