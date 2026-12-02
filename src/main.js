import { mount } from 'svelte';
import App from './App.svelte';
import './style.css';
import { applyPreferences, loadPreferences } from './blueprint-shell.js';
import { registerStairCore, registerEstimateCore, registerStraightTreadCore, registerStandardLandingCore, registerClosedStringerCore } from './stair.js';
import { registerWinderCore, registerWinderBeamCore, registerWinderMitreCore, registerWinderRailCutCore } from './winder.js';
import { registerWinderBoardCore } from './winder-parts.js';
import { registerEscapeCore } from './escape-capacity.js';
import { registerGoingBandCore } from './going-band.js';
import { registerSupportDetailCore } from './support-detail.js';
import { registerResistanceCore } from './tread-resistance.js';
import { registerCutStringerCore } from './cut-stringer.js';
import initStairCore, { derive_stair_json, derive_winder_base_json, calculate_estimate_json, check_escape_capacity_json, going_band_width_json, check_support_detail_json, resistance_rows_json, straight_treads_json, standard_landings_json, closed_stringer_json, cut_stringer_blank_json, winder_beam_json, winder_board_json, winder_mitre_json, winder_rail_cut_json } from './stair-core-wasm/stair_core.js';

applyPreferences(loadPreferences());
try {
  await initStairCore();
  registerStairCore(stair => JSON.parse(derive_stair_json(JSON.stringify(stair))));
  registerWinderCore(stair => JSON.parse(derive_winder_base_json(JSON.stringify(stair))));
  registerWinderBeamCore(data => JSON.parse(winder_beam_json(JSON.stringify(data))));
  registerWinderMitreCore(data => JSON.parse(winder_mitre_json(JSON.stringify(data))));
  registerWinderRailCutCore(data => JSON.parse(winder_rail_cut_json(JSON.stringify(data))));
  registerWinderBoardCore(tread => JSON.parse(winder_board_json(JSON.stringify(tread))));
  registerEstimateCore((geometry, estimate, cncAllowance) =>
    JSON.parse(calculate_estimate_json(JSON.stringify({geometry, estimate, cncAllowance}))));
  registerEscapeCore((input, model, geometry) =>
    JSON.parse(check_escape_capacity_json(JSON.stringify({input, model, geometry}))));
  registerGoingBandCore((front, normal, contour, minimum) =>
    going_band_width_json(JSON.stringify({front, normal, contour, minimum})));
  registerSupportDetailCore((input, reactionKn, tread) =>
    JSON.parse(check_support_detail_json(JSON.stringify({input, reactionKn, tread}))));
  registerResistanceCore((input, tread) =>
    JSON.parse(resistance_rows_json(JSON.stringify({input, tread}))));
  registerStraightTreadCore((stair, dimensions) =>
    JSON.parse(straight_treads_json(JSON.stringify({stair, dimensions}))));
  registerStandardLandingCore((stair, dimensions) =>
    JSON.parse(standard_landings_json(JSON.stringify({stair, dimensions}))));
  registerClosedStringerCore(data => JSON.parse(closed_stringer_json(JSON.stringify(data))));
  registerCutStringerCore(data => JSON.parse(cut_stringer_blank_json(JSON.stringify(data))));
} catch (error) {
  console.error('Rust trapkern kon niet worden geladen; de bestaande berekening blijft beschikbaar.', error);
}
mount(App, { target: document.getElementById('app') });
