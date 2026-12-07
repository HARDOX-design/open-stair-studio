import { registerExchangeFiles } from './exchange-files.js';
// Registers the Rust/WASM stair kernel with the JavaScript model, for the app and the headless API alike.
import { registerSupplierLayoutCore } from './supplier-model.js';
import { registerSupplierStationCore } from './supplier-stations.js';
import { registerContourGridCore } from './clipper-paths.js';
import { registerGangwayTrack } from './components/gangway-track.js';
import { registerGangwayForces } from './components/gangway.js';
import { registerLandingResistanceCore } from './landing-joint-check.js';
import { registerDxfCore } from './workshop-dxf.js';
import { registerIfcAttributeCore } from './ifc-attributes.js';
import { registerIfcStructureCore } from './ifcx-structure.js';
import { registerMachiningProgramCore } from "./machining-program.js";
import { registerTriangulationCore } from './triangulate-plan.js';
import { registerContourBooleanCore } from './contour-boolean.js';
import { registerAaNewelNcCore } from './aa-post-cam.js';
import { registerFixtureCore } from './cnc-fixture.js';
import { registerNewelNcCore } from './newel-cam.js';
import { registerStairCore, registerEstimateCore, registerStraightTreadCore, registerStandardLandingCore, registerClosedStringerCore } from './stair.js';
import { registerAutomaticRailsCore, registerWinderCore, registerWinderBeamCore, registerWinderMitreCore, registerWinderRailCutCore } from './winder.js';
import { registerModelAssemblyCore } from './model-assembly.js';
import { registerWinderBoardCore } from './winder-parts.js';
import { registerEscapeCore } from './escape-capacity.js';
import { registerGoingBandCore } from './going-band.js';
import { registerSupportDetailCore } from './support-detail.js';
import { registerResistanceCore } from './tread-resistance.js';
import { registerCutStringerCore } from './cut-stringer.js';
import { registerTreadContoursCore } from './tread-contours.js';
import { registerStringerEndsCore } from './timber-stringer-ends.js';
import { registerPostContourCore } from './post-contours.js';
import { registerMeshVolumeCore } from './ifc-tessellate.js';
import { registerProjectValidationCore } from './project-validation.js';
import { registerProfileNcCore } from './profile-nc.js';
import { registerExchangeTransformCore } from './exchange-vertices.js';
import { registerEngineeringCore, engineeringValidationSchema } from './engineering.js';
import { registerPrecastCore } from './precast-engineering.js';
import { registerSteelCore } from './components/steel-design.js';
import { registerGlassCore } from './components/glass-plate-element.js';
import { registerPocketCamCore } from './pocket-core.js';
import { componentTypes, wellFields, placementFields, emptyWell } from './stairwell.js';
import { groundTypes } from './connection-ground.js';
import { liftPlanFields } from './precast-plans.js';

import { registerComponentValidation, componentJsonValue } from './component-validation.js';
import initStairCore, {
  configure_component_schema, validate_component_json,
  supplier_layout_json, map_supplier_stations, supplier_planes, supplier_knots, contour_grid, contour_ccw, compensated_profile, inset_line_range,
  gangway_track_json, gangway_forces_json,
  landing_resistance_json,
  ifc_step_records, ifcx_document, csv_document, json_document, workshop_zip,
  dxf_entities_text, dxf_document,
  ifc_attributes_json, ifc_faceted_shell_json, ifcx_structure_json, pocket_cam_json, machining_program_json,
  triangulate_plan, contour_boolean_json,
  engineering_loads, precast_lift_actions, precast_lift_shares, precast_mould_contact, precast_handling, precast_local_detail_json, precast_anchor_interaction,
  precast_beam, precast_moment, precast_section, steel_anchor, steel_connection,
  steel_beam, steel_stringer, floating_response, glass_plate_json, glass_element, glass_factor, glass_solve, glass_edge, glass_strip,
  elevation_points_json, stair_views_json, model_schedule_json, automatic_rails_json, exchange_vertices, newel_nc_json, derive_stair_json, derive_winder_base_json,
  calculate_estimate_json, check_escape_capacity_json, going_band_width_json, check_support_detail_json,
  resistance_rows_json, straight_treads_json, standard_landings_json, closed_stringer_json,
  cut_stringer_blank_json, winder_beam_json, winder_board_json, winder_mitre_json,
  winder_rail_cut_json, tread_contours_json, stringer_ends_json, post_contours_json,
  mesh_volume_json, project_validation_json, profile_nc_json
} from './stair-core-wasm/stair_core.js';

