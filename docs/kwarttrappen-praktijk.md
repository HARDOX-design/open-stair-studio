# Houten bovenkwart en onderkwart

Kies in **Start → Praktijkvoorbeelden** het bovenkwart of het onderkwart met hoekspil van De Vries. In **Trapontwerp → Verdrijving** kun je het ontwerp spiegelen, de buitenmaten wijzigen en elk van de zestien stootbordlijnen verschuiven of draaien. Onder **Spillen en tredeaansluitingen** stel je de doorsnede, positie, hoogte en insteek van de hoekspil in. **Vergelijk met andere leveranciers** toont de tredecontouren van het actuele ontwerp en een gekozen AA-trap op dezelfde schaal.

![Bovenkwart en onderkwart uit de heropende IFC4, met De Vries in overlay, aansluitdetails bij de hoekspil en de planvorm van twee AA-trappen](kwarttrappen-praktijk.png)

## Geometrie en werkplaats

De beide De Vries-projecten hebben een vloerhoogte van 3.000 mm, een optrede van 187,5 mm, rechte aantreden van 220 mm en een wel van 45 mm. De wangen en treden zijn 38 mm dik, de stootborden 13 mm. Onderstaande buitenmaten zijn gemodelleerde maten in het assenstelsel van de trap. X loopt in de richting van de onderste vlucht, Y in de richting van de bovenste vlucht. De catalogus benoemt de trapgatmaten. [Bovenkwart, origineel IFC](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Bovenkwart-Dicht-2100x2100x1000x1000-IFC.zip) · [Onderkwart, origineel IFC](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Onderkwart-Dicht-2200x2000x1000x1000-IFC.zip)

| Uitvoering | Buitenmaat X × Y (mm) | Hoekspil X × Y (mm) | Bovenkant spil (mm) | Contactlengte langs spil op trede 8 (mm) |
|---|---:|---:|---:|---:|
| Bovenkwart | 2.171,102 × 2.080 | 114 × 66 | 3.000 | 104,91 |
| Onderkwart | 2.071,242 × 2.180 | 66 × 114 | 3.087,322 | 90,02 |

In beide projecten sluiten trede 5 tot en met 11 op de spil aan. De zeven koppen ontstaan uit de snijpunten van hun eigen neus- en achterlijn met de spilvlakken. De nominale aansluiting is stuikend. Wie een insteek instelt, verandert daarmee de tredekop en de ontvangende spil. De positie van een stootbordlijn bepaalt ook de vorm van de twee aangrenzende tredebladen. Bij een verplaatsing die de lijnen buiten de spil laat kruisen meldt de app waar de contour ongeldig wordt.

De twee buitenwangen sluiten in de buitenhoek op elkaar aan met een kopsponning van 12 mm. De twee binnenwangen eindigen op de zijvlakken van de hoekspil. **Wangbladen** toont vier afzonderlijke planken met hun zaagcontour. De CNC-uitvoer freest eerst de sponning en daarna de buitencontour. Het freespad van de aansluitende koppen houdt rekening met de werkelijke positie van de sponningbodem en de spil. De referentie gebruikt een frees van Ø4 mm.

## Stootbordkop bij de spil

Bij stootbord 9 van het bovenkwart en stootbord 7 van het onderkwart steekt de achterste hoek van de oorspronkelijke plank voorbij de achterrand van de bovenliggende trede. Vanaf versie 0.13.35 snijdt de Studio de plank op die achterrand af. De 13 mm dikke plank sluit met de voorzijde over 38 mm hoogte tegen de vorige trede. De spilmaat en de voorzijden van de stootborden volgen de opgemeten referentie. [Bovenkwart, oorspronkelijk IFC-model](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Bovenkwart-Dicht-2100x2100x1000x1000-IFC.zip) · [Onderkwart, oorspronkelijk IFC-model](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Onderkwart-Dicht-2200x2000x1000x1000-IFC.zip)

| Onderdeel | Afgenomen oppervlak in bovenaanzicht | Lengte van de nieuwe zaagkant | Bovenkant van het stootbord |
|---|---:|---:|---:|
| BK-01-TD-09-SB | 1,157 mm² | 2,429 mm | 1.649,5 mm |
| OK-01-TD-07-SB | 120,386 mm² | 20,169 mm | 1.274,5 mm |

