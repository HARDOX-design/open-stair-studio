# Atlas van trapplattegronden

Open [de doorzoekbare atlas](index.html) in Edge, Chrome of Firefox. Kies een materiaal of trapvorm en open het oorspronkelijke blad bij de uitgever. De gebouwcontouren en projecties uit openbare 3D-modellen zijn ook offline te bekijken. Het atlasbestand bevat de meetgegevens, bronverwijzingen en voor iedere referentie de vindplaats op het blad.

## Dekking op 30 november 2026

<!-- count-start -->

| Variant | Tekeningen | Maatbladvarianten | Modelprojecties | Gebouwcontouren | Meetcontouren | Totaal | Tot 500 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hout | 1633 | 56 | 1 | 0 | 0 | 1690 | 0 |
| Glas | 46 | 0 | 1 | 0 | 0 | 47 | 453 |
| Staal | 271 | 298 | 0 | 0 | 0 | 569 | 0 |
| CLT | 17 | 0 | 1 | 0 | 0 | 18 | 482 |
| Steektrap | 255 | 288 | 1 | 0 | 0 | 544 | 0 |
| Vlizotrap | 23 | 66 | 0 | 0 | 0 | 89 | 411 |
| Trappenhuis | 11 | 0 | 0 | 2354 | 0 | 2365 | 0 |
| Beton | 553 | 0 | 0 | 0 | 1021 | 1574 | 0 |

In totaal 6.050 afzonderlijke bronrecords.

<!-- count-end -->

Een houten steektrap valt in twee categorieën. Een meetobject met alleen een omtrek geeft informatie over de beschikbare ruimte. Voor de tredeverdeling is een tekening met herkenbare trederanden of een 3D-model met afzonderlijke treden nodig. Een project kan apart uitgegeven linker- en rechteruitvoeringen bevatten. Bij maatbladvarianten is iedere uitvoering afzonderlijk door de uitgever aangeboden en blijft het tekenprincipe binnen de reeks vaak hetzelfde. Bij verbouwingen en octrooien kan het om een ontwerp gaan. De modaliteit en materiaalvermelding staan bij iedere bron.

## Houten steektrappen en bordestrappen

