# Houten verdreven trappen in de praktijk

De [meting van de gesloten boven- en onderkwarttrap](../../../docs/kwarttrappen-praktijk.md) behandelt de afzonderlijke zaaglijnen en aansluitingen op de hoekspil. Het rapport vergelijkt ook zeven bovenaanzichten van AA Trappen en de uitvoering van de Stairplan S3W36N.

Bij een ingefreesde trede blijft boven het uiteinde van de neus een zichtbare strook hout aan de wang. In de drie onderzochte De Vries-modellen meet die strook verticaal 16 tot 50 mm. In het automatische kwartslagmodel van Open Stair Studio stak bij een instelling van 30 mm juist een neus 31 mm boven de boom uit. Onderstaande vergelijking betreft de houten treden en bomen van een kwartslag, een aaneengesloten halfslag en twee kwarten met een recht tussenstuk.

## Wat op de gebouwde trappen zichtbaar is

| Praktijkvoorbeeld | Detail om te bekijken | Betekenis voor de vergelijking |
|---|---|---|
| De Kruijf, woning in Ter Aar | De linkse open kwarttrap met traditionele zijwangen, gezien vanuit de hal en vanaf de draai | De treden lopen in de wangen. De open ruimte onder de treden blijft zichtbaar. Het project heeft geen openbare werktekening met tredematen. [Geplaatst project en foto's](https://www.dekruijftrappen.nl/trap-projecten/open-kwarttrap-in-ter-aar/) |
| Veijer, klassieke onderkwarttrap | Op de foto van de opstap omsluit de gebogen wang de draai. De detailfoto bij de spil toont hoe de handregel doorloopt | Voor een klassieke onderkwart vraagt zowel de wang als de handregel een eigen gebogen onderdeel. De foto's geven de aanzichten, het kuipstuk en het wrongstuk. De exacte stralen zijn onbekend. [Project en foto's van opstap en spil](https://veijertrappen.nl/sierlijke-gebogen-trap-met-rubberwood-en-smeedijzer/) |
| Wood Designer, boerderij in de Franse Vercors | De maker toont achtereenvolgens de lamineermal, het frezen van trede- en stootbordhuizen in de gebogen binnenwang en de droge proefmontage | De strakke verdreven halfslag combineert rechte en gebogen boomstukken. De huiscontouren moeten de samengestelde binnenwang volgen. Het project heeft geen openbare maatvaste mallen voor deze vergelijking. [Werkplaatsfoto’s en toelichting van de maker](https://wooddesigner.org/farm-house-stair-building/) |
| DAB Stairs, Hertfordshire | De projectfoto van een grenen halfslagtrap uit 2023 | De fabrikant bevestigt de houtsoort en de vorm van de geleverde trap. De publicatie vermeldt geen aantredes, bochtstralen of maten van de spil. [Gebouwd halfslagproject](https://www.dabstairs.com/case-studies/bespoke-half-turn-softwood-staircase-hertfordshire/) |

Voor de compacte kwarttrap geeft Stairplan op blad SW39NLH 2.600 mm verdiepingshoogte, 200 mm optrede, 223 mm aantrede, treden van 22 mm, wangen van 28 mm en spillen van 90 × 90 mm op. Ook bij een verdreven halfslag kan de maker twee drietredige kwarten samennemen rond een compacte kern. De automatische boogvorm in Studio heeft een eigen straal en binnenwang. Reproductie van deze compacte Stairplan-kernen vraagt een eigen spil en tredeverdeling. [Kwarttrap SW39NLH](https://www.stairplan.com/SW39NLH.pdf) · [Dubbele verdreven trap van Stairplan, voorbeeld op blad 13](https://www.stairplan.com/stair-plan-pdfs/Stair-layouts-rh-double-winder-no-handrails.pdf#page=13)

## Metingen aan drie oorspronkelijke IFC-modellen

In elk De Vries-bestand zijn vier wangen, vijftien beloopbare treden en een eindplank herkenbaar. Het meetprogramma bepaalt per trede de voorste rand evenwijdig aan het bijbehorende stootbord. Vanuit beide uiteinden snijdt een verticale lijn de werkelijke buitenvlakken van de wangen. Het hoogteverschil tussen tredebovenzijde en bovenste snijpunt geeft het verticale voorhout. Een neuseinde dat in bovenaanzicht buiten de wangen valt, telt niet mee. De verborgen diepte van een freesgroef volgt niet uit deze meting.

| De Vries, gesloten houten trap | Neuseinden boven een wang van 30 onderzochte | Gemeten verticaal voorhout |
|---|---:|---:|
| [Bovenkwart, origineel IFC-bestand](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Bovenkwart-Dicht-2100x2100x1000x1000-IFC.zip) | 25 | 16,44–49,62 mm |
| [Onderkwart, origineel IFC-bestand](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Onderkwart-Dicht-2200x2000x1000x1000-IFC.zip) | 24 | 18,18–46,96 mm |
| [Tweekwart, origineel IFC-bestand](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Tweekwart-Dicht-3160x1000-IFC.zip) | 20 | 16,80–46,26 mm |

## Correctie en restverschillen

De instelling **Verhoging bovenlijn gesloten boom** is in deze vergelijking 30 mm. De zaaglijn van iedere wang volgt nu de fysieke neuseinden, inclusief een apart ingestelde wel. Bij de rechte delen van een automatische verdreven draai worden de zaaglijnen aan weerszijden van een verstek gezamenlijk opgetrokken waar een trede boven de berekende lijn uitkomt. Bij de gelamineerde uitvoering volgt de bovenkant de afzonderlijke hoogtemerken langs de boog.

| Open Stair Studio met haakse buitenvorm | Kleinste maat in 0.13.26 | Kleinste maat na correctie | Grootste maat na correctie |
|---|---:|---:|---:|
| Automatisch kwart | −30,61 mm | 30,00 mm | 94,01 mm |
| Automatische halfslag | −26,87 mm | 30,00 mm | 95,70 mm |
| Twee kwarten met recht tussenstuk, automatisch | −3,93 mm | 30,00 mm | 97,09 mm |
| Twee kwarten De Vries, ingemeten buitenmaat en wel van 45 mm | −7,00 mm | 30,00 mm | 30,00 mm |
| Gelamineerde kwart- en halfslag, beide wangen in de plattegrond gebogen | 30,00 mm | 30,00 mm | 30,00 mm |

De automatische voorbeelden hebben 18 optredes over 2.880 mm, een aantrede van 250 mm, een trapbreedte van 900 mm en een tredepositie van +25 mm. De compacte vergelijking gebruikt de gemeten 3.140 × 992,105 mm en een tredepositie van 0 mm. Bij de automatische modellen verklaart de rechte bovenzijde van elk deel de grote variatie in het voorhout. Het maximum van 97 mm ligt boven de waarden uit de drie gemeten fabrikantmodellen. Een getoogde zaaglijn binnen één doorlopende wang en de passing van zo'n wang zouden een verdere werkplaatsvergelijking vragen.

De vijftien zaagcontouren van het op De Vries ingestelde voorbeeld passen op de ingemeten broncontouren binnen 0,001 mm. Afronding van de korte buitenmaat tot 992 mm geeft tot 0,106 mm verschil. De fabrikant modelleert de wangen als vier onderdelen. Studio splitst bij richtings- en hellingswisselingen. Een gelijke tredecontour bewijst dus nog geen gelijk aantal boomdelen of gelijke werkplaatstekeningen. Van dit De Vries-voorbeeld is één draairichting als originele IFC beschikbaar. De controle van de andere richting gebruikt de spiegeling van dezelfde meting.

## Tweekwarttrap zonder stootborden

Bij het open maken van het gesloten referentieontwerp verdween de trap doordat de achterzaaglijnen van TD01 en TD02 elkaar in bovenaanzicht snijden. Die lijnen liggen op verschillende hoogten. De gecorrigeerde toets meet bij een open trap de breedte van iedere plank tussen zijn eigen neus en achterrand. Daarnaast controleert de toets of de opeenvolgende loopvlakken bij hun neuzen in de juiste volgorde liggen. Een kruising van die neuslijnen blokkeert het ontwerp.

Het afzonderlijke open fabrieksmodel meet 3.140 × 984,372 mm. De middelste trede, TD08, meet tussen de wangen 890 mm breed en 265 mm diep. In versie 0.13.27 week trede 1 van de op open gezette gesloten referentie 36,141 mm af. Alleen de korte buitenmaat aanpassen liet nog 35,304 mm verschil over. In versie 0.13.28 gebruikt het open referentieproject de ingemeten neuslijnen van beide kwarten, het eigen rechte tussenstuk en de eigen maten van de spillen. De maximale contourafwijking van de vijftien treden is nu afgerond 0,0004 mm. De vier wangen zijn als doorlopende delen gecontroleerd, inclusief de twee verbindingen in de buitenhoeken. [Origineel open tweekwartmodel](https://www.devriestrappen.nl/friksbeheer/wp-content/uploads/2019/09/Tweekwart-Open-3160x1000-IFC.zip) · [Vergelijking van spilcontact en CNC-uitvoer](../../../docs/open-tweekwart-werkplaats.md)

## Herhalen

Vanuit de projectmap meet het Python-script de oorspronkelijke IFC-bestanden. De bestandscontrolesommen liggen vast. Met `--bronmap` kan ook een map met de uitgepakte bestanden worden gebruikt.

```sh
uv run --python 3.12 --with ifcopenshell --with numpy python research/planatlas/wood/meet-wangvoorhout.py
node scripts/verify-practice-winders.mjs
node scripts/verify-tread-distribution.mjs
uv run --python 3.12 --with ifcopenshell --with numpy --with shapely python scripts/measure-open-tweekwart.py Tweekwart-Open-3160x1000.ifc
```

De regressietest meet 1.400 fysieke neuseinden op de afgewerkte boomvlakken. De automatische kwart-, half- en tweekwarttrappen zijn linksom en rechtsom gecontroleerd met tredepositie −20, 0 en +25 mm, voor zowel haakse als afgeschuinde buitenvormen. De test omvat ook het maatvaste tweekwartvoorbeeld en de gebogen wangen in beide draairichtingen. Acht van de modellen gaan door de werkplaats- en IFC4-export en worden als IFCX opnieuw geometrisch gemeten. De toegestane afwijking tussen de geometrie vóór en na overdracht bedraagt 0,01 mm.

Twaalf aanvullende combinaties toetsen op dezelfde wand zowel 30 mm voorhout als de passing van stootbordlippen bij 45 mm wel. Onder de verhoogde zaaglijn houdt het hout zijn oorspronkelijke onderzijde bij de infrezingen. Voor de open tweekwart controleert het script beide draairichtingen met 35 en 45 mm wel en drie neusposities. Twee open trappen gaan aanvullend door de IFC4- en IFCX-export.
