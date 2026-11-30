import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  build: { target: 'es2022' },
  optimizeDeps: { exclude: ['manifold-3d'] },
  server: { watch: { ignored: ['**/target/**', '**/target-*/**', '**/src-tauri/target/**'] } }
});
