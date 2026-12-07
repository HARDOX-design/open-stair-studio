import { readFileSync } from 'node:fs';
import { registerRustCore } from '../src/stair-core-register.js';

await registerRustCore(readFileSync(new URL('../src/stair-core-wasm/stair_core_bg.wasm', import.meta.url)));
