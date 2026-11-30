"""Index the publisher's individual drawing sheets, ignoring the perspective-only indexes.
Run with uv run --python 3.12 --with pymupdf --with pillow --with tesserocr --with bs4.
The original catalogues and OCR data are cached outside the repository.
"""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import urllib.request
from urllib.parse import urljoin
from concurrent.futures import ThreadPoolExecutor

from bs4 import BeautifulSoup
from PIL import Image, ImageOps
import pymupdf
import tesserocr

HERE=Path(__file__).resolve().parent
CACHE=Path(os.environ.get("TEMP","/tmp"))/"oss-planatlas-wood"
INDEX="https://www.stairplan.com/stairplans.htm"

def fetch(path,url):
    if not path.exists():
        request=urllib.request.Request(url,headers={'User-Agent':'Open Stair Studio plan research'})
        with urllib.request.urlopen(request,timeout=45) as response:path.write_bytes(response.read())
    return path.read_bytes()

def family(name):
    for term,caption in [('double-quarter','twee kwartbordessen'),('double-winder','twee verdreven kwarten'),('loft-single-winder','compact verdreven kwart'),('single-winder','verdreven kwart'),('quarter-landing','kwartbordes'),('half-landing','halfslagbordes'),('straight','steektrap')]:
        if term in name:return caption
    raise ValueError(name)

def crop(im,box):
    w,h=im.size
    return im.crop(tuple(round(n*v) for n,v in zip(box,(w,h,w,h))))

def read_sheet(ocr,doc,page,heading,source,page_no):
    # Every accepted page has a separate full-size plan on the right.
    images=sorted(page.get_image_info(xrefs=True),key=lambda im:im['bbox'][0])
    if len(images)!=2 or images[-1]['width']<600 or images[-1]['height']<800 or images[-1]['bbox'][0]<page.rect.width*.40:return
    data=doc.extract_image(images[-1]['xref'])['image']
    im=Image.open(io.BytesIO(data)).convert('RGB')
    def read(box):
        ocr.SetImage(crop(im,box))
        return ' '.join(ocr.GetUTF8Text().split())
    floor=read((.045,.91,.84,.965))
    floor_mm=re.search(r'(\d{3,4})[.,]000\s*m',floor)
    if not floor_mm or not re.search(r'(?i)(height|floor)',floor):
        floor=read((.04,.88,.84,.985))
        floor_mm=re.search(r'(\d{3,4})[.,]000\s*m',floor)
    # The dimensioned orthographic panel is reliably distinguished from the 3D-only index
    # by its floor-height notation and multicolour dimension lines. Raster text is OCRed.
    if not floor_mm or not re.search(r'(?i)(height|floor)',floor):return
    box=crop(im,(.01,.07,.995,.905))
    if not any(b>r+35 or r>g+35 for r,g,b in box.resize((280,280)).getdata()):return
    ref=read((.45,.007,.995,.062)).replace('$','S').replace(' ','')
    base=Path(source).stem.lower()
    geom=family(base)
    hand='links' if '-lh-' in base else 'rechts' if '-rh-' in base else None
    evidence='Afzonderlijk bemaat bovenaanzicht op het rechterpaneel van het uitgeversblad. Modelreeks voor houten trappen.'
    head=heading
    if 'spacesaver' in base:head='Ruimtebesparende '+geom
    row=dict(id='stairplan-'+base+'-p'+str(page_no),title=head+' · blad '+str(page_no),source='Stairplan',url=source+'#page='+str(page_no),locator='Blad '+str(page_no)+' · rechter tekening',categories=['hout']+(['steektrap'] if geom=='steektrap' else []),geometry=geom,evidence=evidence,
        dimensionsMm={'floorHeight':int(floor_mm[1])},imageSha256=hashlib.sha256(data).hexdigest())
    # Fingerprint just the linework/dimensions: caption, model reference and logos do not identify a new plan.
    mask=ImageOps.grayscale(box).point(lambda v:255 if v<175 else 0)
    area=mask.getbbox();projected=mask.crop(area).resize((256,256),Image.Resampling.LANCZOS)
    row['drawingFingerprint']=hashlib.sha256(projected.tobytes()).hexdigest()
    if hand:row['handOfTurn' if geom!='steektrap' else 'railingSide']=hand
    if re.fullmatch(r'[A-Z0-9-]{2,34}',ref) and ref.startswith('S'):
        row['printedRefOcr']=ref
    return row

def scan(relative):
    url=urljoin(INDEX,relative)
    doc=pymupdf.open(stream=fetch(CACHE/Path(relative).name,url),filetype='pdf')
    name=Path(relative).stem.lower()
    geom=family(name)
    heading='Houten '+geom
    if 'with-handrails' in name:heading+=' met leuning'
    if 'no-handrails' in name:heading+=' zonder leuning'
    if '-rh-' in name or '-lh-' in name:heading+=' · '+('rechts' if '-rh-' in name else 'links')
    with tesserocr.PyTessBaseAPI(path=str(CACHE),lang='eng',psm=tesserocr.PSM.SINGLE_LINE) as ocr:
        return [r for i,pg in enumerate(doc,1) if (r:=read_sheet(ocr,doc,pg,heading,url,i))]

def main():
    CACHE.mkdir(parents=True,exist_ok=True)
    fetch(CACHE/'eng.traineddata','https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata')
    soup=BeautifulSoup(fetch(CACHE/'index.html',INDEX),'html.parser')
    links=sorted({a['href'] for a in soup.select('a[href]') if re.search(r'layouts.*pdf$',a['href'],re.I)})
    seen=set();rows=[]
    with ThreadPoolExecutor(max_workers=3) as pool:
        for collection in pool.map(scan,links):
            for r in collection:
                if r['drawingFingerprint'] not in seen:
                    rows.append(r)
                    seen.add(r['drawingFingerprint'])
    rows.sort(key=lambda r:(r['url'].split('#')[0],int(r['url'].split('=')[-1])))
    path=CACHE/'stairplan-records.json'
    path.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(len(rows),'distinct dimensional Stairplan sheets from',len(links),'catalogues')

if __name__=='__main__': main()
