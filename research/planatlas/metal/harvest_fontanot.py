"""Read the dimensioned Magia plans from Fontanot's published English catalogue.

Uses PyMuPDF. PDF page numbers are one-based. An illustrated pair of handed
plans with a shared width table counts once. Widths and permitted ranges are
reference data attached to that drawing rather than additional records.
"""
from pathlib import Path
from tempfile import gettempdir
from urllib.request import urlopen
import json
import re

import pymupdf

URL = "https://arke.dk/catalogue-staircase-magia-fontanot.pdf"


def plan(code, page, family, title, location, material, **extra):
    hybrid = material != "staal"
    categories = ["hout","staal"] if hybrid else ["staal"]
    if extra.get("planShape") == "I":
        categories.append("steektrap")
    return dict(id="fontanot-"+code,title=title,source="Fontanot",url=f"{URL}#page={page}",
                locator=f"Blad {page}, {location}",categories=categories,drawingFamily=family,
                treadMaterial=material,structuralMaterial="staal",
                evidence="Gepubliceerde configuratie met getekende treden en afleesbare maatvoering. "
                         + ("De treden zijn van berkenmultiplex op stalen dragers (productbladen 18, 48, 68 of 84)." if hybrid
                            else "Het productblad op pagina 40 specificeert de stalen trap met stalen treden."),
                **extra)


def cell_range(value):
    numbers = [10*int(x) for x in value.split("-")]
    return numbers if len(numbers)==2 else [numbers[0],numbers[0]]


def magia90(pdf):
    records = []
    page_risers = {70:11,71:11,72:12,73:12,74:12,76:13,77:13,78:13,80:15,81:15,82:15,83:15}
    seen = set()
    for page,risers in page_risers.items():
        words = pdf[page-1].get_text("words", sort=True)
        headers = [w for w in words if w[4]=="L" and any(
            t[4]=="(cm)" and 0 < t[0]-w[0] < 8 and abs(t[1]-w[1]) < 1 for t in words)]
        assert headers
        row_levels = sorted({round(h[1]) for h in headers})
        for idx,header in enumerate(headers):
            x,y = header[:2]
            row = row_levels.index(round(y)) + 1
            col = 1 + sum(other[0]<x and abs(other[1]-y)<1 for other in headers)
            cell = [w for w in words if x-1 <= w[0] < x+150 and y-1 < w[1] < y+39]
            keys = [w[4] for w in cell if abs(w[1]-y)<1 and w[4] in {"L","A","B","C"}]
            assert keys in (["L","A"],["L","A","C"],["L","A","B","C"])
            shape = {2:"I",3:"L",4:"U"}[len(keys)]
            options = []
            for width in ["90","80","70"]:
                baseline = next(w[1] for w in cell if w[4]==width and abs(w[0]-x)<13 and w[1]>y+1)
                values = [w[4] for w in sorted(cell,key=lambda w:w[0]) if abs(w[1]-baseline)<1]
                assert len(values)==len(keys) and values[0]==width and all(re.fullmatch(r"\d+(?:-\d+)?",v) for v in values)
                options.append({key:cell_range(value) for key,value in zip(keys,values)})
            signature = (risers,shape,json.dumps(options))
            assert signature not in seen, f"Repeated dimension row in {page}, {idx}"
            seen.add(signature)
            records.append(plan(f"magia90-{page}-{row}-{col}",page,"Magia90 / 90.Xtra",
                f"Magia90 · {risers} optredes · {shape} · {page}/{row}.{col}",f"rij {row}, kolom {col}, gepaard bovenaanzicht",
                "berkenmultiplex",risers=risers,planShape=shape,referenceRangesMm=options,
                dimensionNote="L = tredebreedte. A, B en C volgen de maatlijnen per getekend plan. De fabrikant rekent 20 mm wandspeling in de opgegeven omhullende maten."))
    return records


def main():
    cache = Path(gettempdir())/"oss-planatlas-metal"/"fontanot.pdf"
    cache.parent.mkdir(exist_ok=True,parents=True)
    if not cache.exists():
        with urlopen(URL,timeout=30) as response:
            cache.write_bytes(response.read())
    with pymupdf.open(cache) as pdf:
        records = magia90(pdf)
        # Transcription of the illustrated diameter rows and two riser columns.
        for family, drawings, landing_shapes, material in [
            ("Magia70",[(32,11,12),(33,13,15)],2,"berkenmultiplex"),
            ("Magia50",[(46,11,12),(47,13,15)],1,"staal")]:
            for page, first, second in drawings:
                assert f"{first} RISES" in pdf[page-1].get_text() and f"{second} RISES" in pdf[page-1].get_text()
                for risers in [first,second]:
                    for diameter in [1100,1300,1500]:
                        for landing in range(1,landing_shapes+1):
                            records.append(plan(f"{family.lower()}-{risers}-{diameter}-{landing}",page,family,
                              f"{family} · {diameter} mm · {risers} optredes · bordes {landing}",
                              f"kolom {risers} rises, diameter {diameter//10} cm, bordesvorm {landing}",material,
                              dimensionsMm={"diameter":diameter},risers=risers,planShape="spil"))
        for risers in [11,12,13,15]:
            for shape,breadth in [("I",640),("gebogen",900)]:
                records.append(plan(f"magia30-{risers}-{shape}",89,"Magia30 / 30.Xtra",
                    f"Magia30 · {risers} optredes · {shape}",f"kolom {risers} rises, {'bovenste figuur' if shape=='I' else 'gebogen spiegelpaar'}",
                    "berkenmultiplex",risers=risers,planShape=shape,dimensionsMm={"planWidth":breadth,"treadWidth":590}))
    assert len({r["id"] for r in records})==len(records)
    path=Path(__file__).with_name("records.json")
    previous=[r for r in json.loads(path.read_text(encoding="utf-8")) if not r["id"].startswith("fontanot-")]
    path.write_text(json.dumps(previous+records,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    print(f"{len(records)} afzonderlijke getekende configuraties; links/rechts, breedtevarianten en herhaalde leuningafwerkingen samengenomen.")


if __name__ == "__main__":
    main()
