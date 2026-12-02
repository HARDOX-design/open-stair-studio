# Houten trappen in bovenaanzicht

De [uitvoeringsvergelijking van houten trappen](uitvoeringsvergelijking.html) zet de zeven houten vluchtvormen uit Trapontwerp, de klassieke instap en de aanvullende houtuitvoeringen naast originele fabrikantmodellen, projectfoto’s en maatbladen. Open de HTML in een browser om de figuren en bronlinks te bekijken. De gekoppelde .oss.json-projecten zijn bewerkbaar in Studio. De maatvergelijking van de vloeraansluiting omvat beide wangprofielen, de tredebladen, het welstuk en de stootborden van de open en gesloten De Vries-steektrap.

Met `npm run verify:praktijk` zijn de modelcontroles en de actualiteit van de vergelijkingen te toetsen. Na een wijziging maakt `node research/planatlas/wood/vergelijk-uitvoering.mjs` de HTML opnieuw. [Bronmetingen van zeven IFC-bestanden](praktijkplattegronden.json) · [Opleggingen en bordessen](bordes-praktijk.md) · [Voorhout van verdreven trappen](winders-praktijk.md) · [Houten toegangstrappen](houten-componenten-praktijk.md)

De atlas bevat 1.341 te herleiden tekeningen, waaronder 213 steektrappen. Per record opent `url` het oorspronkelijke PDF-blad of het gebouwde project. Bij projectfoto’s en tekeningen van Pear Stairs opent `assetUrl` rechtstreeks het gekozen bovenaanzicht.

| Uitgever | Tekeningen | Herkomst |
|---|---:|---|
| Stairplan | 615 | Afzonderlijke maatbladen uit 30 gepubliceerde PDF-catalogi, inclusief apart getekende draairichtingen en leuninguitvoeringen. [Overzicht van de fabrikant](https://www.stairplan.com/stairplans.htm) |
| Pear Stairs | 726 | Geselecteerde bovenaanzichten uit de projectgalerijen van 663 gerealiseerde trappenprojecten. [Projectregister van de fabrikant](https://www.pearstairs.co.uk/casestudies/) |

De 615 catalogustekeningen omvatten 263 trappen met twee kwartbordessen, 110 met twee verdreven kwarten, 72 met kwartbordes, 51 steektrappen, 40 met compact verdreven kwart, 40 met standaard verdreven kwart en 39 met halfslagbordes. Een apart uitgegeven linker- of rechteruitvoering kan dezelfde buitenmaten hebben. Voor de projectgalerijen zijn de tekeningen op bovenaanzicht beoordeeld en zijn identieke rasters en identieke genormaliseerde afbeeldingen ontdubbeld. In de bronvermelding staat welk materiaal de fabrikant noemt voor de vlucht, treden, stootborden of bomen.

## De software met de tekeningen vergelijken

`node research/planatlas/wood/verify-straight.mjs` leest twee kalibratiebladen uit de Stairplan S-serie en controleert op de elf volgende tekeningen de projectie van de echte tredecontouren en de verdiepingshoogte. De elf ontwerpen bevatten 88 treden in totaal. De grootste afwijking bedraagt 0,000 mm.

`node research/planatlas/wood/verify-schedules.mjs` vergelijkt de hellingshoek uit de Open Stair Studio-rekenkern met de hoek op 259 projecttekeningen. Bij 257 bladen komt de hellingshoek uit de vermelde optrede en aantrede binnen 0,04° overeen. Bij 253 bladen past een geheel aantal gelijke optredes in de opgegeven verdiepingshoogte binnen 0,06 mm per optrede. De zeven tekeningen met een afwijking op minstens één vergelijking zijn apart gecontroleerd op het oorspronkelijke maatblad. Het script vermeldt de verschillen en de bron. Voor deze vergelijking is uitsluitend de maatvoering van de vlucht onderzocht.

Het Start-voorbeeld **Halfslag met bordes · Stairplan** gebruikt een vluchtbreedte van 858 mm, 62 mm ruimte tussen de vluchten en een bordesdiepte van 864 mm. De eerste retourtrede ligt 40 mm dichter bij de bordesachterkant dan de optredelijn van de inkomende vlucht. De twee gedrukte lengtematen van S5HL6N zijn linksom en rechtsom 1.979 en 2.192 mm. Vanaf de onderste neus liggen de zes retourneuzen achtereenvolgens op 1.155, 932, 709, 486, 263 en 40 mm. Het bordes ligt op 1.200 mm. De aantrede van 223 mm en de wel van 30 mm komen uit de rechte S-serie. [Links, blad 6](https://www.stairplan.com/stair-plan-pdfs/Stair-layouts-lh-half-landing-no-handrails.pdf#page=6) · [Rechts, blad 6](https://www.stairplan.com/stair-plan-pdfs/Stair-layouts-rh-half-landing-no-handrails.pdf#page=6)

`node research/planatlas/wood/verify-half-landing.mjs` opent het voorbeeldproject en vergelijkt alle elf tredeneuzen met de twee bronbladen. Het script meet vanaf de instap en vanaf de achterrand van het bordes. De grootste afwijking bij de zes bovenste treden is respectievelijk 2,13 en 2,54 mm. Eén pixel op die bladen is 1,97 mm. Astra mat zelfstandig de neuzen in de heropende IFC4-modellen en vond maximaal 1,97 mm verschil met zijn aflezing van de lijnmiddens.

De controle omvat ook 18 andere maatbladen uit de twee series. Daarvoor veranderen alleen de draairichting en het peil van het bordes. Beide gedrukte lengtematen kloppen op alle twintig bladen. De toegestane afwijking op de rasterlijnen is 3 mm op de twee referentiebladen en twee oorspronkelijke beeldpunten op de overige bladen. Een overschrijding laat de reguliere testsuite falen. [Meetresultaat per trede](halfslag-vergelijking.png) · [Bronmetingen van twintig maatbladen](half-landing-stations.json)

## Het bronregister opnieuw opbouwen

Voer vanaf de projectmap de volgende opdrachten uit. De eerste drie opdrachten hergebruiken de tijdelijke bronbestanden zodra deze beschikbaar zijn. Afbeeldingen, PDF’s en OCR-tussenresultaten staan in de systeemtempmap onder `oss-planatlas-wood`.

```sh
uv run --python 3.12 --with pymupdf --with pillow --with tesserocr --with beautifulsoup4 python research/planatlas/wood/stairplan.py
uv run --python 3.12 --with requests --with beautifulsoup4 --with pillow python research/planatlas/wood/pear.py
uv run --python 3.12 --with pillow --with tesserocr python research/planatlas/wood/pear-dimensions.py
uv run --python 3.12 python research/planatlas/wood/merge.py
uv run --python 3.12 --with pymupdf --with pillow --with numpy python research/planatlas/wood/measure-half-landings.py <map-met-de-twee-halfslag-pdfs>
```

`pear-review.json` bewaart de visuele beoordeling per bronafbeelding. Nieuw gevonden afbeeldingen komen pas in het register na deze beoordeling.
