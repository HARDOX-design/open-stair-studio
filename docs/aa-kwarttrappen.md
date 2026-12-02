# Bewerkbare houten kwarttrappen van AA Trappen

Kies bij **Start → Praktijkvoorbeelden** een cataloguscode van AA Trappen. Een bestaand houten kwartslagontwerp kun je omzetten via **Trapontwerp → Verdrijving → Uitvoering kwartslag**. Via **Vergelijk met andere leveranciers** kun je eerst de tredecontouren naast het ontwerp leggen en vervolgens het gekozen model toepassen. Bij toepassen blijven projectnummer en draairichting behouden. **Ongedaan maken** zet het vorige ontwerp terug.

![Twee bewerkbare AA-kwarten en de aansluiting van trede 2 op de buitenwang, gemeten in de geschreven IFC4](aa-kwarttrappen-passing.png)

## Zeven uitvoeringen

De bronmaat is de omhulling van de wangen, treden en het welstuk, gemeten langs de onderste en de bovenste vlucht. De leverancier levert per code een IFC met bijbehorende tekenbestanden. BK-3110 en BK-3210 hebben dezelfde nominale tredecontouren en blijven als afzonderlijke catalogusartikelen herkenbaar in de projecten en in BIM. [AA bovenkwarten](https://aatrappen.nl/downloads-bovenkwart-trappen/) · [AA onderkwarten](https://aatrappen.nl/downloads-onderkwart-trappen/)

| AA-code | Buitenmaten in mm | Wangen | Stijlen | Trede die beide buitenwangen raakt | Tredehuizen per trap |
|---|---:|---:|---:|---:|---:|
| BK-2418 | 2.437,69 × 1.817 | 4 | 3 | 9 | 27 |
| BK-3012 | 3.037,69 × 1.217 | 4 | 3 | 12 | 27 |
| BK-3110 | 3.257,69 × 1.007 | 3 | 2 | 13 | 27 |
| BK-3210 | 3.257,69 × 1.007 | 3 | 2 | 13 | 27 |
| OK-3010 | 1.257,69 × 3.017 | 4 | 2 | 4 | 28 |
| OK-3110 | 1.157,69 × 3.117 | 4 | 2 | 4 | 27 |
| OK-3210 | 1.057,69 × 3.217 | 4 | 2 | 3 | 27 |

Bij de twee bovenkwarten met drie wangen is de hoekspil tevens aankomststijl. Bij de vierwangs uitvoeringen heeft de bovenste vlucht ook een binnenwang. Open Stair Studio bouwt de treden, stijlen en aansluitingen per uitvoering. Een recht tredeblad is bij de standaardmaat ongeveer 902 mm breed. De stijlen zijn 90 × 90 mm met een kantbreking. Het onbewerkte welstuk is circa 902 × 80 × 38 mm. Het sluitbord van 13 mm dik steekt 7 mm in de ondergroef.

## Ontwerp en werkplaats

Je kunt de draairichting, buitenmaten, loopbreedte, vloerhoogte, aantrede, tredepositie, wel, trededikte en de insteek van de tredekoppen wijzigen. Iedere tredelijn heeft een verschuiving in millimeters en een hoekverdraaiing. De bronuitvoeringen hebben zestien optredes, vijftien open treden, wangen van 38 mm en een welstuk met sluitbord op de vloer. De productieonderdelen in dit pakket omvatten de trap en de aansluitende stijlen. Balustrades en handregels uit de catalogus zijn buiten deze bronvergelijking gehouden.

- **Insteekdiepte trede in wang** staat op 12 mm. De maat wordt loodrecht op het binnenvlak gemeten. Het tredeblad en het bijbehorende huis volgen dezelfde wijziging. Bij een hoektrede worden beide buitenwangen afzonderlijk uitgewerkt. Eén uiteinde van het welstuk loopt bij de verdieping door de volle wangdikte.
- **Wangbladen** toont de zaagcontour, tredehuizen en aansluitingen op het welstuk en het sluitbord. Het LinuxCNC-programma bewerkt de huizen vóór de buitencontour. De DXF onderscheidt de huiscontouren met hun diepten. Het CAM-bestand vermeldt welk onderdeel in ieder huis hoort.
- **Trede-CNC** toont de insteek en vergelijkt de kop met de opening en de bodem van elke ontvangende wang. Bij een freesdiameter die geen ruimte laat bij een smalle hoek meldt de app de betreffende bewerking.
- In **Houtdetails → Welstukken** zijn de ondergroef en de buitencontour afzonderlijk te downloaden. Eerst ligt het welstuk met de onderzijde boven voor de groef. Voor de contour wordt de plank om de X-as gekeerd. Het sluitbord heeft in de standaarduitvoering haakse koppen en krijgt een maatblad. Het werkplaatspakket van versie 0.13.30 bevat CNC-programma's voor de treden, wangen en welstukken.
- Vanaf versie 0.13.31 levert **Houtdetails → Spillen** ook het CNC-programma en de DXF per te bewerken spilvlak. De opstelling verwijst naar de merken van de treden, binnenbomen en aansluitende vloerdelen. [Spilblad en passingcontrole](aa-spillen-cnc.md)

## Digitale passing

De AA-bronnen tonen de insteek door overlapping van trede en wang. Hun wanglichamen hebben doorlopend hout op die plaats. Studio neemt de broncontour van de trede over en haalt het ontvangende hout uit de wang. Voor de vergelijking met AA is de tredecontour opgemeten uit de oorspronkelijke IFC. Voor de montagecontrole zijn de bewerkte onderdelen uit de Studio-uitvoer en de daadwerkelijk geposte freesbanen teruggelezen.

Over veertien trappen zijn er **210 treden, 52 wangen en 380 tredehuizen**. Daar komen veertien wangaansluitingen voor het sluitbord en veertien voor het welstuk bij. Het [werkplaatspakket](../examples/aa-kwarttrappen-030.zip) bevat een project per code en draairichting, IFC4, IFCX alpha, DXF, CAM-instellingen en 290 LinuxCNC-programma's. Daarvan zijn 210 voor treden, 52 voor wangen en 28 voor de twee opspanningen van het welstuk. De rechter uitvoering is getoetst aan de spiegeling van de geregistreerde leveranciersgeometrie.

Astra heeft de 14 IFC4-bestanden met EXPRESS gevalideerd en de 14 IFCX-bestanden via de buildingSMART-compositor heropend. In elk formaat zijn in totaal 322 gesloten onderdelen teruggelezen. De controle vergeleek de onderdelen ook paarsgewijs op doorsnijding. Het meetlog met bestandscontrolesommen staat als `Meetresultaten.json` in het werkplaatspakket.

| Grootste gemeten afwijking over beide draairichtingen | Uitkomst |
|---|---:|
| DXF-tredecontour ten opzichte van de AA-bron | 0,0050 mm |
| Gefreesde trede ten opzichte van de AA-bron, buiten de hoekontlastingen | 0,0156 mm |
| Gefreesde trede inclusief lokale hoekontlastingen | 0,5863 mm |
| Afwijking in omhullende maat tussen IFC4 en IFCX | 0,000015 mm |
| Restoverlap van één paar gemonteerde BIM-onderdelen | 0,307 mm³ |
| Restoverlap tussen twee buitenwangen na reconstructie uit de NC-banen | 0,087 mm³ |

Voor de drieboomstrap BK-3110 en de vierboomstrap OK-3010 zijn ook maatvarianten doorgerekend. In beide draairichtingen zijn de buitenmaten met 32 en 28 mm vergroot, is lijn 8 met 2 mm en 0,1° verzet en is de insteek op 8 en 16 mm gezet. De gemeten insteek in dezelfde doorsnede van het CNC- en BIM-onderdeel wijkt minder dan 0,001 mm van de instelling af. De controle betreft digitale passing. Een proefbewerking op de eigen machine toetst de invloed van frees, opspanning en hout.

## Reproduceren

Voer de opdrachten uit vanuit de projectmap. Het eerste script haalt de zeven bronarchieven van AA Trappen op in de opgegeven map en controleert hun brongeometrie. De laatste opdracht gebruikt de uitgepakte buildingSMART IFCX-CLI voor onafhankelijke compositie.

```sh
uv run --no-project --python 3.12 --with ifcopenshell --with shapely python research/planatlas/wood/measure-aa-quarters.py BRONMAP
node scripts/export-open-tweekwart.mjs UITVOERMAP --aa
node scripts/verify-aa-quarter-layout.mjs
node scripts/verify-aa-stringers.mjs
node scripts/verify-aa-project.mjs
uv run --no-project --python 3.12 --with ifcopenshell --with shapely --with ezdxf --with trimesh --with scipy --with rtree --with networkx --with manifold3d python scripts/audit-aa-quarters.py BRONMAP UITVOERMAP --express --ifcx-cli IFCX_CLI
```
