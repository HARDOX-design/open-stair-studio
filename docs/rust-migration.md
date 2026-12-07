# Rust kern van Open Stair Studio

De Svelte/Blueprint interface blijft bestaan. De bestaande Open BIM Suite viewport is al Rust/WebAssembly. `crates/stair-core` is nu de gedeelde rekenkern voor rechte trappen, kwartslagtrappen met bordes, bordestrappen en halfslagtrappen met bordes. De basismaatvoering van verdreven trappen, de hout- en arbeidsraming, de doorstroomcapaciteit, de lokale oplegtoets en de UGT/BGT rekenrijen voor glas, rooster en CLT gebruiken dezelfde Rust kern. De browser en de Tauri WebView laden dezelfde WebAssembly module vóór de interface start. Een native CLI gebruikt dezelfde Rust functies voor onafhankelijke vergelijking.

De Rust kern berekent optrede, verdeling over vluchten, vrij bordespeil, looplengte, vluchtposities en spiegeling. Ook de beschikbare breedte langs de neus van een verdreven trede wordt in Rust bepaald. Rechte tredecontouren, gewone bordesplaten, bordesplaten met wangretouren voor achterbevestigde stootborden, de basisvolumes van gesloten rechte trapbomen en de doorsnede en voorraadcontour van keepbomen komen nu uit Rust. De gezaagde wangsegmenten van zowel open als gesloten verdreven trappen, de gedeelde verstekpunten en de snijpunten van tredevlakken met de binnen- en buitenrail worden in Rust opgebouwd. De bestaande rail- en aslengten gaan mee als maatdatum om de exacte hoek- en groefcontouren in CNC en IFC te behouden. De bordcoördinaten van verdreven treden, inclusief gespiegeld neusvlak, ruwmaat en de lokale contouren van insteeklippen en kopvlakken, komen nu ook uit Rust. De bestaande JavaScript neuslengte gaat als maatdatum mee: het verschil tussen de platformimplementaties van `hypot` veranderde anders bij schuine treden de hoekontlasting van het NC-programma. Met deze maatdata zijn 737 tredebladen, 207 geposte tredeprogramma's, 84 wangprogramma's, negen volledige werkplaatsmodellen in IFC4/IFCX en 72 complete trapgeometrieën met de eerdere uitvoer vergeleken. JSON-getallen worden met `float_roundtrip` geparseerd om een extra afrondingsstap te vermijden. Bij de migratie bleken verschillen op de schaal van 10⁻¹³ mm in de groefbewerking een andere IFC-driehoeksverdeling te kunnen veroorzaken. De door de bestaande ontwerpgeometrie berekende lengtematen lossen dit op zonder contourpunten af te ronden; de proef met afronding op 0,000001 mm blokkeerde een stootbordlip en is teruggedraaid.

## Houten productieonderdelen

De productie-app en de headless API registreren dezelfde WASM-functies. Voor automatische verdreven trappen berekent Rust de contour tussen de wangrails. Bij De Vries verwerkt de kern onder meer de snijvlakken, de grenshoeken per trede en het onderscheid tussen een vrij kwart en een kwart met hoekspil. Bij AA bepaalt hij de insteek in de buitenwang. De draairichting, plaatdiepte, looplijnmaat en smalle zijde worden op de resulterende trede gemeten. Bij een tweekwart kan één spil worden uitgeschakeld. De stootborddikte telt dan eenmaal mee in het vrije kwart.

De boomeindbewerking, de triangulatie van de keepboomdoorsnede en de voorraad- en huiscontouren van de spil lopen door naar de werkbladen en de onderdeelgeometrie voor IFC4. Rust controleert de oriëntatie, geslotenheid en waar opgegeven het netto volume van de getrianguleerde IFC-lichamen. Bij teruglezen uit IFC4 voor IFCX transformeert Rust de punten naar het wereldstelsel met behoud van de driehoekindices.

De gereedschapsbanen van de spilhuizen gebruiken de ingestelde freesradius, dieptes en opspanzijde. Voor de trede en de gezaagde wang genereert Rust de LinuxCNC-profielgangen vanuit de gecompenseerde baan en het gekozen G54-nulpunt. De werkbladen, DXF en IFC blijven bereikbaar via dezelfde opdrachten in de interface.

`npm run verify:rust-core` vergelijkt de kern met de bestaande implementatie en start de productieproeven. `npm run verify:rust-workshop` toetst rechtstreeks met de geregistreerde WASM-kern. De leveranciersproeven meten contouren tegen de referentiemodellen, lezen de NC-bestanden terug en openen de IFC4-bestanden opnieuw voor de IFCX-proef. De toleranties voor de vormvergelijking zijn per bron vastgelegd in de tests. Ze beschrijven digitale geometrie. Werkelijke freestolerantie is afhankelijk van de productieopstelling.

Vanuit de projectroot:

