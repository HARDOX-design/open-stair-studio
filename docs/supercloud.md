# Open Stair Studio in de SuperCloud

## In de werkplek (browser)

`vite build --base ./` levert een bundel die onder `/werkplek/app/stair/` in de SuperCloud-werkplek draait, in een
iframe met `sandbox="allow-scripts allow-modals"` (een opaque origin). Twee dingen houden daar rekening mee:

- De pictogrammen van de Blueprint (`public/blueprint/frame.svg`) laadt `src/icon-sprite.js` één keer in het document;
  een `<use>` naar een ander bestand blokkeert de browser in zo'n iframe.
- Het logo en andere bestanden uit `public/` gebruiken `import.meta.env.BASE_URL`, nooit een pad vanaf `/`.

Het 3D-model werkt met WebGL2 als WebGPU er niet is. Opslaan en openen gaan voorlopig via downloads en het concept in de
browser; een koppeling met Storage (het hostcontract van de Blueprint) volgt.

## Als API (zonder venster)

`api/stair-api.mjs` is de rekenkern van de app (dezelfde Rust/WASM-kern en hetzelfde JavaScript-model) als bewerkingen
voor andere programma's. `npm run build:api` bundelt hem in `dist-api/`: één ES-module voor Node 20+ met de WASM-bestanden
ernaast (de trapkern, web-ifc en manifold-3d), zonder `node_modules`.

```bash
node dist-api/stair-api.mjs --list
echo '{"operation":"check","input":{"stair":{"floorHeight":2700,"going":230}}}' | node dist-api/stair-api.mjs
```

| Bewerking | Wat |
|---|---|
| `families` | De traptypes |
| `profiles` | De regelprofielen (Bbl) |
| `derive` | Optredes, aantredes, optrede, hellingshoek, looplengte, vrije breedte |
| `check` | De toets aan het regelprofiel en de geometrie, met de engineering (zoals Controleren in de app) |
| `estimate` | De indicatieve begroting van een houten trap |
| `ifc` | Het IFC4-model (base64) |

De invoer is een heel project (`project`, zoals een `.oss.json`) of wijzigingen op het startproject (`stair`,
`regulatory`, `engineering`, `estimate`). Elke invoer gaat door `readProject`, net als een geopend bestand. Het antwoord is
één JSON-object: `{"ok": true, "result": …}` of `{"ok": false, "error": {"code", "message"}}`. Tests: `npm run verify:api`.

### Als HTTP-dienst

Met `--serve` is dezelfde API een HTTP-dienst van de app zelf, met dezelfde routes als de dienst van Open Frame Studio. Hij
vraagt een sleutel van minstens 32 tekens in `OSS_API_TOKEN` en luistert op `OSS_LISTEN_ADDR` (standaard
`127.0.0.1:3457`).

```bash
OSS_API_TOKEN=<sleutel> node dist-api/stair-api.mjs --serve
curl -s -H "Authorization: Bearer <sleutel>" -H "Content-Type: application/json" \
  -d '{"stair":{"floorHeight":2700,"going":230}}' http://127.0.0.1:3457/api/v1/operations/check
```

| Route | Wat |
|---|---|
| `GET /api/v1/health` | Status en versie (zonder sleutel) |
| `GET /api/v1/operations` | De bewerkingen met hun invoerschema |
| `POST /api/v1/operations/{naam}` | Eén bewerking; de invoer is het lichaam |

Een fout in de invoer geeft 422, een onbekende bewerking 404, ongeldige JSON 400, meer dan 2 MiB 413.

### Opgeslagen catalogusontwerpen

Bij een opgeslagen componentselectie gebruiken de bewerkingen die selectie. Als de klassieke trap uit staat en er geen selectie is opgeslagen, gebruiken ze de componenten in de projectopstelling. Zo geeft een opgeslagen woonarkloopbrug ook via de API een IfcRamp. Voor deze projecten geeft `derive` een lijst `components` met maten en omhullenden. Bij `check` bevat die lijst de ontwerpbevindingen en constructieve deeltoetsen per component. Open constructieve beoordelingen geven `passes: false`. De houtbegroting geeft voor een component `unsupported_estimate` (HTTP 422).
