# Randbelasting van gelaagde glazen traptreden

In **Trap ontwerpen → Glazen trap → Berekening** staan de uitkomsten voor de treden en voor de gekozen aansluiting op de verdieping. Kies een deeltoets om de bijbehorende linker of rechter oplegstoel op het verbindingsblad te openen.

## Zelf rekenen op de twee oplegbanden

Open **Start → Rekenvoorbeeld glasplaat** en kies **Platen doorrekenen**. Klik op een lastpositie om de afdruk op het bovenaanzicht te zien. Kies vervolgens dezelfde positie op de eindplaat en schakel van **Intact** naar **Na breuk**. Het voorbeeld gebruikt de maatvoering van het Staircon-model. De laagverdeling, oplegging, belastingen en grenswaarden zijn fictieve rekeninvoer. [Voorbeeldproject](../examples/glasplaat-rekenvoorbeeld.oss.json)

Voor je eigen trap open je **Plaatberekening → Rekeninvoer wijzigen**. Geef de zijde van de vierkante lastafdruk in mm op, de effectieve verticale beddingstijfheid in N/mm³ en de toelaatbare druk van het oplegmateriaal in MPa. Leg vast voor welke temperatuurrange, belastingsduur, randafwerking en ondersteuning de ingevoerde eigenschappen gelden. Vul ook de puntlast, vlaklast, sterktes en vervormingsgrenzen in. Oudere ontwerpen met een extern plaatrapport behouden die keuze. Op het plaatblad kun je overschakelen op de interne berekening.

Studio rekent de vier hoeken, de middens van alle vier de randen, het midden van de plaat en een afzonderlijke gelijkmatig verdeelde vlaklast door. Voor iedere puntlast ligt de volledige afdruk op het glas. Een last tegen de neus beslaat dus een strook *vanaf* de voorrand. Het resultaat bij iedere lastpositie is het maximum **ergens op de plaat**. Daaronder staan de maatgevende combinaties, het kleinste dragende aandeel van de twee banden en het verschil met het vorige elementnet.

| Onderdeel van het model | Wat Studio rekent |
| --- | --- |
| Glasplaat | Vierknoops MITC4-elementen met buiging, wringing en dwarsafschuiving. Voor elk dragend blad geldt E = 70.000 MPa en ν = 0,23. De bladen hebben gelijke dikte en delen de dwarsverplaatsing. Elk blad levert zijn eigen buigstijfheid. |
| Oplegging | De twee rechthoekige banden volgen de geometrie van de oplegstoelen. Hun lokale druk is de beddingstijfheid maal de plaatselijke indrukking. Bij oplichten vervalt die druk. |
| Lasten | Studio berekent het eigengewicht uit glas en folie. Voor de intacte toestand onderzoekt het model gunstig en ongunstig permanent gewicht en de ingevoerde UGT-factoren. De BGT gebruikt karakteristieke lasten. De puntlast en de veranderlijke vlaklast werken als afzonderlijke lastgevallen. |
| Na breuk | De bovenste slijtlaag levert in beide toestanden geen sterkte. Na breuk vervalt nog één dragend blad. Studio omhult het volledige gewicht en het gunstige geval waarin uitsluitend het overblijvende draagglas stabiliseert. De punt- en vlaklast houden in deze resttoestand hun karakteristieke waarde. |
| Numerieke toets | Studio toetst het krachten- en momentenevenwicht en vergelijkt opeenvolgende netten. De tolerantie is 5% voor verplaatsing en 15% voor spanning en druk. Valt de grenswaarde in de marge van de laatste netvergelijking, dan blijft de deeltoets **Open**. Ook een berekende verplaatsing groter dan een halve bladdikte valt buiten het aangenomen lineaire rekenbereik. |

