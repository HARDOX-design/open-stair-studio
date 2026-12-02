# Rust kern van Open Stair Studio

De Svelte/Blueprint interface blijft bestaan. De bestaande Open BIM Suite viewport is al Rust/WebAssembly. `crates/stair-core` is nu de gedeelde rekenkern voor rechte trappen, kwartslagtrappen met bordes, bordestrappen en halfslagtrappen met bordes. De basismaatvoering van verdreven trappen, de hout- en arbeidsraming, de doorstroomcapaciteit, de lokale oplegtoets en de UGT/BGT rekenrijen voor glas, rooster en CLT gebruiken dezelfde Rust kern. De browser en de Tauri WebView laden dezelfde WebAssembly module vóór de interface start. Een native CLI gebruikt dezelfde Rust functies voor onafhankelijke vergelijking.

De Rust kern berekent optrede, verdeling over vluchten, vrij bordespeil, looplengte, vluchtposities en spiegeling. Ook de beschikbare breedte langs de neus van een verdreven trede wordt in Rust bepaald. Rechte tredecontouren, gewone bordesplaten, bordesplaten met wangretouren voor achterbevestigde stootborden, de basisvolumes van gesloten rechte trapbomen en de doorsnede en voorraadcontour van keepbomen komen nu uit Rust. De gezaagde wangsegmenten van zowel open als gesloten verdreven trappen, de gedeelde verstekpunten en de snijpunten van tredevlakken met de binnen- en buitenrail worden in Rust opgebouwd. De bestaande rail- en aslengten gaan mee als maatdatum om de exacte hoek- en groefcontouren in CNC en IFC te behouden. De bordcoördinaten van verdreven treden, inclusief gespiegeld neusvlak, ruwmaat en de lokale contouren van insteeklippen en kopvlakken, komen nu ook uit Rust. De bestaande JavaScript neuslengte gaat als maatdatum mee: het verschil tussen de platformimplementaties van `hypot` veranderde anders bij schuine treden de hoekontlasting van het NC-programma. Met deze maatdata zijn 737 tredebladen, 207 geposte tredeprogramma's, 84 wangprogramma's, negen volledige werkplaatsmodellen in IFC4/IFCX en 72 complete trapgeometrieën met de eerdere uitvoer vergeleken. JSON-getallen worden met `float_roundtrip` geparseerd om een extra afrondingsstap te vermijden. Bij de migratie bleken verschillen op de schaal van 10⁻¹³ mm in de groefbewerking een andere IFC-driehoeksverdeling te kunnen veroorzaken. De door de bestaande ontwerpgeometrie berekende lengtematen lossen dit op zonder contourpunten af te ronden; de proef met afronding op 0,000001 mm blokkeerde een stootbordlip en is teruggedraaid. Earcut trianguleert de keepboomdoorsnede nog in JavaScript, zodat de 3D- en IFC-vlakken dezelfde winding behouden. De JavaScript berekening blijft voorlopig aanwezig voor de bestaande Node controles. Leveranciersspecifieke en maatvaste verdreven tredecontouren en de route naar de wangsegmenten gebruiken nog `src/winder.js`. De toepassingscontrole voor de materiaalberekeningen, CNC en IFC4/IFCX zitten nog in JavaScript. Deze onderdelen mogen pas worden vervangen na vergelijking op hun bestaande bronmodellen en productietests. Een Rust conversie alleen is geen constructieve goedkeuring of actuele controle van Bbl-bronnen.

Vanuit de projectroot:

```sh
cargo test -p stair-core
npm run build:stair-core
npm run verify:rust-core
npm run build
npm run verify
```

Start voor de browserproef `npm run preview -- --port 5199` in een aparte terminal en voer dan `uv run --python 3.12 --with playwright python scripts/verify-rust-browser.py http://127.0.0.1:5199/` uit.

## Resterende migratie

1. Verplaats de verdreven treden, keepboomtriangulatie, boombeëindigingen en spilcontouren naar Rust. Controleer per bronmodel de gesloten volumes, de actuele neus en de passing van huizen en groeven, in beide draairichtingen.
2. Laat werkbladen en CNC-programma's uit diezelfde Rust onderdeelgeometrie komen. Herlees de DXF- en NC-uitvoer en meet de maatgevende vrije passing aan de productiecontour.
3. Gebruik de Rust onderdelen als enige bron voor IFC4 en IFCX. Vergelijk de heropende lichamen, merken, classificaties, hoeveelheden en relaties met de huidige uitvoer.
4. Verplaats projectvalidatie en de resterende materiaal- en verbindingsmodellen. Pas na volledige regressie kunnen de JavaScript terugvalberekeningen worden verwijderd.

De huidige werkboom is een migratiefase en geen afgeronde volledige Rust conversie. De eerder geïnstalleerde versie is niet door deze bronwijzigingen vervangen.

De gegenereerde `src/stair-core-wasm/stair_core.js` en `stair_core_bg.wasm` worden meegeleverd. Daardoor kan een normale `npm ci` gevolgd door `npm run build` ook zonder lokale Rust toolchain werken. `prebuild` en `preverify` controleren de hash van Rust bron, Cargo lockfile en gegenereerde module. Bij een wijziging in `crates/stair-core` moet eerst `npm run build:stair-core` worden uitgevoerd en moeten bron, manifest en WebAssembly samen worden bijgewerkt.