Voor Nederland zijn de DXF-archieven van De Vries geopend. Ze bevatten 90 geometrisch verschillende houten trapplattegronden, van rechte trappen tot tweekwartstrappen. Bij twee onderkwartmaten delen de open en dichte uitvoering de 2D-lijntekening. Twee aanvullende werkbladen voor een woningproject meten een trapgat van 2.600 × 1.200 mm en een wel van 45 mm. [Downloads De Vries Trappen](https://www.devriestrappen.nl/downloads/) · [Twee projecttekeningen van Roosdom Tijhuis](https://roosdomtijhuis.nl/files/download/6841) · [Eerdere contourtoets van de tweekwartstrap](../../docs/verdrijving-tweekwart.md)

De houtstudie omvat 615 afzonderlijke Stairplan-bladen en 726 tekeningen uit 663 projecten van Pear Stairs. Twee maatbladen dienden om de aantrede en eindtoeslag van een reeks steektrappen af te leiden. De 11 volgende bladen, samen 88 treden, kwamen op traploopmaat en verdiepingshoogte binnen 0,001 mm overeen. Op 257 van 259 Pear-tekeningen reproduceert de rekenkern de gepubliceerde hellingshoek binnen 0,04°. Bij 253 van 259 past de gepubliceerde optrede bij een geheel aantal gelijke optredes over de verdiepingshoogte, binnen 0,06 mm per optrede. De zeven bladen met een afwijking in minstens één vergelijking staan in de meetuitvoer. [Stairplan](https://www.stairplan.com/stairplans.htm) · [Pear Stairs](https://www.pearstairs.co.uk/casestudies/) · [Onderzoek hout](wood/README.md)

Het projectvoorbeeld voor S5HL6N gebruikt een bordes van 864 mm diep en een verspringing van 40 mm voor de retourvlucht. Bij een breedte van 1.778 mm en een bordespeil van 1.200 mm kloppen de beide gedrukte lengtematen linksom en rechtsom. De zes bovenste tredeneuzen liggen ten opzichte van de instap binnen 2,13 mm van de bemeten rasterlijnen. Vanaf de bordesachterkant is de grootste afwijking 2,54 mm. Dezelfde instellingen reproduceren ook de twee gedrukte lengtematen op 18 andere bladen van de fabrikant. Daarnaast komen in 263 catalogusbladen drie vluchten met twee afzonderlijke kwartbordessen voor. In de huidige houten ontwerpfamilies ontbreekt deze volledige indeling. [Linker bronblad](https://www.stairplan.com/stair-plan-pdfs/Stair-layouts-lh-half-landing-no-handrails.pdf#page=6) · [Rechter bronblad](https://www.stairplan.com/stair-plan-pdfs/Stair-layouts-rh-half-landing-no-handrails.pdf#page=6)

Bekijk [de posities van de elf gemeten tredeneuzen](wood/halfslag-vergelijking.png). Links staan de gemeten en gemodelleerde stations over elkaar. Rechts staat de afwijking per trede.

## Glas, staal en vlizotrappen

De acht genummerde glazen treden uit IPN-tekening CAN-03 zijn op breedte en hartafstand in de Studio-mesh gecontroleerd. De breedte is 1.100 mm, aantrede 300 mm en optrede 175 mm. Bij IAM Glasstep zijn twee glasbreedten van 1.050 en 1.150 mm, een glasdiepte van 260 mm en drie glaslagen gecontroleerd. Bij de Staircon-export van Rob Demaray zijn de horizontale bovenvlakken van alle vijftien treden uit het bronbestand gemeten. De vijftien neuzen volgen dezelfde steek en hoogte in Studio. De vijftien volle bronplaten meten 266,99 × 1.022,64 mm bij een aantrede van 254 mm. Met deze onafhankelijke instellingen blijven de neuzen op steek en overlappen de glasplaten in bovenaanzicht 12,99 mm. De test leest de plaatgeometrie terug uit IFC4 en IFCX. Ook het achtpuntige bovenvlak van de eindplaat is uit het GLB gemeten. Op peil 3.073,40 mm is het 79,52 mm diep en reikt het 38,10 mm over de vloerrand. De uitwisseltest opent IFC4 en IFCX, registreert iedere hoek ten opzichte van de eerste tredeneus en vergelijkt ook de oppervlakte van het bovenvlak. De lokale randberekening gebruikt de bovenste glasband van de gemodelleerde stoel. De bron legt de ontwerpbelasting, glasopbouw en randsterkte niet vast. Zonder opgegeven glasplaatdiepte geldt de automatische voeg van 5 mm. [IPN-ontwerp CAN-03](https://tesis.ipn.mx/jspui/bitstream/123456789/16758/1/Hotel%20Boutique%20Sekrety%20Gry.pdf#search=CAN-03) · [IAM Design](https://iamdesign.com/wp-content/uploads/iam_design_staircases.pdf#page=23) · [Glazen Staircon-bronmodel](https://sketchfab.com/3d-models/glass-tread-example-model-d0e2f691f2934a88acd851272632d29d)

Bij stalen spiltrappen zijn de uittredehoeken links- en rechtsom opgemeten in de 3D-klimlijn. De 33 Enzie-standaarddiagrammen blijven binnen 0,857° van de afgeronde bronhoek. Bij 25 van de 110 aanvullende Hybrid-diagrammen wijkt de gedrukte hoek af van de eigen tredeverdeling van de fabrikant. Hoekdiagrammen staan in een afzonderlijke meetset. Lapeyre publiceert stalen wisseltredentrappen met een rechte looplijn. Hun trapsteek ligt onder het instelbereik van de gewone stalen vlucht. De telling van steektrappen omvat ook dit expliciet herkenbare type. [Meetgegevens Enzie](metal/enzie-rotations.json) · [Lapeyre Stair](https://www.lapeyrestair.com/products/alternating-tread-stairs/)

Bij een sparing van 1.400 × 700 mm meet de kast op het Gorter-blad 1.390 × 685 mm. De stelruimte van de Studio-vlizotrap is nu per kopse kant en per langszijde instelbaar. Met 5 en 7,5 mm komt de kast exact op de bronmaat. In bestaande projecten is de standaard 8 en 10 mm per zijde. Onder 66 ontdubbelde FAKRO-artikelplannen vallen 63 sparingen binnen de huidige component. Drie korte openingen horen bij schaartrappen. Het bereik en de bewegingsbaan van een driedelige vouwladder verschillen van die van een schaartrap. Ook Scrigno en Comec publiceren bovenaanzichten met de sporten en de kast. [Gorter-kasttekening Large Plus](https://www.gortergroup.com/images/documentation/roof_stairs/drawings/scissor_stairs/large-plus-700x1400mm.pdf) · [FAKRO-voorbeeld](https://archispace.com/pl/search/variant/6716270f059e0de08b90c2b1) · [Scrigno](https://www.scrigno.com/wp-content/uploads/2024/12/CATALOGO-RETRATTILI-FR_ES.pdf#page=11) · [Comec](https://www.comec-industrie.fr/wp-content/uploads/sites/2/2024/07/04/comec-industrie-catalogue-2024-bd.pdf#page=123)

De staalcollectie bevat 43 werkplaatstekeningen uit de Japanse staalbouw en 193 getekende Fontanot-uitvoeringen. Bij Fontanot gaat het om twaalf volledig stalen uitvoeringen en 181 trappen met een stalen hoofdconstructie en berkenmultiplex treden. Bij de glastrappen zijn onder meer elf van boven getekende, door de fabrikant toegelaten Akura-opstellingen opgenomen. De bevestigingsdetails en doorgekruiste opstellingen zijn bij die telling overgeslagen. [Ikegami Tekko](https://ikete.com/sekouzu/) · [Fontanot](https://arke.dk/catalogue-staircase-magia-fontanot.pdf#page=70) · [Mobirolo Akura Glass](https://www.mobirolo.com/2013/%28280716114816%29AKURA_GLASS_28072016.pdf#page=1)

## CLT en prefab beton

Bij Matt’s Place meet de CLT-trede 279,4 mm in de looprichting bij 254 mm aantrede en 25,4 mm wel. De afzonderlijke CLT-instelling werkt door in de geometrie, het werkblad, CSV, IFC4 en IFCX. In beide BIM-formaten zijn de zestien afzonderlijke plaatlichamen teruggelezen. De fabrieks-IFC van betontrap STR#1201 geeft 1.200 mm breedte, 220 mm aantrede, 187,5 mm optrede en 3.000 mm hoogte. Deze maten kloppen in Studio. De bronlengte inclusief de uiteinden is 3.520 mm, tegenover 3.678 mm met de standaard kopschouder en oplegnokken van Studio. Deze controles betreffen de geometrie. [Bron-IFC prefab beton](https://prefabbetononline.nl/storage/STR-trap-met-schrobranden-16-treden-1200-breed.ifc.zip) · [Gebruikte CLT- en betontekeningen](massief/README.md)

## Doorsneden en passing in bestaande gebouwen

Uit Swiss Dwellings v3 zijn de contour van de trapruimte en de bijbehorende trapvlakken op hetzelfde blad en dezelfde verdieping gekoppeld. Per gebouw is één bronplan geselecteerd. Voor 2.354 gebouwen zijn de bronligging en een doelbewuste verschuiving van 350 mm in X en −225 mm in Y doorgerekend. De onafhankelijke GEOS-vergelijking gaf 4.407 eenduidige gevallen. De Studio-passingstoets kwam bij alle 4.407 tot dezelfde uitkomst. Bij 301 vergelijkingen ligt de grens binnen de gekozen 0,25 mm onzekerheidsband. De proeven gebruiken een 10 mm hoge rekendoorsnede voor een 2D-bron. Een overschrijding van een in de dataset afgebakende ruimte is op zichzelf geen bouwkundige afkeuring. [Archilyse AG, Swiss Dwellings v3, CC BY 4.0](https://zenodo.org/records/7788422) · [Uitkomsten](footprint-results.json)

Uit de Berlijnse Straßenbefahrung zijn 1.021 afzonderlijke ingemeten betontrappen met ten minste twee geregistreerde treden gekozen. Als twee aangrenzende driehoeken hun gemeenschappelijke rand in omgekeerde richting doorliepen, konden hun snijpunten aan weerszijden van de afrondingsgrens vallen. Voorheen sloten daardoor 264 Berlijnse doorsneden niet en leidde de Zwitserse toets bij 197 proefliggingen tot een onbekende uitslag. De snijpuntberekening gebruikt nu voor beide driehoeken hetzelfde lage beginpunt; de modeltolerantie is gelijk gebleven. Alle Berlijnse doorsneden sluiten en de grootste omtrekafwijking is 0,040 mm. De maximale oppervlakteafwijking is 0,00168 m². [Geoportal Berlin, Straßenbefahrung 2014](https://daten.berlin.de/datensaetze/strassenbefahrung-2014-wfs-a6b235f6) · [Attribuutspecificatie p. 15–16](https://fbinter.stadt-berlin.de/fb_daten/beschreibung/datenformatbeschreibung/Datenformatbeschreibung_Stra%C3%9Fenbefahrung_2014.pdf)

## Waar nog bronmateriaal ontbreekt

Bij Lapeyre zijn 288 afzonderlijke stalen wisseltrede-artikelen met de afgedrukte maatvoering bewaard in het bronregister. Tijdens het ophalen van volgende maatbladen traden time-outs op. Het register bevat uitsluitend de maatbladen waarvan de inhoud kon worden gelezen. De bronlink kan daardoor ook bij openen tijdelijk onbereikbaar zijn.

Voor glas, CLT en vlizotrappen blijft de verzameling onder 500 per variant. Bij glas en CLT zijn materiaalverklaringen gekruist met het blad of het model van dezelfde trap. Een gebouw met kruislaaghouten vloeren kan bijvoorbeeld een betonnen trappenkern hebben. Voor vlizotrappen zijn meerdere fabrikantbladen uitsluitend een zijaanzicht, een luikrechthoek of een uitzwaaidiagram. De plattegronden in de atlas tonen ook een zichtbaar traponderdeel. Beschikbare bovenaanzichten, afzonderlijke maatbladvarianten en uit 3D-bronnen berekende projecties staan in de dekkingstabel apart.

## Herhalen

Voer vanuit de hoofdmap de volgende opdrachten uit. De geometrische controles gebruiken de bewaarde bronmetingen en werken offline. De gewone testopdracht `npm run verify` voert de atlasproeven ook uit bij een releasebuild. De vergelijking van de houten retourvlucht controleert de twee lengtematen en elke tredeneus in beide draairichtingen.

```sh
npm run verify:planatlas
node research/planatlas/wood/verify-half-landing.mjs
uv run --python 3.12 python research/planatlas/build.py
uv run --python 3.12 --with playwright python research/planatlas/check-atlas.py
```

De aanvullende gevoeligheidsproef rekent 500 CLT-, 500 glas- en 504 vlizoconfiguraties door. De CLT-proeven variëren vorm, draairichting, neuspositie, wel en breedte. Voor glas worden onder andere de werkelijke neusafstand, glaspakketdikte en breedte gemeten. Bij vlizotrappen worden de 63 bruikbare FAKRO-sparingen in vier werkstanden op twee gekozen hoogten getoetst. Dit zijn lokale softwareproeven. De tabel hierboven telt uitsluitend de externe bronvoorbeelden.

De ruwe fabrieks-PDF’s en projectfoto’s blijven bij de uitgevers. Bij online bronnen kan het downloadbeleid wijzigen. De gemeentelijke Sydney-tekening is via de openbare documentindex onderzocht; bij rechtstreeks downloaden gaf de gemeente HTTP 403. De scripts in de bronmappen beschrijven de selectie. De collectoren voor Swiss Dwellings en Berlijn nemen respectievelijk de originele `geometries.csv` en de volledige EPSG:25833-GeoJSON van de WFS als invoer. De broncoördinaten zijn per object naar een lokale oorsprong verplaatst en naar millimeters omgerekend. De Zwitserse afgeleide data vallen onder CC BY 4.0.
