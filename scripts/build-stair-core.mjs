import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { stairCoreManifest } from './stair-core-manifest.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const crate = path.join(root, 'crates', 'stair-core');
const bindings = path.join(root, 'target', 'stair-core-bindings');
const output = path.join(root, 'src', 'stair-core-wasm');
const result = spawnSync('wasm-pack', [
  'build', crate, '--target', 'web', '--release', '--out-dir', bindings,
  '--no-typescript', '--no-opt', '--locked'
], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
mkdirSync(output, { recursive: true });
for (const name of ['stair_core.js', 'stair_core_bg.wasm']) {
  copyFileSync(path.join(bindings, name), path.join(output, name));
}
writeFileSync(path.join(output, 'build-manifest.json'),
  JSON.stringify(stairCoreManifest(), null, 2) + '\n');
