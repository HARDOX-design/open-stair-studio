import { mount } from 'svelte';
import App from './App.svelte';
import './style.css';
import { applyPreferences, loadPreferences } from './blueprint-shell.js';
import { registerRustCore } from './stair-core-register.js';

applyPreferences(loadPreferences());
try {
  await registerRustCore();
} catch (error) {
  console.error('Rust trapkern kon niet worden geladen; de bestaande berekening blijft beschikbaar.', error);
}
mount(App, { target: document.getElementById('app') });
