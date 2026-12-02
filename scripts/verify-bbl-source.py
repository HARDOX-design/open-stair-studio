# /// script
# dependencies = ["requests"]
# ///
"""Compare the active Bbl tables with the app profiles at a given date."""
import argparse
from datetime import date
from decimal import Decimal
import json
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree as ET
import requests

BASE = 'https://repository.officiele-overheidspublicaties.nl/bwb/BWBR0041297/'
FIELDS = {
    'Minimum breedte van de trap': 'minWidth',
    'Minimum vrije hoogte boven de trap': 'minHeadroom',
    'Minimum aantrede ter plaatse van de klimlijn, gemeten loodrecht op de voorkant van de trede': 'minGoing',
    'Maximum hoogte van een optrede': 'maxRise',
    'Minimum breedte van het tredevlak, gemeten loodrecht op de voorkant van dat vlak': 'minEnd',
    'Minimum breedte van het tredevlak ter plaatse van de klimlijn, gemeten loodrecht op de voorkant van dat vlak': 'minTreadDepth',
    'Minimum afstand van de klimlijn tot de zijkanten van de trap': 'minWalkline'
}

def fetch(url):
    response = requests.get(url, timeout=40)
    response.raise_for_status()
    return ET.fromstring(response.content)

def official_version(day):
    manifest = fetch(BASE + 'manifest.xml')
    for item in manifest.findall('expression'):
        start = item.findtext('metadata/datum_inwerkingtreding')
        end = item.findtext('metadata/einddatum')
        if start <= day <= (end or '9999-12-31') and item.findtext('metadata/zichtdatum_eind') == '9999-12-31':
            label = item.attrib['label']
            return BASE + label + '/xml/BWBR0041297_' + label + '.xml'
    raise ValueError(f'Geen gepubliceerde geldige versie gevonden voor {day}.')

def content(el):
    return ' '.join(' '.join(el.itertext()).split())

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--date', type=date.fromisoformat, default=date.today())
    args = parser.parse_args()
    version = official_version(args.date.isoformat())
    law = fetch(version)
    js = "import {ruleProfiles} from './src/bbl-profiles.js'; console.log(JSON.stringify(ruleProfiles))"
    output = subprocess.check_output(['node','--input-type=module','-e',js],cwd=Path(__file__).resolve().parents[1], encoding='utf8')
    profiles = {row['id']:row for row in json.loads(output)}
    by_article = {a.findtext('kop/nr'):a for a in law.iter('artikel')}
    checks = 0
    for article_id, columns in [('3.20',[['NL_EXISTING','NL_PRIVATE_HOME']]),
                                ('4.26',[['NL_NEW_HOME'],['NL_NEW_GENERAL'],['NL_NEW_EGRESS']])]:
        seen=set()
        rows = by_article[article_id].findall('.//table/tgroup/tbody/row')
        for row in rows:
            title, *values = [content(e) for e in row.findall('entry')]
            field = FIELDS[title]
            if field in seen:
                raise ValueError(f'Dubbele bronrij {article_id} {field}')
            seen.add(field)
            for value, ids in zip(values, columns, strict=True):
                match = re.fullmatch(r'(\d+(?:,\d+)?) m', value)
                if not match:
                    raise ValueError(f'Bronformaat gewijzigd bij {title}: {value}')
                mm = Decimal(match[1].replace(',','.')) * 1000
                for profile_id in ids:
                    actual = profiles[profile_id].get(field)
                    if actual != mm:
                        raise ValueError(f'{profile_id} {field}: Studio {actual} mm; Bbl {mm} mm')
                    checks += 1
        for ids in columns:
            for profile_id in ids:
                expected={field for field in FIELDS.values() if profiles[profile_id].get(field) is not None}
                if seen != expected:
                    raise ValueError(f'{profile_id}: ontbrekende of extra tabelrij {seen ^ expected}')
    print(f'{checks} maatwaarden komen overeen met tabellen 3.20 en 4.26 op {args.date}.\n{version}')

if __name__ == '__main__':
    main()
