# IFCX-projecten uit Open Stair Studio

## Opslaan en uitwisselen

**Opslaan** maakt een download van de huidige invoer. Controleer bij een melding over ontbrekende geometrie de ontwerpgegevens en exporteer opnieuw. Een leeg project of een ontwerp met een ongeldige geometrie kan bewaard blijven zonder 3D-model. Bij een fout in de assemblage kan de hele opstelling ontbreken. Gebruik zo'n bestand alleen om in Stair Studio verder te ontwerpen.

**BIM → IFCX Explorer ZIP** verpakt de IFCX met het schema en de SHA-256-controlesommen volgens het Explorer-projectprofiel 0.1. Open de ZIP in Explorer en de losse IFCX in Open BIM Suite. Bewerk de trap in Stair Studio. De ZIP-export stopt bij ontbrekende geometrie of externe imports waarvoor geen lokaal bestand beschikbaar is. Gewoon opslaan behoudt de externe verwijzingen. Het bestandsvoorbeeld in Stair Studio projecteert rechtstreeks de meshpunten in XY en is geen algemene IFCX-compositor.

## Gegevensmodel

De [schemadefinities](https://github.com/OpenAEC-Foundation/ifcx-schema/blob/main/parts/open-stair-studio.ifcx) staan ook in `src/stair-schema.json`. De applicatie importeert [OpenAEC 2026.52.0](https://github.com/OpenAEC-Foundation/ifcx-schema/releases/tag/v2026.52.0) via een vaste URI. De ongewijzigde release in `public/ifcx` valt onder de meegeleverde MPL-2.0. Deze release bevat de nieuwe trapbegrippen nog niet. Daarom staan ze voorlopig in de lokale schemas van elk project.

| Attribuut | Gebruik |
| --- | --- |
| `openaec::stair::project` | Formaat 1.0, invoer in mm, projectinstellingen, trappenhuis, engineering en productie. De lijst instances bewaart de volgorde. |
| `openaec::stair::definition` | Familie en parameters. Gelijke parameterreeksen kunnen één definitie delen. |
| `openaec::stair::instance` | Verwijzing naar de definitie, rol, merk en plaatsingsgegevens en waar beschikbaar het productpad. De hoofdtrap gebruikt de BIM-oorsprong van het project. |
| `openaec::stair::element` | Afgeleide productgegevens met GlobalId. Materiaal, classificaties, eigenschappen en relaties zijn afhankelijk van het object. |

De IFC4-hierarchie en `openaec::ifc4` blijven beschikbaar. De driehoeken staan in wereldcoördinaten in meters met Z omhoog. Pas de ontwerpplaatsing niet opnieuw toe op deze meshes. Na heropenen berekent Stair Studio geometrie, stuklijst en freesbanen opnieuw. De parameters zijn leesbare objecten. De volledige veldvalidatie gebeurt in de projectlezer.

## Regressiecontrole

Voer vanaf de projectmap `node scripts/verify-ifcx-project.mjs output/ifcx-project` uit. Het script maakt een bewerkbaar bestand en een Explorer-pakket per proef. Het controleert ook bewerken, dubbele opslag, externe attributen, ongeldige invoer, een leeg project, identiteiten bij verplaatsing en beide draairichtingen voor de stuklijst en tredefreesbanen.

| Proef | Selecteerbare meshes | Driehoeken |
| --- | ---: | ---: |
| straight, steektrap van 880 × 3.000 mm | 33 | 404 |
| winder, bovenkwart De Vries | 37 | 1.054 |
| pair, twee stalen trappen waarvan één 90° gedraaid | 176 | 9.760 |

De uitwisseling is vergeleken met de IFCX-lezer van Open BIM Suite en de pakketlezer en viewerfuncties van IFCX Explorer. Deze proef vergelijkt aantallen en wereldgrenzen. Hij bewijst geen parametrische teruglevering vanuit die twee programma's.

Voor de interfaceproef gebruik je `uv run --with playwright python scripts/verify-ifcx-ui.py http://127.0.0.1:5173` bij een draaiende ontwikkelserver. De test wijzigt de hoogte naar 3.020 mm, bewaart onder een nieuwe naam, opent het resultaat en downloadt een Explorer-pakket. Met de omgevingsvariabele `OSS_IFCX_TEST_OUTPUT` bewaar je de twee bestanden voor verdere controle.
