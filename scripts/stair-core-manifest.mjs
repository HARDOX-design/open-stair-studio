import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
const sourceRoot = path.join(root, 'crates', 'stair-core');
export const output = path.join(root, 'src', 'stair-core-wasm');

function rustFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? rustFiles(file) : entry.name.endsWith('.rs') ? [file] : [];
  });
}

function digest(files) {
  const hash = createHash('sha256');
  for (const file of files.sort()) {
    hash.update(path.relative(root, file).replaceAll('\\', '/'));
    hash.update('\0');
    hash.update(readFileSync(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function stairCoreManifest() {
  return {
    sourceSha256: digest([path.join(root, 'Cargo.toml'), path.join(root, 'Cargo.lock'),
      path.join(sourceRoot, 'Cargo.toml'),
      path.join(root, 'scripts', 'build-stair-core.mjs'),
      path.join(root, 'scripts', 'stair-core-manifest.mjs'),
      ...rustFiles(path.join(sourceRoot, 'src'))]),
    bindingsSha256: digest(['stair_core.js', 'stair_core_bg.wasm'].map(name => path.join(output, name)))
  };
}
