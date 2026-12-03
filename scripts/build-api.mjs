// Bundles the headless API (api/stair-api.mjs) into dist-api/: one ES module for Node 20+ with its WASM files next to it
// (the stair kernel, web-ifc for the IFC export and manifold-3d for solids). No node_modules are needed where it runs.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-api');
const require = createRequire(import.meta.url);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [join(root, 'api/stair-api.mjs')],
  outfile: join(out, 'stair-api.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  legalComments: 'eof',
  // web-ifc and manifold-3d are CommonJS: require() and __dirname for Node's own modules and their WASM.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; import { fileURLToPath as __fileURLToPath } from 'node:url'; const require = __createRequire(import.meta.url); const __filename = __fileURLToPath(import.meta.url); const __dirname = __fileURLToPath(new URL('.', import.meta.url));" },
  // Vite-only asset imports (`?url`) are behind `import.meta.env`, which is undefined in Node: never loaded here.
  external: ['*?url'],
  logLevel: 'warning',
});
copyFileSync(join(root, 'src/stair-core-wasm/stair_core_bg.wasm'), join(out, 'stair_core_bg.wasm'));
copyFileSync(require.resolve('web-ifc/web-ifc-node.wasm'), join(out, 'web-ifc-node.wasm'));
// manifold-3d (solids for the full-contour joinery) looks for its WASM next to the running script.
copyFileSync(require.resolve('manifold-3d/manifold.wasm'), join(out, 'manifold.wasm'));
console.log(`API gebundeld in ${out}`);