De methode voor het plaatelement is beschreven door Bathe en Dvorkin. De hier toegevoegde drukbanden, glasopbouw en toetsgrenzen zijn onderdeel van het Studio-model. [Bathe en Dvorkin, vierknoops plaatelement](https://web.mit.edu/kjb/www/Publications_Prior_to_1998/A_Four-Node_Plate_Bending_Element_Based_on_Mindlin_Reissner_Plate_Theory_and_a_Mixed_Interpolation.pdf)

Bij overlap met de verdiepingsvloer gebruikt de eindplaatberekening de kleinste doorlopende rechthoek van de glascontour. In het voorbeeld valt daardoor aan beide zijden 0,14 mm buiten de rekenbreedte. De oplegbanden behouden hun werkelijke positie. Voor spanningsconcentraties bij de lokale inspringing en de randafwerking is een detailbeoordeling nodig.

De verplaatsing op het plaatblad is ten opzichte van de ondergrond van de banden. De afzonderlijke toets op **vrije ruimte boven de vloersponning** telt de ingevoerde verplaatsing van de ondersteuning mee. Ontbreken het kantelevenwicht of een bruikbare numerieke oplossing, dan geeft het plaatblad de oorzaak. Voor andere plaatvormen, partiële vlaklasten, andere posities of groottes van de lastafdruk en grote vervormingen is aanvullende beoordeling nodig. Borging, stootbelasting en fragmentretentie na breuk vragen beoordeling van de daadwerkelijke glasopbouw en details. [National Glass Association, Glass Floors and Stairs](https://www.glass.org/sites/default/files/2021-07/FB14-07_2020_Glass_Floors_and_Stairs_0521.pdf)

**IFC4 en IFCX alpha** bevatten een eigenschappenset per paneelfamilie, glastoestand en lastpositie. Je vindt die op de trap en op de bijbehorende glas- en folielagen. De eenheden, combinaties, status, reden en netvergelijking reizen mee. Bij export rekent Studio met de actuele projectinvoer. De samenvattende deeltoetsen blijven ook via de verbindingen terug te vinden.

### Onafhankelijke numerieke vergelijking

Astra modelleerde dezelfde twee drukbanden met driehoekige Kirchhoff–Morley-elementen en een andere contactoplossing. Bij een puntlast van 1 kN op 50 × 50 mm en een beddingstijfheid van 1 N/mm³ gaf de controle van het veldmidden op de intacte trede 0,855 mm verplaatsing, tegenover 0,856 mm in Studio. Voor het veldmidden van de eindplaat met nog één dragend blad van 20 mm was dat 5,055 en 5,058 mm. De vergelijking is specifiek voor deze maten en belasting.

De neushoek van de eindplaat laat ook de grens van het rekenmodel zien. Wanneer alleen het overblijvende blad gewicht levert, berekenen beide lineaire modellen ruim 28 mm verplaatsing. Studio toont de uitkomst met de status **Open** en vraagt om onderzoek naar geometrisch niet-lineaire werking. De uitgelezen IFC4- en IFCX-voorbeelden en de analytische elementproef zijn vastgelegd in de regressietests. [Onafhankelijke Morley-berekening](../research/planatlas/glass/morley-reference.py) · [Plaat- en contactproeven](../scripts/verify-glass-plate-solver.mjs) · [Constructieve toetsing](../scripts/verify-glass-plate-dossier.mjs) · [Controle van de werkelijke exports](../scripts/verify-glass-plate-bim.mjs)

## Maatvoering en belasting

De afstand van de neus of achterrand tot de rand van de **bovenste glasband** is de vrije arm in looprichting. Bij de vijftien volle treden uit het Staircon-voorbeeld zijn die armen 19,99 en 2,00 mm. Bij de smalle eindplaat zijn ze 19,99 en 10,10 mm. Daar rust de glasband op een stoel die voorbij de onderband doorloopt tot op de gelaste consoleoren. De stoel en zijn lassen hebben een eigen detailtoets. De vloersponning houdt 4 mm vrij onder het glas. [Doorsnede uit de geëxporteerde IFC4](../research/planatlas/glass/staircon-eindplaat.png)

Vul in **Constructie · belastingen** de projectlasten, factoren en vervormingsgrens in. De rekenkern omhult twee afzonderlijke belastingsgevallen. In het eerste geval werkt de permanente last samen met de veranderlijke vlaklast. In het tweede geval treedt de volle vrije puntlast op naast de permanente last. In de resttoestand gebruikt dit model de ongereduceerde karakteristieke lasten. Leg de toepasselijke combinaties en de vergelijking met dit model vast in de projectnota.

## Strook boven een zijoplegging bij een extern plaatrapport

Onder **Constructie · glasoverstek** geeft het randdetailrapport de effectieve strookbreedte voor de werkelijk toegepaste lastafdruk en randbewerking. Die breedte (b) mag de breedte van één rubberband bereiken. De berekening neemt de grootste vrije arm (a) van beide kopse randen. Op de strook staan een lijnlast (w) in N/mm en een puntlast (P) in N op de uiterste vrije rand.

- De momenten- en krachtenbalans van het overstek geeft `M = w a²/2 + P a` en `V = w a + P` bij de bandrand.
- Bij (n) dragende, even dikke bladen met glasdikte (h) gelden `A = n b h`, `W = n b h²/6` en `I = n b h³/12`. De bovenste slijtlaag en de schuifkoppeling door de folie leveren geen bijdrage. Na breuk valt ook één dragende laag weg.
- De buigspanning `σ = M/W` en schuifspanning `τ = 1,5 V/A` geven samen de bovengrens `σ₁ = σ/2 + √((σ/2)² + τ²)` voor de hoofdtrekspanning van de strook. De kleinste toepasselijke waarde voor glasblad en bewerkte rand begrenst de uitkomst.
- De extra verplaatsing ten opzichte van de raaklijn bij de bandrand is `P a³/(3EI) + w a⁴/(8EI) + (P a + w a²/2)/(k G A)`. Het model gebruikt `E = 70.000 MPa`, `G = E/3` en `k = 5/6`. De werkelijke glasband kan zakken en draaien. Vul uit het steunmodel de bovengrens in van de daardoor veroorzaakte extra verplaatsing aan de belaste rand, inclusief de toestand na breuk.

Deze strook beschrijft het glas direct boven een zijband. Tussen de twee zijbanden hangt de neus over de volle vrije breedte. Daar bepalen tweerichtingsbuiging, wringing en het drukcontact op de banden de spanningen en vervormingen. [MIT, afleiding van elastische liggerverplaatsingen](https://ocw.mit.edu/courses/3-11-mechanics-of-materials-fall-1999/13534abb67b86d2fb8ee11a1f4f2b8c4_MIT3_11F99_bdisp.pdf)

## Evenwicht van een losse plaat

Studio toetst afzonderlijk de uiterste voor-, achter- en zijlijn van de twee glasbanden. Een puntlast op een buitenhoek belast twee van deze kantellijnen tegelijk. Het ongunstige moment omvat het gewicht op het overstek en de grootste bijdrage van vlaklast of puntlast. Voor het terugstellende moment telt alleen de ingevoerde **gunstige rekenwaarde van het gewicht op de glasplaat** aan de andere zijde van de kantellijn. Een gewicht dat op de wang of de leuning aangrijpt mag daar niet bij worden opgeteld. De banden kunnen alleen druk overdragen. Een plaat-/contactmodel of proef moet ook de plaatselijke drukverdeling en mogelijke oplichting verifiëren.

## Extern plaatbewijs voor randmidden en hoek

Open **Constructie · plaatbewijs treden** of **Constructie · plaatbewijs aankomst**. Neem uit het berekenings- of beproevingsrapport de revisie, de kleinste resterende verticale randpuntlastweerstand en de grootste absolute randverplaatsing over. De weerstand geldt na beschouwing van ongunstige permanente en veranderlijke vlaklastpatronen, inclusief onbelaste zones. Het rapport moet de werkelijke steunvlakken, de lastafdruk op de ongunstigste plaats tussen en buiten de banden, de materiaalopbouw en de randafwerking behandelen. Voor de resttoestand zijn afzonderlijke waarden nodig.

Bevestig het rapport bij de gebruikte uitvoering. Studio vergelijkt de opgegeven weerstand met de vereiste puntlast en de gerapporteerde verplaatsing met de projectgrens. Bij overlap met de verdiepingsvloer moet de randverplaatsing ook **kleiner dan 4 mm** blijven. Bij een wijziging van de actieve geometrie, glasopbouw, oplegging, lastinvoer of de gegevens uit dit rapport vraagt Studio om herbeoordeling. De twee paneelfamilies hebben elk een eigen rapport. Een ontbrekende waarde houdt de bijbehorende deeltoets open.

De projectnota vermeldt welke normuitgave, combinaties en productgegevens voor het project gelden. NEN 2608 beschrijft het draagvermogen en de vervormingen van overwegend statisch belast vlakglas. DIN 18008-5 beschrijft aanvullende eisen voor beloopbare beglazing, waaronder traptreden en bordessen. De uitgeversbronnen geven het toepassingsgebied. De projectwaarden voor sterkte, strookbreedte, puntlast, steunbeweging en toelaatbare vervorming moeten uit het projectontwerp komen. [NEN 2608:2026](https://www.nen.nl/nen-2608-2026-nl-345335) · [DIN 18008-5:2024-12](https://www.dinmedia.de/de/norm/din-18008-5/382245416)