// wasm-bindgen throws a string for a Rust validation error. UI and API
// callers both read Error.message when presenting rejected geometry.
function jsonKernel(calculate, replacer) {
  return data => {
    try { return JSON.parse(calculate(JSON.stringify(data, replacer))); }
    catch (error) { throw error instanceof Error ? error : new Error(String(error)); }
  };
}

/** Load the kernel (`wasm`: the module bytes or URL; the default is the bundled file) and register every calculation. */
export async function registerRustCore(wasm) {
  await initStairCore(wasm === undefined ? undefined : { module_or_path: wasm });
  configure_component_schema(JSON.stringify({
    types: Object.fromEntries(componentTypes.map(type => [type.id, type.fields])),
    well: wellFields, placement: placementFields, defaults: emptyWell, engineering: engineeringValidationSchema(),
    lift: liftPlanFields, ground: groundTypes.map(([key]) => key)
  }));
  registerComponentValidation(input => jsonKernel(validate_component_json,
    ['well','ground'].includes(input.op) ? componentJsonValue : undefined)(input));
  registerEngineeringCore(engineering_loads);
  registerPrecastCore({precast_beam,precast_moment,precast_section,precast_lift_actions,precast_lift_shares,precast_mould_contact,
    precast_handling,precast_local_detail_json,precast_anchor_interaction});
  registerGangwayTrack(jsonKernel(gangway_track_json));
  registerGangwayForces(jsonKernel(gangway_forces_json));
  registerExchangeFiles({step:ifc_step_records, ifcx:ifcx_document, csv:csv_document, json:json_document, zip:workshop_zip});
  registerDxfCore(dxf_entities_text, dxf_document);
  registerSteelCore({steel_beam,steel_stringer,steel_anchor,steel_connection});
  registerGlassCore({glass_plate_json, floating_response, glass_element, glass_factor, glass_solve, glass_edge, glass_strip});
  registerSupplierLayoutCore(jsonKernel(supplier_layout_json));
  registerSupplierStationCore(map_supplier_stations,supplier_planes,supplier_knots);
  registerContourGridCore(contour_grid,contour_ccw,compensated_profile,inset_line_range);
  registerTriangulationCore(triangulate_plan);
  registerContourBooleanCore(jsonKernel(contour_boolean_json));
  registerAaNewelNcCore(jsonKernel(newel_nc_json));
  registerFixtureCore(jsonKernel(newel_nc_json));
  registerNewelNcCore(jsonKernel(newel_nc_json));
  registerTreadContoursCore(jsonKernel(tread_contours_json));
  registerStringerEndsCore(jsonKernel(stringer_ends_json));
  registerPocketCamCore(jsonKernel(pocket_cam_json));
  registerLandingResistanceCore(jsonKernel(landing_resistance_json));
  registerMachiningProgramCore(jsonKernel(machining_program_json));
  registerIfcAttributeCore(jsonKernel(ifc_attributes_json),jsonKernel(ifc_faceted_shell_json));
  registerIfcStructureCore(jsonKernel(ifcx_structure_json));
  registerMeshVolumeCore(jsonKernel(mesh_volume_json));
  registerProjectValidationCore(jsonKernel(project_validation_json));
  registerProfileNcCore(jsonKernel(profile_nc_json));
  registerExchangeTransformCore(exchange_vertices);
  registerPostContourCore(jsonKernel(post_contours_json));
  registerStairCore(jsonKernel(derive_stair_json));
  registerModelAssemblyCore(jsonKernel(stair_views_json),jsonKernel(model_schedule_json),jsonKernel(elevation_points_json));
  registerAutomaticRailsCore(jsonKernel(automatic_rails_json));
  registerWinderCore(jsonKernel(derive_winder_base_json));
  registerWinderBeamCore(jsonKernel(winder_beam_json));
  registerWinderMitreCore(jsonKernel(winder_mitre_json));
  registerWinderRailCutCore(jsonKernel(winder_rail_cut_json));
  registerWinderBoardCore(jsonKernel(winder_board_json));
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
  registerClosedStringerCore(jsonKernel(closed_stringer_json));
  registerCutStringerCore(jsonKernel(cut_stringer_blank_json));
}
