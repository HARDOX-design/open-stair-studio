"""Index the published plan drawing in each De Vries DXF bundle, without redistributing CAD files.

uv run --python 3.12 --with requests --with beautifulsoup4 --with pymupdf python research/planatlas/nl/devries.py
"""
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
import hashlib
import io
import json
import os
from pathlib import Path
import re
from urllib.parse import urljoin
import zipfile

from bs4 import BeautifulSoup
import pymupdf
import requests


HERE = Path(__file__).resolve().parent
CACHE = Path(os.environ.get("TEMP", "/tmp")) / "oss-planatlas-nl"
CATALOGUE = "https://www.devriestrappen.nl/downloads/"
PROJECT = "https://roosdomtijhuis.nl/files/download/6841"


def download(name, url):
    file = CACHE/name
    if not file.exists():
        response = requests.get(url, timeout=30)
        response.raise_for_status()
        file.write_bytes(response.content)
    return file.read_bytes()


def inspect_lines(raw):
    lines = raw.decode("cp1252").splitlines()
    pairs = list(zip(lines[::2],lines[1::2]))
    start = pairs.index(("2","ENTITIES"))
    segments = []
    entity = {}
    for key,value in pairs[start+1:]:
        if key == "0":
            if entity.get("0") == "LINE":
                assert all(abs(float(entity.get(z,"0"))) < .001 for z in ("30","31"))
                a = (round(float(entity["10"]),2),round(float(entity["20"]),2))
                b = (round(float(entity["11"]),2),round(float(entity["21"]),2))
                segments.append((a,b,entity["8"]))
            if value == "ENDSEC":
                break
            entity = {}
        entity[key] = value
    layers = Counter(s[2] for s in segments)
    assert layers["LAYER1"] >= 50
    # Normalise translation, line order and reflections. Include all drawn elements
    # so open/closed assemblies with different construction drawings stay distinct.
    signatures = []
    for sx,sy in ((1,1),(-1,1),(1,-1),(-1,-1)):
        bounds = [(sx*x,sy*y) for a,b,_ in segments for x,y in (a,b)]
        left = min(x for x,y in bounds)
        bottom = min(y for x,y in bounds)
        values = []
        for a,b,layer in segments:
            ends = sorted((round(sx*x-left,2),round(sy*y-bottom,2)) for x,y in (a,b))
            values.append((layer,ends))
        signatures.append(hashlib.sha256(json.dumps(sorted(values)).encode()).hexdigest())
    return min(signatures), len(segments), layers


def bundle(url):
    basename = url.rsplit("/",1)[1]
    with zipfile.ZipFile(io.BytesIO(download(basename,url))) as z:
        plan, = [n for n in z.namelist() if n.lower().endswith(".dxf") and "plattegrond" in n.rsplit("/",1)[-1].lower()]
        model, = [n for n in z.namelist() if n.lower().endswith(".dxf") and n != plan]
        raw = z.read(plan)
    signature,count,layers = inspect_lines(raw)
    name = re.sub("(-DXF)?[.]zip$","",basename,flags=re.I)
    dims = re.search(r"[0-9]{3,4}(?:[- ]*x[- ]*[0-9]{3,4})+",name,re.I)
    family = name.partition("-")[0]
    return dict(id="devries-plan-"+name.lower(),title=name.replace("-"," "),source="De Vries Trappen",
                url=url,locator=plan,categories=["hout"]+(["steektrap"] if family=="Steektrap" else []),
                evidence="Het plattegrondbestand bevat een vlakke 2D-lijntekening van de houten trap. Dezelfde ZIP bevat een afzonderlijk 3D-model.",
                geometry=family,catalogueUrl=CATALOGUE,openingDimensionsMm=[int(v) for v in re.findall(r"\d+",dims[0])],
                dxf3dEntry=model,drawingSha256=hashlib.sha256(raw).hexdigest(),
                drawingFingerprint=signature,planLines=count,linesByLayer=layers)


def project_drawings():
    raw = download("project.pdf",PROJECT)
    file = pymupdf.open(stream=raw,filetype="pdf")
    rows = []
    for page,mark,form,app in ((1,"07V","dicht","Verdiepingstrap"),(3,"07Z","open","Zoldertrap")):
        sheet = file[page-1]
        labels = sheet.get_text().lower()
        assert mark.lower() in labels and "2900.0 mm" in labels and "220.0 mm" in labels and "45.0 mm" in labels
        rows.append(dict(id="devries-saref-1432228-"+mark.lower(),title=f"Saref-SB {mark} · {app} · {form}",
                         source="De Vries Trappen voor Bouwbedrijf Roosdom Tijhuis",url=PROJECT+"#page="+str(page),
                         locator=f"Dossier 1432228 · 25 juni 2018 · {mark} · blad 1",
                         categories=["hout"],geometry="tweekwart met recht tussenstuk",
                         evidence="Het projectblad toont de genummerde treden, bomen en de looplijn van de tweekwartstrap boven een afzonderlijke trapgattekening. De volgende pagina toont hetzelfde ontwerp in aanzicht.",
                         openingDimensionsMm=[2600,1200],dimensionsMm={"floorHeight":2900,"going":220,"rise":181.3,"wel":45},
                         execution=form,handOfPublishedDrawing="links",archiveSha256=hashlib.sha256(raw).hexdigest()))
    return rows


def main():
    CACHE.mkdir(exist_ok=True,parents=True)
    link_cache = CACHE/"links.json"
    if link_cache.exists():
        links = json.loads(link_cache.read_text(encoding="utf8"))
    else:
        doc = BeautifulSoup(download("downloads.html",CATALOGUE),"html.parser")
        links = [urljoin(CATALOGUE,a["href"]) for a in doc.select("a[href]")]
        link_cache.write_text(json.dumps(links),encoding="utf8")
    urls = sorted({u for u in links if u.lower().endswith(".zip") and "ifc" not in u.lower()})
    with ThreadPoolExecutor(max_workers=4) as workers:
        rows = {}
        for row in workers.map(bundle,urls):
            previous = rows.setdefault(row["drawingFingerprint"],row)
            if previous is not row:
                previous.setdefault("alsoPublishedAs",[]).append(dict(url=row["url"],locator=row["locator"]))
    output = list(rows.values()) + project_drawings()
    (HERE/"records.json").write_text(json.dumps(output,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    print(len(urls),"catalogusarchieven,",len(rows),"unieke plattegronden,",len(output),"inclusief projectbladen")


if __name__ == "__main__":
    main()