Op het stootbordblad staan de eindpunten van de snede in plankcoördinaten. DXF geeft de kant op de laag `OSS-SPILKOP-SNEDE`. In IFC4 en IFCX hoort de zaagkant tot de fysieke plank en benoemt `OSS_Stootbordkop` de bijbehorende boventrede. De toets herleest beide modellen linksom en rechtsom, vergelijkt de rode lijn op het afgedrukte blad met de DXF en reconstrueert het overblijvende hout uit de NC-programma’s van plank en trede. Zowel het standaardproject als de variant met wanghuizen heeft bij een randtolerantie van 0,001 mm volledig contact met de bovenliggende trede. [Onafhankelijke meting](../scripts/audit-devries-riser-corners.py)

## Andere leveranciers

Vanaf 0.13.30 zijn de zeven AA-uitvoeringen ook te openen als [bewerkbare projecten met eigen wanghuizen en CNC-uitvoer](aa-kwarttrappen.md).

Van AA Trappen zijn vier bovenkwarten en drie onderkwarten uit de gepubliceerde IFC-bestanden gemeten. De tabel geeft de omhulling van wangen, treden en welstuk. De kolom met schuine zaagranden volgt de daadwerkelijke tredebladen per niveau. De zeven open modellen hebben vijftien treden, een welstuk, één sluitbord en een optrede van 185 mm. Een rechte trede meet circa 902 mm breed. De geometrie van de tredekop overlapt de buitenwang 12 mm. [AA Trappen bovenkwarten](https://aatrappen.nl/downloads-bovenkwart-trappen/) · [AA Trappen onderkwarten](https://aatrappen.nl/downloads-onderkwart-trappen/)

| AA-model | Buitenmaat X × Y (mm) | Treden met schuine zaagrand | Wangen |
|---|---:|---|---:|
| BK-2418 | 2.437,69 × 1.817 | 7–12 | 4 |
| BK-3012 | 3.037,69 × 1.217 | 10–15 | 4 |
| BK-3110 | 3.257,69 × 1.007 | 11–15 | 3 |
| BK-3210 | 3.257,69 × 1.007 | 11–15 | 3 |
| OK-3010 | 1.257,69 × 3.017 | 1–6 | 4 |
| OK-3110 | 1.157,69 × 3.117 | 1–6 | 4 |
| OK-3210 | 1.057,69 × 3.217 | 1–5 | 4 |

BK-3110 en BK-3210 hebben verschillende leveranciersbestanden en dezelfde vijftien tredecontouren. In de app zijn alle zeven afzonderlijk te kiezen als vergelijkingsmodel. De rechter AA-weergave is een spiegeling van de geregistreerde broncontouren.

Stairplan publiceert voor de S3W36N drie verdreven treden, dertien optredes, een breedte van 860 mm over de wangen en 890 mm over de spillen. De spil is 90 × 90 mm. De fabriek biedt beide draairichtingen aan. Deze uitvoering staat in de app als maatvergelijking bij de AA-plattegronden. [Maatblad van Stairplan](https://www.tradestairs.com/acatalog/S3W36N_kite_winder_staircase.html)

StairBox toont in de montagehandleiding hoe verdreven treden in de wandwang en de spil worden geplaatst. Staircraft documenteert een uitvoering met een korte wang en een beugel aan de raveelbalk bij de bovenste draai. Zulke montagekeuzes vragen eigen onderdelen en bewerkingen. De uitgeleverde De Vries-voorbeelden volgen de zichtbare aansluitvlakken van hun bronmodel. [StairBox montage verdreven treden](https://www.stairbox.com/staircase-fitting-guide-winders.html) · [Staircraft montage bovenkwart](https://staircraftgroup.com/kb-post/top-winder-newel-post-installation-guide/)

## Controle van de vier uitwisselingen

Astra heeft de geschreven bestanden voor bovenkwart en onderkwart, linksom en rechtsom, opnieuw gelezen. Elke trap bevat 37 fysieke onderdelen in IFC4 en IFCX alpha. Daaronder vallen vijftien tredebladen, zestien stootborden, vier wangen, een hoekspil en een welstuk. De IFC4-bestanden doorstaan EXPRESS-validatie. De vier IFCX-bestanden zijn afzonderlijk samengesteld met de buildingSMART-compositor. In beide formaten zijn buitenmaten, draairichting, spilverbindingen en alle zestien paren van lijnverschuiving en draaihoek teruggelezen. De fabrikantbestanden voor links en rechts zijn per type byte-identiek. De geometrische referentie voor rechtsom is daarom de spiegeling van de gemeten linkertrap.

| Controle | Grootste afwijking of uitkomst voor de vier modellen |
|---|---:|
| Nominale tredecontour tegenover de fabrikant | 0,001450 mm |
| Stootbordcontour tegenover de fabrikant, met de twee gecorrigeerde zaagkanten op de boventrede bepaald | 0,000684 mm |
| Wangprofiel inclusief sponningdoorsnede tegenover de fabrikant | 0,000194 mm |
| Spilcontour tegenover de fabrikant | 0,000002 mm |
| Afwijking van de gesimuleerde gefreesde wangcontour | 0,041374 mm |
| Lokale freesvrijloop in een binnenhoek van een trede | 0,585856 mm |
| Digitale speling van de twaalf aansluitende wangkoppen | 0,000031–0,000113 mm |

De controle reconstrueert het overblijvende hout uit de geposte freesbanen. De gefreesde treden hebben bij een rekentolerantie van 0,001 mm een overlap van 0 mm² met de aansluitende wangen, spil en stootborden. Een fysieke proefbewerking moet de passing op de eigen machine en in de gekozen houtsoort uitwijzen.

Het werkpakket voor de gecorrigeerde aansluiting bevat de vier projecten met wanghuizen, de IFC4- en IFCX-modellen en de afzonderlijke werkbladen, DXF-contouren en CNC-programma’s van de betrokken plank en trede. Het CNC-opstelblad wijst de opspanning voor de spilzijde aan. [Werkpakket stootbordkoppen 0.13.35](../output/devries-stootbordkoppen/werkpakket-devries-stootbordkoppen.zip)

Het eerdere pakket uit versie 0.13.29 bevat de oorspronkelijke uitvoering van alle onderdelen, inclusief 60 tredeprogramma's, 16 wangprogramma's en 44 opspanningen voor schuine stootbordkoppen. [Archiefpakket 0.13.29](../examples/kwarttrappen-praktijk-029.zip)

## Reproduceren

Voer vanuit de projectmap de volgende opdrachten uit. Geef bij de bronmap de locatie van de uitgepakte IFC-bestanden van De Vries en bij de laatste optie het pad naar de buildingSMART IFCX-CLI. Het AA-meetscript haalt de fabrikantenbestanden op en bewaart ze in de opgegeven cachemap.

```sh
node scripts/export-open-tweekwart.mjs EXPORTMAP --kwarten
uv run --no-project --python 3.12 --with ifcopenshell --with shapely --with pytest python scripts/measure-devries-kwarten.py BRONMAP EXPORTMAP --express --ifcx-cli IFCX_CLI
uv run --no-project --python 3.12 --with ifcopenshell --with shapely python research/planatlas/wood/measure-aa-quarters.py AA_CACHEMAP
node scripts/verify-quarter-design-transfer.mjs
```

Voor de afzonderlijke stootbordkopproef schrijft de eerste opdracht de vier projecten en hun BIM-bestanden. De tweede opent de lokale Studio in headless Edge en downloadt de werkplaatsbestanden voor beide wanguitvoeringen. Vul voor STUDIO_URL het adres van de draaiende ontwikkelserver in.

```sh
node scripts/export-devries-riser-corners.mjs PROEFMAP
uv run --with playwright --with pymupdf --with ezdxf python scripts/verify-devries-riser-corner-sheets.py STUDIO_URL PROEFMAP --stock
uv run --with ifcopenshell --with shapely --with pymupdf python scripts/audit-devries-riser-corners.py PROEFMAP --originals BRONMAP --cam
```
