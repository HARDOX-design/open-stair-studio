import {projectValidation} from './project-validation.js';
export const twoQuarterDefaults = {
  twoQuarterLayout: 'automatic', outerLength: null, outerDepth: null, middleOffset: 0,
  firstQuarterAngles: [22.5,22.5,22.5,22.5], secondQuarterAngles: [22.5,22.5,22.5,22.5],
  firstQuarterOffsets: [], secondQuarterOffsets: [],
  winderStringerProfile:'automatic', winderCornerRebate:12
};

export const devriesTwoQuarterSettings = {
  type: 'two_quarter_winder', twoQuarterLayout: 'dimensioned', outerLength: 3140, outerDepth: 992, middleOffset: 20.034,
  // Measured between successive riser faces, with the final angle closing each quarter.
  firstQuarterAngles: [18.533,18.809,17.920,18.040,16.698],
  secondQuarterAngles: [17.639,17.746,16.945,18.731,18.939],
  width: 966, floorHeight: 2900, risers: 16, going: 220.513, entrySteps: 0, middleSteps: 5,
  outerShape: 'square', nosing: 0, wel: 45, treadThickness: 38, stringerThickness: 38,
  stringerLeft: 'housed', stringerRight: 'housed', riserBoards: 'closed', riserThickness: 13,
  riserJoint: 'butt', riserPosition: 'auto', railSide: 'none', wellatType: 'none', noseProfile: 'square'
};

// Local along/across coordinates mirror with the stair. Base and top use
// the lower finished floor as their vertical datum, in millimetres.
export const newelDimensions = [
  {suffix:'Width', label:'Breedte langs het tussenstuk', min:10, max:1000},
  {suffix:'Depth', label:'Diepte dwars op het tussenstuk', min:10, max:1000},
  {suffix:'OffsetAlong', label:'Hart vanaf de binnenhoek naar het tussenstuk', min:-3000, max:3000},
  {suffix:'OffsetAcross', label:'Hart vanaf hart binnenwang naar buitenwang', min:-3000, max:3000},
  {suffix:'Base', label:'Onderkant boven vertrekvloer', min:-10000, max:20000},
  {suffix:'Top', label:'Bovenkant boven vertrekvloer', min:-10000, max:20000},
  {suffix:'EndGoing', label:'Smalle aantrede bij het kopvlak', min:0.1, max:600},
  {suffix:'Housing', label:'Insteekdiepte in de spil', min:0, max:150},
  {suffix:'Clearance', label:'Totale hoogtespeling in het huis', min:0, max:3}
];

export const newelDefaults = Object.fromEntries(['lower','upper'].flatMap(corner =>
  Object.entries({Enabled:false, Width:114, Depth:66, OffsetAlong:43, OffsetAcross:0, Base:0,
    Top:corner === 'lower' ? 2900 : 3950, EndGoing:corner === 'lower' ? 20.552 : 13.892,
    Housing:0, Clearance:0}).map(([name,value]) => [corner+'Newel'+name,value])));

export const devriesNewelSettings = {
  ...devriesTwoQuarterSettings, ...newelDefaults, lowerNewelEnabled:true, upperNewelEnabled:true
};

export const devriesIfcDepth = 992.105;

export const devriesDistributedSettings = {
  ...devriesNewelSettings, going:220.5126, middleOffset:20.0335,
  firstQuarterAngles:[18.533458,18.809089,17.919678,18.040211,16.697564],
  secondQuarterAngles:[17.639417,17.746161,16.944979,18.731450,18.937993],
  // Signed millimetres normal to the riser lines in the supplier IFC.
  // The two boundaries of the straight middle flight remain anchored.
  firstQuarterOffsets:[-0.105,-0.099281,-11.220944,-15.248126,-18.630004],
  secondQuarterOffsets:[3.135189,-0.011552,7.868482,0.000061,0]
};

// The open supplier design has its own dividing planes and lower newel.
// The straight middle flight fixes both the going and the stations of its
// neighbouring quarter ends. The remaining offsets move each shared plane
// along its normal, keeping the 45 mm wel and the post notches editable.
export const devriesOpenTwoQuarterSettings = {
  ...devriesNewelSettings, outerDepth:984.372, going:220, middleOffset:23.898,
  riserBoards:'none', floorNosing:true, lowerNewelTop:2180.911, stringerUpstand:0, stringerDepth:280,
  stringerTopFinish:'floor-flush', stringerFootExtension:0, winderCornerRebate:12,
  lowerNewelEndGoing:8.8862204, upperNewelEndGoing:27.5441221,
  firstQuarterAngles:[19.08170394,18.94198403,17.71930407,18.77297040,15.48403755],
  secondQuarterAngles:[16.53060012,17.70687756,17.88346431,19.04406353,18.83499448],
  firstQuarterOffsets:[-5.372,0,-9.1373304,-10.7851426,-25.9921285],
  secondQuarterOffsets:[15.0153630,12.5072391,9.6379311,0,-13],
  winderStringerProfile:'surveyed-open'
};

export function quarterOffsetError(offsets, treadCount) {
  const issue=projectValidation({kind:'offsets', values:offsets, count:treadCount});
  if (issue!==undefined) return issue;
  if (!Array.isArray(offsets) || offsets.length > 8 ||
      (offsets.length && (offsets.length < 2 || (treadCount !== undefined && offsets.length !== treadCount))))
    return 'Geef één grensverschuiving per verdreven trede op of kies de automatische verdeling.';
  if (!Array.from(offsets).every(Number.isFinite)) return 'Elke grensverschuiving moet een eindige maat in millimeters zijn.';
  return null;
}

export function equalQuarterAngles(count) {
  const increment = Number((90 / count).toFixed(3));
  return [...Array(count-1).fill(increment), Number((90 - (count-1)*increment).toFixed(3))];
}

export function quarterAngleError(angles) {
  const issue=projectValidation({kind:'angles', values:angles});
  if (issue!==undefined) return issue;
  if (!Array.isArray(angles) || angles.length < 2 || angles.length > 8)
    return 'Kies twee tot acht verdreven treden per kwart.';
  if (!angles.every(angle => Number.isFinite(angle) && angle > 0 && angle < 90))
    return 'Elke draaihoek moet tussen 0° en 90° liggen.';
  if (Math.abs(angles.reduce((sum, angle) => sum + angle, 0) - 90) > 1e-6)
    return 'De draaihoeken van één kwart moeten samen 90° zijn.';
  return null;
}
