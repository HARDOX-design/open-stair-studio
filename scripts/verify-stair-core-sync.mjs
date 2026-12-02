import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { output, stairCoreManifest } from './stair-core-manifest.mjs';

const recorded = JSON.parse(readFileSync(path.join(output, 'build-manifest.json'), 'utf8'));
assert.deepEqual(recorded, stairCoreManifest(),
  'Rust bron en WebAssembly verschillen. Voer npm run build:stair-core uit en neem de gegenereerde bestanden mee.');
console.log('Rust bron en meegeleverde WebAssembly komen overeen.');
