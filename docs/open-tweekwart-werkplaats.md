# Open tweekwartstrap van De Vries

Open in **Start → Praktijkvoorbeelden** het project **Open tweekwart · De Vries**. De trap heeft zestien optredes, vijf verdreven treden per kwart en vijf rechte treden ertussen. Het trapgat heet bij de leverancier 3160 × 1000 mm. De eigenlijke houten trap meet 3140 × 984,372 mm met een wel van 45 mm. De draairichting is instelbaar bij **Trapontwerp**. [Origineel IFC van De Vries](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Tweekwart-Open-3160x1000-IFC.zip)

## Trede 1 en de onderspil

![De vijftien tredecontouren, de keep van trede 1 en het zijaanzicht van de buitenwangen uit de De Vries-IFC en de heropende Studio-export](open-tweekwart-spil-en-wangen.png)

De neuslijnen, de posities van de spillen en de aansluitingen aan het smalle trede-einde zijn uit het open model gemeten. Het verplaatsen van de grens tussen trede 1 en 2 wijzigt beide zaagcontouren. In de referentiestand heeft trede 1 een haakse keep tegen twee zijden van de onderspil. De nominale contactlengten zijn 50,372 en 25,688 mm. De bron toont een stuiknaad. De insteekdiepte is daarom op nul gezet. Ook de andere vijf treden bij de onderspil en de zes treden bij de bovenspil zijn op hun contactvlakken gecontroleerd.

| Teruggelezen resultaat | Linksom en rechtsom |
|---|---|
| Alle 15 tredecontouren in IFC4 en IFCX | Grootste gemeten afstand tot de bron afgerond 0,0004 mm, bij trede 1 |
| Vier wangen in IFC4 en IFCX | Grootste gemeten contour- en bemonsterde oppervlakteafstand kleiner dan 0,00012 mm |
| Trede 1 in LinuxCNC, Ø4 mm | 47,54 en 22,86 mm vlak contact blijven over. De plaatselijke hoekontlasting geeft maximaal 0,586 mm extra ruimte |
| Vier wangprofielen in LinuxCNC, Ø4 mm | Grootste gemeten profielafwijking in de gesimuleerde sneden kleiner dan 0,040 mm |

De vergelijking gebruikt één vaste uitlijning voor de hele trap. Het origineel beschrijft de linkse uitvoering. De rechtse uitvoering is tegen de spiegeling van dat origineel gemeten. Beide BIM-formaten bevatten 23 afzonderlijke onderdelen per trap. IfcOpenShell controleerde beide IFC4-bestanden tegen het schema en de EXPRESS-regels, met nul meldingen. De digitale freesproef reconstrueert het resterende hout uit de werkelijke G-code en de freesdiameter. Een fysieke proefmontage is nog niet uitgevoerd.

## Bomen en werkplaats

De drie buitenwangen hebben afzonderlijke boven- en onderzaaglijnen. De lange buitenwang sluit aan beide uiteinden in een kopsponning van 12 mm. De rechte binnenwang sluit aan tegen de twee spillen. De vorm volgt de tredeverdeling, de buitenmaten en de ingestelde boomhoogte. Op verdiepingspeil sluit een welstuk van 876 × 58 × 38 mm met een sluitbord aan op de bovenste trede.

Kies een trede op het **Tredeblad** of een wang op **Wangbladen**. Onder **CNC** staan de nominale DXF-contour en het LinuxCNC-programma. De wang ligt met de trapzijde boven, de X-as volgt de nerf en Z0 ligt op het bovenvlak. Het programma freest de kopsponning vóór de doorgaande zaagsnede. Het voorbeeld gebruikt een frees van Ø4 mm. Een te grote frees voor de gekozen hoek blokkeert het wangprogramma.

Via **Infrezingen toevoegen** kun je de treden in de wangen laten. Dit maakt per wang een aanvullend huisprogramma en past de tredebladen aan. Voor de lange buitenwang zijn linksom en rechtsom de elf huizen van trede 3 tot en met 13 gecontroleerd. Het huisprogramma gebruikt in die proef een frees van Ø6 mm en bereikt 12 mm diepte in vier gangen. Frees de huizen vóór het uitzagen van de wang.

De exportbundel bevat per draairichting het bewerkbare project, IFC4, IFCX en voor elk van de vijftien treden en vier wangen de DXF, CAM-gegevens en G-code. [Werkplaatsbundel voor beide draairichtingen](../examples/open-tweekwart-de-vries-028.zip)

## Meting herhalen

Pak de originele IFC uit de bron-ZIP en geef het pad naar dat bestand mee. De audit controleert de SHA-256 van het origineel, de geometrie per onderdeel, de IFC-verbindingen, de DXF-lijnen en de gereconstrueerde freessneden.

```powershell
node scripts/export-open-tweekwart.mjs "$env:TEMP/open-tweekwart"
uv run --no-project --python 3.13 --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx python scripts/audit-open-workshop.py "C:/BIM/Tweekwart-Open-3160x1000_L.ifc" "$env:TEMP/open-tweekwart"
```
