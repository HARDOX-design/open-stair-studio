"""Validate the source registers and build the standalone Dutch research atlas."""
import base64
import collections
import gzip
import json
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
CATEGORIES = ('hout', 'glas', 'staal', 'clt', 'steektrap', 'vlizotrap', 'trappenhuis', 'beton')
KINDS = ('tekening', 'maatbladvariant', 'modelprojectie', 'gebouwcontour', 'meetcontour')


def build():
    rows, identifiers, references = [], set(), set()
    for path in sorted(ROOT.glob('*/records.json')):
        for raw in json.loads(path.read_text(encoding='utf-8-sig')):
            row = dict(raw)
            for key in ('id', 'title', 'source', 'url', 'locator', 'categories', 'evidence'):
                if not row.get(key):
                    raise ValueError(f'{path.name}: missing {key} in {row.get("id")}')
            if row['id'] in identifiers or not set(row['categories']).issubset(CATEGORIES):
                raise ValueError(f'Invalid category or duplicate identifier: {row["id"]}')
            for key in ('url', 'assetUrl', 'drawingUrl', 'materialSource', 'sourcePage'):
                if key in row and urlsplit(row[key]).scheme not in ('http', 'https'):
                    raise ValueError(f'Invalid {key} in {row["id"]}')
            citation = (row['url'], row['locator'])
            if citation in references:
                raise ValueError(f'Duplicate drawing reference: {citation}')
            identifiers.add(row['id'])
            references.add(citation)
            row.setdefault('countKind', 'tekening')
            if row['countKind'] not in KINDS or len(set(row['categories'])) != len(row['categories']):
                raise ValueError(f'Invalid counting rule: {row["id"]}')
            rows.append(row)
    counts = {c: dict(collections.Counter(row['countKind'] for row in rows if c in row['categories'])) for c in CATEGORIES}
    summary = {'distinctRecords': len(rows), 'byKind': dict(collections.Counter(row['countKind'] for row in rows)), 'byCategory': counts}
    payload = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode()
    encoded = base64.b64encode(gzip.compress(payload, mtime=0)).decode('ascii')
    template = ROOT.joinpath('atlas.template.html').read_text(encoding='utf-8')
    if template.count('{{CATALOG_DATA}}') != 1:
        raise ValueError('Expected one embedded dataset')
    ROOT.joinpath('index.html').write_text(template.replace('{{CATALOG_DATA}}', encoded), encoding='utf-8')
    ROOT.joinpath('summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    lines = ['| Variant | Tekeningen | Maatbladvarianten | Modelprojecties | Gebouwcontouren | Meetcontouren | Totaal | Tot 500 |',
             '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |']
    for category, numbers in counts.items():
        total = sum(numbers.values())
        name = 'CLT' if category == 'clt' else category.capitalize()
        values = [*map(lambda k: numbers.get(k, 0), KINDS), total, max(0, 500-total)]
        lines.append('| '+name+' | '+' | '.join(map(str, values))+' |')
    lines.append(f'\nIn totaal {len(rows):,} afzonderlijke bronrecords.'.replace(',', '.'))
    readme = ROOT/'README.md'
    content = readme.read_text(encoding='utf-8')
    before, start, tail = content.partition('<!-- count-start -->')
    _, end, after = tail.partition('<!-- count-end -->')
    if not start or not end:
        raise ValueError('Count table markers missing in README')
    readme.write_text(before+start+'\n\n'+'\n'.join(lines)+'\n\n'+end+after,encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    build()
