"""Read public project and gallery links from the Pear Stairs case-study index.
Images stay in the local temporary cache. A record is published only for the
specific plan image independently selected in pear-review.json.
uv run --python 3.12 --with requests --with beautifulsoup4 --with pillow python pear.py
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import os
from pathlib import Path
import re
import threading
import time
from urllib.parse import urlsplit,quote,unquote
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw,ImageOps
import requests

HERE=Path(__file__).resolve().parent
BASE='https://www.pearstairs.co.uk/casestudies/'
CACHE=Path(os.environ.get('TEMP','/tmp'))/'oss-planatlas-wood'/'pear'
CACHE.mkdir(exist_ok=True,parents=True)
SESSION=threading.local()
def fetch(url):
    filename=CACHE/hashlib.sha256(url.encode()).hexdigest()
    if filename.exists():return filename.read_bytes()
    if not hasattr(SESSION,'http'):
        SESSION.http=requests.Session()
        SESSION.http.headers['User-Agent']='Open Stair Studio plan research (public project drawings)'
    response=SESSION.http.get(url,timeout=(8,25))
    if response.status_code==429:time.sleep(10)
    response.raise_for_status()
    filename.write_bytes(response.content)
    return response.content
def soup(url):return BeautifulSoup(fetch(url),'html.parser')
def index_urls(url):
    s=soup(url)
    return {a['href']:a.parent.parent.select_one('.title').get_text(' ',strip=True) for a in s.select('.casestudy .thumbnail a') if a.parent.parent.select_one('.title')}
def project(item):
    url,title=item
    s=soup(url)
    desc=s.select_one('.casestudy-description')
    if not desc:return None
    return dict(title=title,url=url,description=desc.get_text(' ',strip=True),images=[{'url':a['href'],'thumb':a.img['src']} for a in s.select('a.gallery-image[href]') if a.img and 'src' in a.img.attrs])

WOOD=r'\b(?:softwood|hardwood|solid wood|wooden|timber|oak|pine|hemlock|sapele|ash|walnut|birch|beech|plywood|ply|mdf|redwood|whitewood|tulipwood|maple|iroko|meranti|larch|cedar)\b'
PART=r'\b(?:stair(?:case|way|s)?s?|treads?|strings?|risers?|flights?|winders?)\b'
QUAL=r'(?:double|single|winder|winders|quarter|landing|half|turn|straight|cut|open|closed|riser|cut-string|closed-string|open-riser|bracketed|and|curved|curtail|feature|stopped|bullnose|american|white|solid|d-end|kite|lower|upper|centre|central|housed|main|spiral|external|spacesaver|dog-leg|straight-flight|elegant|compact)'
LINK=r'(?:is|are|were|all|made|in|from|of|entirely|constructed|was|manufactured|using|black|american|solid|white|treated|completely|being|crafted|selected|built)'
PATTERNS=[WOOD+r'[ ,/-]+'+PART, WOOD+r'(?:[ ,/-]+'+QUAL+r'){1,4}?[ ,/-]+'+PART,
    PART+r'(?:[ ,]+design)?(?:[ ,]+'+LINK+r'){1,6}?\s+'+WOOD,
    r'(?:manufactured|made|crafted|constructed)(?:[ ,]+'+LINK+r'){1,5}?\s+'+WOOD+r',?\s+(?:this|the)(?:[ ,/-]+'+QUAL+r'){0,4}?[ ,/-]+'+PART]

def material_proof(text):
    for pattern in PATTERNS:
        for hit in re.finditer(pattern,text,re.I):
            following=text[hit.end():]
            if not re.match(r'[ -]+(?:handrails?|newels?|caps?|posts?|spindles?|balustrades?|finishes|stain|effect|banister|flooring)',following,re.I):
                return hit[0]
    return None

def candidate_info(item):
    key,title,url,asset,proof=item;src=asset['url']
    try:
        data=fetch(src);im=Image.open(io.BytesIO(data)).convert('RGB')
    except (ValueError,OSError,requests.RequestException):return None
    if min(im.size)<180:return None
    im.thumbnail((172,152))
    paper=Image.new('RGB',(172,152),'white')
    paper.paste(im,((172-im.width)//2,(152-im.height)//2))
    # Keep original file hash as well as a normalized linework fingerprint.
    normalized=ImageOps.grayscale(im).resize((150,150)).point(lambda v:255 if v<175 else 0)
    digest=hashlib.sha256(normalized.tobytes()).hexdigest()
    thumb=CACHE/(key+'.png');paper.save(thumb)
    return {'key':key,'title':title,'url':url,'assetUrl':requests.utils.requote_uri(src),'materialEvidence':proof,'imageSha256':hashlib.sha256(data).hexdigest(),'drawingFingerprint':digest}

def main():
    paths={a['href'] for a in soup(BASE).select('a[href]') if a['href'].startswith(BASE+'?p=')}|{BASE}
    cases={}
    with ThreadPoolExecutor(4) as pool:
        for links in pool.map(index_urls,sorted(paths)):cases.update(links)
        projects=[r for r in pool.map(project,cases.items()) if r]
    (CACHE/'cases.jsonl').write_text('\n'.join(json.dumps(c,ensure_ascii=False) for c in projects)+'\n',encoding='utf8')
    candidates=[]
    for case in sorted(projects,key=lambda c:c['url']):
        proof=material_proof(case['description']) or material_proof(case['title'])
        if not proof:continue
        for asset in case['images']:
            name=unquote(urlsplit(asset['url']).path.split('/')[-1]).lower()
            if re.search(r'plan|2d|top.?view|drawing',name):
                code=re.search(r'casestudy-(\d+)',case['url'])
                if not code:continue
                key=f"{int(code[1]):04d}-"+hashlib.sha256(asset['url'].encode()).hexdigest()[:6]
                candidates.append((key,case['title'],case['url'],asset,proof))
    with ThreadPoolExecutor(4) as pool:
        rows=sorted((r for r in pool.map(candidate_info,candidates) if r),key=lambda r:r['key'])
    (CACHE/'review-data.json').write_text(json.dumps(rows,ensure_ascii=False),encoding='utf8')
    # Contact sheets keep the original aspect ratio and identify each image by a stable key.
    for start in range(0,len(rows),48):
        sheet=Image.new('RGB',(8*174,6*166),'#ddd');pen=ImageDraw.Draw(sheet)
        for n,row in enumerate(rows[start:start+48]):
            x=(n%8)*174;y=(n//8)*166
            sheet.paste(Image.open(CACHE/(row['key']+'.png')),(x,y))
            pen.text((x+2,y+151),f"{start+n+1} {row['key']}",fill='black')
        sheet.save(CACHE/f'review-{start//48:02d}.jpg',quality=85)
    print(len(rows),'project images for top-view inspection',flush=True)
    review=HERE/'pear-review.json'
    if review.exists():
        verdict=json.loads(review.read_text(encoding='utf8'))
        result=[];seen=set()
        for r in rows:
            geometry=verdict.get(r['key'])
            if not geometry or r['imageSha256'] in seen or r['drawingFingerprint'] in seen:continue
            seen.update([r['imageSha256'],r['drawingFingerprint']])
            result.append(dict(id='pear-'+r['key'],title=r['title'],source='Pear Stairs',url=r['url'],assetUrl=r['assetUrl'],locator='Projectgalerij, directe tekening in assetUrl',categories=['hout']+(['steektrap'] if geometry=='steektrap' else []),geometry=geometry,evidence='Bovenaanzicht geïdentificeerd op projecttekening. Materiaalvermelding voor de trap, boom of trede staat op de projectpagina.',materialEvidence=r['materialEvidence'],imageSha256=r['imageSha256'],drawingFingerprint=r['drawingFingerprint']))
        (CACHE.parent/'pear-records.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
        print(len(result),'reviewed drawings')
if __name__=='__main__': main()
