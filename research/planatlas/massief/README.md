# Beton en kruislaaghout

De records verwijzen naar het oorspronkelijke blad of CAD-bestand. Bij gedeelde PDF-bladen identificeert `locator` het getekende type, de rij en de draairichting. Een tabel met beschikbare hoogten of breedten bij één schets telt één keer. Links- en rechtsdraaiende uitvoeringen zijn afzonderlijk opgenomen als de fabrikant beide tekent. Een plattegrond en een doorsnede van dezelfde projecttrap vormen samen één record.

Voor de PBM-catalogus zijn de afzonderlijke beeldbestanden opgevraagd. De pictogrammen en introductiebladen zijn overgeslagen. De index gebruikt de fabrieksreferenties, verwijdert herhaalde referenties en bewaart de SHA-256 van ieder geïndexeerd blad. Bij EDER verwijst de index zowel naar het DWG-bestand als naar de overeenkomstige figuur in de catalogus. [PBM-catalogus](https://pbm.fr/catalogues-groupe-pbm/) · [EDER Fertigtreppen](https://www.eder.co.at/systembau/fertigtreppen/)

## Twee maatvergelijkingen

Voer vanuit de hoofdmap `node research/planatlas/massief/check.mjs` uit om de maten van de Studio-geometrie en de IFC-export te controleren.

| Onderdeel | Bron | Open Stair Studio |
| --- | ---: | ---: |
| STR#1201 · breedte betonvlucht | 1.200 mm | 1.200 mm |
| STR#1201 · aantrede / optrede | 220 / 187,5 mm | 220 / 187,5 mm |
| STR#1201 · hoogte boventrede | 3.000 mm | 3.000 mm |
| STR#1201 · totale lengte betonelement | 3.520 mm | 3.678 mm met de standaard oplegnokken |
| Matt’s Place · horizontale lopen onder / boven | 3.048 / 1.016 mm | 3.048 / 1.016 mm |
| Matt’s Place · diepte CLT-plaat bij 254 mm aantrede | 279,4 mm | 279,4 mm met 25,4 mm wel |
| Matt’s Place · nominale CLT-dikte | 104,775 mm | 104,775 mm |

Bij STR#1201 is ook de IFC2X3-bron met IfcOpenShell uitgelezen. Het hoofdelement heet `Trap met schrobranden` en is een `IfcSlab`. De wereldassen leveren een begrenzing van 3.520 × 1.200 × 3.000 mm. De zestien afzonderlijke antislipstrips liggen verticaal 187,5 mm uit elkaar. De standaard aansluitdetails in Studio leveren een langere gietvorm. [Tekening op blad 2](https://prefabbetononline.nl/storage/Standaard-trap-met-schrobranden-tekening.pdf#page=2) · [Bron-IFC](https://prefabbetononline.nl/storage/STR-trap-met-schrobranden-16-treden-1200-breed.ifc.zip)

Voor Matt’s Place koppelt de proef de bemate plattegronden aan het fabrikantsonafhankelijke aansluitdetail van de architect. De proef meet de rechthoekprofielen van alle zestien `IfcPlate`-objecten in het opnieuw geopende IFC4-bestand en de punten van alle zestien overeenkomstige IFCX-meshes. De plaatdikte en -diepte volgen rechtstreeks uit de opgegeven inchmaten. De neusafronding van 6,35 mm staat bij de bronmaten. De geometrievergelijking behandelt de nominale plaatcontour. [Matt’s Place, A-402](https://static1.squarespace.com/static/5e67cff795469c229ef394da/t/604562e59065016966e424f0/1615160046598/Matt%27s%2BPlace%2BSpokane%2BDrawings.pdf#page=22) · [A-605](https://static1.squarespace.com/static/5e67cff795469c229ef394da/t/604562e59065016966e424f0/1615160046598/Matt%27s%2BPlace%2BSpokane%2BDrawings.pdf#page=28)

De CLT-categorie omvat aantoonbaar kruislaaghout in de trap zelf, waaronder platen, trapbomen en hybride hout-betonconstructies. De materiaalonderbouwing staat per record vermeld. De aanvullende schuine werkplaatsfoto van de FHS-module laat de aansluiting van de verdreven treden op de binnenwanden zien. Zij valt buiten de telling van plattegronden. [Japan CLT Association](https://clta.jp/document/detail/cltkaidancase/) · [FHS-module, blad 4](https://www.fhs-treppen.de/flyer/FHS_Fertig-Treppen_Brettsperrholz.pdf#page=4)

## Openbare constructiemodellen

Het model *Colle degli Ulivi – Scala Rev01* van Evolood Timber Engineering is door de auteur als CLT en XLAM getagd. De GLB-kopie in Objaverse heeft dezelfde model-ID. De loodrechte projectie is opnieuw opgebouwd uit de gepubliceerde driehoeksvlakken van zestien tredeplaten. Elke plaat telt als onderdeel van één trap. De genormaliseerde ringen bewaren de vormverhoudingen. De bron geeft geen verifieerbare bouwkundige schaal. [Bovenaanzicht](evolood-plan.svg) · [Model en auteur](https://sketchfab.com/3d-models/colle-degli-ulivi-scala-rev01-b1a28c23fe644c22ae84f53b733ad3be) · [Bronbestand](https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/000-033/b1a28c23fe644c22ae84f53b733ad3be.glb) · [Licentie CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Voor deze route zijn de 142 publieke modellen van de constructeur op trapnaam en materiaaltags doorzocht. Vijf andere trapmodellen vermelden alleen hout. Dlubal documenteert de CLT-uitvoering en RFEM-analyse van Naikoon met foto's en een rekenmodelafbeelding. Op die projectpagina is geen bronmodel gevonden waarmee een zelfstandige plattegrond te controleren is. De CAD- en BIM-tabbladen bij Red Stag zijn als niet beschikbaar gemarkeerd. Stora Enso beschrijft beschikbare BIM-objecten voor wanden en vloeren. [Dlubal Naikoon](https://www.dlubal.com/en/downloads-and-information/references/customer-projects/001131) · [Red Stag](https://www.eboss.co.nz/library/red-stag-timberlab/red-stag-clt-stairs) · [Stora Enso BIM Library](https://www.storaenso.com/products/wood-products/bim-toolbox)

## Trappen in architectuurarchieven

Bij La Balma koppelt de plattegrond van Lacol de twee vluchten naast de lift aan de door EGURALT gefotografeerde CLT-trap. Bij La Borda verbindt Lacols bouwfoto van het geprefabriceerde hoofdtrapelement de materiaalkeuze aan de toegang tot de eerste verdieping. Beide wooncoöperaties liggen in Barcelona en hebben elk een eigen ontwerp. [La Balma, figuur 8](https://eguralt.eu/wp-content/uploads/2022/03/E_1_5_1_PARCIAL_EstudioDetallado7Edificios_compressed-1_compressed-1.pdf#page=96) · [La Balma, figuur 36](https://eguralt.eu/wp-content/uploads/2022/03/E_1_5_1_PARCIAL_EstudioDetallado7Edificios_compressed-1_compressed-1.pdf#page=124) · [La Borda, figuur 10](https://eguralt.eu/wp-content/uploads/2022/03/E_1_5_1_PARCIAL_EstudioDetallado7Edificios_compressed-1_compressed-1.pdf#page=60) · [La Borda, bouwfoto Lacol](https://thisispatio.es/una-casa-grande-lacol/)

Voor het woongebouw in Cervia geeft de constructeur een doorsnede van de CLT-draagplaten onder de houten treden. Figuur 6.36 toont de oorspronkelijke plattegronden van de vier woonlagen. De trapkern is één ontwerpreferentie. [Giada Formichetti en XLAM Dolomiti, figuren 6.4b en 6.36](https://iris.uniroma1.it/retrieve/ff65323b-2ed1-4c64-a2a3-9a6ae40a790e/Tesi_dottorato_Formichetti.pdf)
