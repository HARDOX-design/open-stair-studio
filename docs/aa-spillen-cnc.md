# Spillen frezen voor de kwarttrappen van AA

Kies in **Start → Praktijkvoorbeelden** een AA-bovenkwart of -onderkwart. Open **Houtdetails**, kies bij **Onderdeelgroep** de **Spillen** en selecteer het onderdeelmerk. Bij eenzelfde model kan de aankomststijl andere huizen hebben dan de hoekspil. De vier aanzichten op het blad horen bij de gekozen spil. [Fabrieksmodellen bovenkwart](https://aatrappen.nl/downloads-bovenkwart-trappen/) · [Fabrieksmodellen onderkwart](https://aatrappen.nl/downloads-onderkwart-trappen/)

## Opstellen vanaf het werkblad

1. Gebruik een op lengte en profiel gebrachte stijl. De referentie voor Y0 is de theoretische kant vóór de kantbreking. Bij **Spil frezen** toont de kopdoorsnede welk vlak boven ligt en welk uiteinde van het vlak als Y0 geldt.
2. Stel voor ieder gekozen vlak G54 in. X0 ligt op de voet van de spil en X+ wijst naar de kop. Z0 ligt op het nominale bovenvlak. De tabel geeft de onder- en bovengrens van elk huis vanaf de voet en de maximale freesdiepte op dat vlak. [Werkstukcoördinaten in LinuxCNC](https://linuxcnc.org/docs/stable/html/gcode/coordinates.html)
3. Kies onder **Freesdetail per huis** het aansluitende onderdeel. Het detail toont de opening en de bodem van het huis. Bij een schuine tredekop verschillen die contouren. Schakel de freesmiddellijn in om de laatste gang te bekijken.
4. Download **Spilvlak frezen · LinuxCNC** en de bijbehorende **Spilvlak · DXF**. Herhaal dit voor de overige opspanningen. **Alle spilvlakken · CAM JSON** bevat de opstellingen voor één spil. Selecteer bij een gespiegelde trap de gewenste draairichting vóór het downloaden.

## BIM en werkplaats

De trede, binnenboom, het welstuk en het sluitbord hebben hun eigen onderdeelmerk. In IFC4 staat de spil als `IfcMember` met type `POST`. In `OSS_Spil` staan per huis het onderdeelmerk, de soort aansluiting en beide hoogten ten opzichte van de spilvoet. IFCX alpha bevat dezelfde waarden en relaties. De vorm van de huizen in BIM volgt de nominale aansluiting. De freesdiameter en de plaatselijke hoekontlasting horen bij het bewerkingsprogramma.

Bij spil B van de BK-3110 komen trede 11 en de binnenboom op vlak X− samen. De tekening toont het bereik van de Ø 6 mm frees in de laatste gang op 12 mm diepte. De stippellijn markeert de nominale huisopening. Bij de vierkante hoeken maakt de frees plaats voor de haakse kop van het aansluitende onderdeel.

![Wang- en tredehuis in spil B met detail van de hoekontlasting](aa-spil-frezing.png)

## Linksom en rechtsom

### CNC-proefstuk van de BK-3110

Kies **Houtdetails → Spillen → Spil B** bij de AA-BK-3110. Kies vooraf de draairichting in Trapontwerp. Onder **CNC-proefstuk** kun je het pakket voor het actieve ontwerp downloaden. Het bevat drie LinuxCNC-programma’s, drie DXF-tekeningen, de CAM-gegevens en een afdrukbaar opstelblad met het nulpunt en de opspanning per proefdeel. Ieder CNC-programma draagt de draairichting in de bestandsnaam en de eerste programmaregel. [Standaardproef linksom](../examples/aa-bk-3110-proefstuk-linksom-032.zip) · [Standaardproef rechtsom](../examples/aa-bk-3110-proefstuk-rechtsom-032.zip)

De standaardproef gebruikt een spil van **283 × 90 × 90 mm**. De onderkant van het blok komt overeen met hoogte 2.707 mm in de trap. Het tredehuis begint 30 mm vanaf die nieuwe voet. Trede 15 is 38 mm dik, het sluitbord 13 mm. Beide proefkoppen steken 140 mm uit het spilvlak. Het naastgelegen welstukhuis is in het blok meegenomen om de bovenkant van het sluitbord op dezelfde manier te kunnen passen als in de trap.

Astra heeft de twaalf uitgegeven CNC-programma’s van de linker- en rechterproef bij 12 en 8 mm insteek digitaal gereconstrueerd. De gedeelde draaglijn van trede en sluitbord bleef over de volle lengte ondersteund. Die gemeten lengte was 11,978 mm bij 12 mm insteek en 7,978 mm bij 8 mm insteek. Een verwisseld programma en een tot 1 mm begrensde freesdiepte werden beide afgekeurd. Het opstelblad in elk pakket geeft de meetmaten voor de fysieke proefmontage. [Digitaal meetrapport van de vier proefpakketten](aa-bk-3110-proefstuk-meting.json)

### Productiespillen

De zeven catalogusmodellen leveren in beide draairichtingen samen 32 spillen op. Eén trede die om de spilhoek grijpt kan vanaf twee vlakken worden gefreesd. De tabel telt de aansluiting op het onderdeel één keer.

| Aansluiting in de spil | Aantal in de 14 catalogustrappen |
|---|---:|
| Trede | 98 |
| Binnenboom | 42 |
| Welstuk | 14 |
| Sluitbord | 14 |

Er zijn 88 LinuxCNC-programma’s voor deze 32 spillen. De test op de gewijzigde BK-3110 en OK-3010 gebruikt respectievelijk 8 en 16 mm insteek, een verschoven en verdraaide tredelijn 8 en twee gewijzigde buitenmaten. Het [werkplaatspakket](../examples/aa-spillen-cnc-031.zip) bevat beide draairichtingen voor de catalogus én deze maatvarianten. Iedere projectmap bevat het project, de opspanbladen in DXF, de bewerkingsprogramma’s en de bijbehorende IFC4- en IFCX-bestanden.

Het CNC-programma werkt vanaf een op maat gemaakte spil met kantbrekingen. Bij blinde haakse hoeken gebruikt het programma een lokale ontlasting. Bij trede 15 en het sluitbord in de BK-3110 loopt de frees uit in het naastliggende huis. De gezamenlijke onderrand blijft daar als oplegvlak staan. Een fysieke bewerking op de eigen machine toetst de maatvoering van het hout, de werkelijke freesdiameter en de registratie na het omspannen.

## Meting door Astra

Astra heeft op de 14 catalogustrappen en vier gewijzigde trappen samen 40 spillen en 112 opspanningen teruggelezen. Voor elke aansluiting is het resterende hout van de bewerkte spil vergeleken met het instekende deel. De maatvarianten brengen het totaal op 124 tredehuizen, 52 boomhuizen, 18 welstukhuizen en 18 sluitbordhuizen. Alle 18 IFC4-bestanden doorstonden de EXPRESS-validatie. Alle 18 IFCX-alpha-bestanden zijn opnieuw opgebouwd met de buildingSMART-compositor.

| Meting over de 18 trappen | Grootste gemeten waarde |
|---|---:|
| Overlap tussen gereconstrueerde spil en aansluitdeel uit de werkplaatsbestanden | 0,584 mm³ per aansluiting |
| Overlap tussen spil en aansluitdeel in de BIM-uitvoer | 0,279 mm³ per aansluiting |
| Hout dat in de gereconstrueerde spil in de nominale huisruimte achterblijft | 0,00456 mm³ per spil |

De controle meet apart of de frees buiten de huiswanden snijdt. Bij de Ø 6 mm frees bedraagt de lokale ontlasting bij een blinde haakse hoek maximaal 0,879 mm per wand. Bij een schuine huiswand begrenst de berekening het getrapte verloop op 0,045 mm. Op de gecontroleerde doorsneden bleef de reconstructie binnen de hoekontlastingszones en de meetband van 0,05 mm langs de wand. Het pakket bevat de meetresultaten per trap, de uitkomsten van de BIM-validatie en de SHA-256-controlesom van elk bestand.

De 32 standaardspillen zijn als ruwling met het AA-bronmodel vergeleken. De grootste afwijking van profiel of lengtemaat was 0,00243 mm. Een opzettelijk tot 1 mm begrensd freesprogramma voor spil A van de BK-2418 werd afgekeurd. In die proef bleef 118.710 mm³ hout in de huisruimte staan. In het meetbestand komt `standard` overeen met de map `Catalogus` en bevat de tweede reeks de vier maatvarianten.

## Controles herhalen

De eerste twee opdrachten schrijven en controleren de zeven standaardmodellen. Met `--sources` vergelijkt Astra’s controlescript de plaatsing en het profiel van de ruwe spil ook met de oorspronkelijke IFC in elk AA-archief. De volgende twee opdrachten testen beide draairichtingen van een gewijzigd project op zijn eigen maatvoering.

```sh
node scripts/export-open-tweekwart.mjs UITVOERMAP --aa
uv run --python 3.12 --with pytest --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx --with manifold3d python scripts/audit-aa-newel-cnc.py UITVOERMAP --sources BRONMAP
node scripts/export-open-tweekwart.mjs MAATMAP --aa --project=PROJECT.oss.json
uv run --python 3.12 --with pytest --with ifcopenshell --with shapely --with ezdxf --with trimesh --with rtree --with scipy --with networkx --with manifold3d python scripts/audit-aa-newel-cnc.py MAATMAP
node scripts/verify-aa-post-cam.mjs
node scripts/verify-aa-post-exchange.mjs
```