```sh
cargo test -p stair-core
npm run build:stair-core
npm run verify:rust-core
npm run build
npm run verify
```

Start voor de browserproef `npm run preview -- --port 5199` in een aparte terminal en voer dan `uv run --python 3.12 --with playwright python scripts/verify-rust-browser.py http://127.0.0.1:5199/` uit.

## Productiekern en overdracht

Rust verwerkt booleaanse contourbewerkingen met binnenringen, triangulatie, leveranciersstations, de onderdelenstaat en de projectie van de trap in de modelaanzichten. De uitslag in het zijaanzicht volgt de werkelijke optrede per vlucht en de looplijnstations. Dezelfde contouren leveren de grondslag voor huisfrezen, radiuscompensatie, hoekontlasting, insteeklippen en de geposte LinuxCNC-banen. Bij de gebogen wang berekent Rust de kerf van de V-frees op de zichtlamel, de hoekontlasting bij de tredekop en de resterende schouder. De controles vergelijken 92 tredeprogramma’s en acht V-programma’s byte voor byte met de referentie. De productieproeven lezen de NC-coördinaten terug in beide draairichtingen.

Voor de algemene lastgevallen bepaalt de kern het buigmoment en de oplegreactie uit vlaklast of puntlast. De materiaalkern omvat de glasplaat met randbelasting en glasbreuk, stalen liggers en verbindingen, boomloze treden, rooster- en CLT-rekenrijen, de bordesverbinding, prefab hijsvoorzieningen en lokale wapening. Bij de woonarkloopbrug omvat hij de waterstanden, liggerwerking, pen- en asbelasting en de vrijloop van de beveiligde rolbaan. De uitkomsten zijn vergeleken met de referentie-implementatie en domeinproeven. Deze vergelijkingen hebben betrekking op de geïmplementeerde rekenmodellen.

## Leveranciers, opspanningen en bestandsuitvoer in 2026.50.1

Voor de negen De Vries- en AA-uitvoeringen bepaalt Rust uit de leverancierstations en de projectmaten de treden, stootbordpassing, vloerwel, zaaglijnen van de wangen, spillichamen en de aansluitingen. De spil wordt uit de werkelijke huiscontouren en hun hoogten opgebouwd. De productietest vergelijkt 270 treden en de netto spil- en wangvolumes voor de beide draairichtingen. Bij de fysieke broncontouren is de grootste gemeten afwijking 0,001450 mm voor De Vries en 0,00224 mm voor AA.

De CNC-kern bepaalt de werkstukvlakken, combineert de bereikbare AA-zijden, projecteert de trede op de opspanplank en kiest de gangvolgorde en frees voor de stootbordopspanningen. De normale werkplaatsopdrachten leveren voor de 330 vergeleken spil-, trede- en stootbordprogramma’s dezelfde NC-tekst als de referentie. De digitale controle omvat ook de 19.848 teruggelezen passingpunten van de AA-spil.

Het openen en bewerken van componenten gebruikt de Rust-invoercontrole voor de elf componentfamilies, met de velddefinities uit dezelfde catalogus als de interface. De kern controleert onder meer merk, bouwlaag, plaatsing, materiaaldossier, hijsplan en ondergrondgegevens. Bij het opbouwen van het model worden de berekende opleg-, doorsnede- en bewegingsmaten getoetst. Onderdeelomhullenden en bedieningszones worden in het gebouwstelsel vergeleken.

Rust schrijft de STEP-records voor IFC4 en het IFCX-document, de DXF-documenten, OSS- en dossier-JSON, CSV en werkplaats-ZIP. De Windows-PDF-opdracht levert vanuit Rust een binaire PDF met de bestaande werkbladlay-out via WebView2. In de browser gebruikt afdrukken de eigen afdrukvoorziening.

## Grens tussen Rust en de interface

De Svelte-interface beheert de cataloguskeuze, projectrecords en bediening. De JavaScript-adapters leveren gegevens aan de kern en koppelen de berekende onderdelen aan de werkbladen en het web-ifc-gegevensmodel. Speciale componenten hebben ook JavaScript voor de opbouw van hun zichtgeometrie, werkbladindeling en presentatieteksten. De referentiecode blijft beschikbaar om dezelfde invoer onafhankelijk langs de oude en de nieuwe route te kunnen toetsen. De numerieke passingproeven hebben betrekking op de geteste digitale modellen en teruggelezen freesbestanden.

De gegenereerde `src/stair-core-wasm/stair_core.js` en `stair_core_bg.wasm` worden meegeleverd. Daardoor kan een normale `npm ci` gevolgd door `npm run build` ook zonder lokale Rust toolchain werken. `prebuild` en `preverify` controleren de hash van Rust bron, Cargo lockfile en gegenereerde module. Bij een wijziging in `crates/stair-core` moet eerst `npm run build:stair-core` worden uitgevoerd en moeten bron, manifest en WebAssembly samen worden bijgewerkt.
