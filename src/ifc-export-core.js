import { saveIfcFile } from './exchange-files.js';
import { facetedShell } from './ifc-attributes.js';
import { tessellate } from './ifc-tessellate.js';
import {isSurveyedQuarter} from './single-quarter-settings.js';
import {isAaQuarter} from './aa-quarter-settings.js';
import { newelShell } from './newel-shell.js';
import { compressedModelGuid, ifcModelId } from './ifc-identity.js';
import { stairMeasureProperties } from './ifc-stair-properties.js';
import { effectiveWel, rearButtCheekHousings, rearFixedRisers, usesRiserGrooves } from './timber-riser.js';
import * as IFC from 'web-ifc';
import { generateStairGeometry, inspectStair, stairForSystem } from './stair.js';
import { defaultEngineering, deriveEngineering } from './engineering.js';
import { buildStairDetails } from './stair-details.js';
import { profileTimberTread } from './timber-tread-profile.js';
import { checkLandingJoints } from './landing-joint-check.js';
import { buildWorkshop } from './workshop.js';
import { laminatedTimberName } from './timber-settings.js';
import { resolvedNaakt } from './naakt.js';

const enumValue = value => ({ type: 3, value });
const stairTypes = {
  straight: 'STRAIGHT_RUN_STAIR',
  quarter_turn: 'QUARTER_TURN_STAIR',
  landing: 'TWO_STRAIGHT_RUN_STAIR',
  half_turn: 'HALF_TURN_STAIR',
  quarter_winder: 'QUARTER_WINDING_STAIR',
  half_winder: 'HALF_WINDING_STAIR',
  two_quarter_winder: 'TWO_QUARTER_WINDING_STAIR'
};

export function createIfc4WithApi(api, model, geometry) {
  const stair = model.stair;
  if (model.stairEnabled === false || !stair) throw new Error('Kies eerst een traptype.');
  const structureType = model.engineering?.structureType ?? 'timber';
  if (structureType === 'clt' || (structureType !== 'timber' &&
      (stair.floorNosing || isSurveyedQuarter(stair) || isAaQuarter(stair) || stair.winderStringerProfile==='surveyed-open' || stair.type==='half_turn' && stair.returnFlightOffset || stair.type==='quarter_turn' && stair.quarterDepartureOffset)))
    geometry = generateStairGeometry(stairForSystem(stair, structureType), {projectIsometric:false});
  else if (structureType !== 'timber' && geometry.stringers.some(b => b.planLamination))
    geometry = generateStairGeometry({...stair,winderCurveSide:'none'},{projectIsometric:false});
  // An unprofiled design check admits concept designs with outstanding Bbl findings.
  const issue = inspectStair({stair,engineering:model.engineering}).find(item => item.level === 'error');
  if (issue) throw new Error(issue.detail);
  const joinedRisers = (model.engineering?.structureType ?? 'timber') === 'timber'
    && (usesRiserGrooves(stair) || rearButtCheekHousings(stair, model.joinery));
  const fullTreads=(model.engineering?.structureType??'timber')==='timber' && model.joinery?.type==='full-contour';
  const planCurved=(model.engineering?.structureType??'timber')==='timber' && geometry.stringers.some(b=>b.planLamination);
  const housedSawn=structureType==='timber' && model.joinery?.type==='housed' && geometry.stringers.some(b=>b.sawnProfile);
  const housedLanding=(model.engineering?.structureType??'timber')==='timber' &&
    geometry.landingConnections?.length > 0 && model.joinery?.type === 'housed';
  if ((joinedRisers && !geometry.riserJoinery) || ((fullTreads || housedLanding || planCurved || housedSawn) && !geometry.finishedTimber))
    geometry = buildWorkshop(geometry, model, geometry.detailParts);
  if (joinedRisers || fullTreads || housedLanding || planCurved || housedSawn) {
    const error = [...(geometry.housings?.issues ?? []), ...(geometry.riserJoinery?.issues ?? [])]
      .find(item => item.level === 'error');
    if (error) throw new Error(error.message ?? error.detail);
  }
  const rectangular = [...geometry.stringers, ...geometry.landings,
    ...(model.engineering?.structureType === 'timber' ? geometry.landingFrame ?? [] : [])];
  if (!geometry.dimensions.family.winder) rectangular.push(...geometry.treads);
  if (!geometry.treads.length || rectangular.some(part => [part.length, part.width, part.thickness].some(value => !Number.isFinite(value) || value <= 0))) {
    throw new Error('Elke IFC-extrusie vereist drie positieve, eindige afmetingen.');
  }
  if (geometry.dimensions.family.winder) {
    for (const tread of geometry.treads) {
      if (!Number.isFinite(tread.thickness) || tread.thickness <= 0 || !Number.isFinite(tread.elevation) ||
          tread.points.length < 3 || tread.points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
        throw new Error(`Ongeldige contour, hoogte of dikte voor trede ${tread.id}.`);
      }
    }
  }
  const sid = api.CreateModel({
    schema: IFC.Schemas.IFC4,
    name: `${model.project.number}-${stair.mark}.ifc`,
    description: ['Conceptuele trapcoordinatie uit Open Stair Studio'],
    authors: ['OpenAEC'], organizations: ['OpenAEC'], authorization: 'Concept geometry'
  });
  try {
    return writeModel(api, sid, model, geometry);
  } finally {
    api.CloseModel(sid);
  }
}

function writeModel(api, sid, model, geometry) {
  const stair = model.stair;
  const d = geometry.dimensions;
  const commonRise = d.flightRises.every(rise => Math.abs(rise - d.flightRises[0]) < 1e-8) ? d.flightRises[0] : null;
  const engineering = { ...defaultEngineering, ...model.engineering };
  const resolvedMaterial = engineering.structureType === 'timber' ? resolvedNaakt(stair) : null;
  const naakt = resolvedMaterial
    ? [resolvedMaterial.materialName, resolvedMaterial.materialFeature, resolvedMaterial.materialApplication]
    : ['', '', ''];
  const specifiedTimber = naakt.every(Boolean) ? naakt.join(' - ') : stair.material;
  const detailParts = engineering.structureType === 'timber' ? geometry.detailParts ?? buildStairDetails(stair, geometry) : [];
  const dossier = deriveEngineering(model, geometry);
  const landingJointCheck = checkLandingJoints(model, geometry);
  const engineeredTreads = engineering.structureType !== 'timber';
  const nosingProjection = engineering.structureType === 'clt' ? stair.cltWel ?? 0 : effectiveWel(stair);
  const joined = !engineeredTreads && Boolean(geometry.riserJoinery?.pockets.length);
  const housedButtEnds = joined && rearButtCheekHousings(stair, model.joinery);
  const surfaceTreads = ['grating', 'custom'].includes(engineering.structureType);
  const profiledTimber=!engineeredTreads&&['round','bevel'].includes(stair.noseProfile);
  let profiledTreadBrepCount=0;
  const mm = value => Number(value) / 1000;
  const e = (type, ...args) => api.CreateIfcEntity(sid, type, ...args);
  const namespace = ifcModelId(model);
  const guid = (...keys) => api.CreateIfcType(sid, IFC.IFCGLOBALLYUNIQUEID, compressedModelGuid(namespace, ...keys));
  const partKey = id => id.startsWith(stair.mark + '-') ? id.slice(stair.mark.length + 1) : id;
  const partGuid = id => guid('part', partKey(id));
  const label = value => api.CreateIfcType(sid, IFC.IFCLABEL, String(value ?? ''));
  const text = value => api.CreateIfcType(sid, IFC.IFCTEXT, String(value ?? ''));
  const identifier = value => api.CreateIfcType(sid, IFC.IFCIDENTIFIER, String(value ?? ''));
  const length = value => api.CreateIfcType(sid, IFC.IFCLENGTHMEASURE, mm(value));
  const real = value => api.CreateIfcType(sid, IFC.IFCREAL, Number(value));
  const point = xyz => e(IFC.IFCCARTESIANPOINT, xyz.map(value => length(value * 1000)));
  const direction = xyz => e(IFC.IFCDIRECTION, xyz.map(real));
  const axis3 = (xyz = [0, 0, 0], z = [0, 0, 1], x = [1, 0, 0]) => e(IFC.IFCAXIS2PLACEMENT3D, point(xyz), direction(z), direction(x));
  const localPlacement = (parent = null, xyz = [0, 0, 0]) => e(IFC.IFCLOCALPLACEMENT, parent, axis3(xyz));
  const placementAlong = (xyz, zAxis, xAxis) => axis3(xyz, zAxis, xAxis);
  const unit = (kind, prefix, name) => e(IFC.IFCSIUNIT, enumValue(kind), prefix ? enumValue(prefix) : null, enumValue(name));
  const squareMetre = unit('AREAUNIT', null, 'SQUARE_METRE');
  const unitAssignment = e(IFC.IFCUNITASSIGNMENT, [
    unit('LENGTHUNIT', null, 'METRE'), squareMetre,
    unit('VOLUMEUNIT', null, 'CUBIC_METRE'), unit('PLANEANGLEUNIT', null, 'RADIAN')
  ]);
  const world = axis3();
  const context = e(IFC.IFCGEOMETRICREPRESENTATIONCONTEXT, null, label('Model'), api.CreateIfcType(sid, IFC.IFCINTEGER, 3), real(1e-5), world, null);
  const project = e(IFC.IFCPROJECT, guid('project'), null, label(model.project.name), text(model.project.number), null, null, null, [context], unitAssignment);

  const bim = model.bim ?? { originX: 0, originY: 0, originZ: 0, originRotationDeg: 0, originAgreed: false };
  const rotation = Number(bim.originRotationDeg ?? 0) * Math.PI / 180;
  const sitePlacement = e(IFC.IFCLOCALPLACEMENT, null,
    axis3([mm(bim.originX), mm(bim.originY), mm(bim.originZ)], [0,0,1], [Math.cos(rotation),Math.sin(rotation),0]));
  const site = e(IFC.IFCSITE, guid('site'), null, label(model.project.location || 'Projectlocatie'), null, null, sitePlacement, null, null, enumValue('ELEMENT'), null, null, null, null, null);
  const buildingPlacement = localPlacement(sitePlacement);
  const building = e(IFC.IFCBUILDING, guid('building'), null, label(model.project.name), null, null, buildingPlacement, null, null, enumValue('ELEMENT'), null, null, null);
  const storeyPlacement = localPlacement(buildingPlacement);
  const storey = e(IFC.IFCBUILDINGSTOREY, guid('storey'), null, label('Verdieping 01'), null, null, storeyPlacement, null, null, enumValue('ELEMENT'), length(0));
  const stairPlacement = localPlacement(storeyPlacement);
  const stairType = stairTypes[stair.type] ?? 'NOTDEFINED';
  const windingFlight = d.family.winder === true;
  const fixedEnvelope = stair.type === 'two_quarter_winder' && stair.twoQuarterLayout === 'dimensioned';
  const aaQuarter=engineering.structureType==='timber' && isAaQuarter(stair);
  const singleQuarter=engineering.structureType==='timber' && (isSurveyedQuarter(stair) || aaQuarter);
  const stairElement = e(IFC.IFCSTAIR, guid('stair'), null, label(`${stair.mark} · ${stair.name}`), text('Open Stair Studio · conceptmodel; niet voor productie of vergunningstoets'), label(stair.type), stairPlacement, null, identifier(stair.mark), enumValue(stairType));
  const millimetre = unit('LENGTHUNIT', 'MILLI', 'METRE');
  const singleProperty = ([name, type, value, propertyUnit = type === IFC.IFCLENGTHMEASURE ? millimetre : null]) =>
    e(IFC.IFCPROPERTYSINGLEVALUE, identifier(name), null, api.CreateIfcType(sid, type, value), propertyUnit);
  const technicalProperties = [
    ['TreadSystem', IFC.IFCLABEL, dossier.structureLabel],
    ['SupportArrangement', IFC.IFCLABEL, dossier.supportLabel],
    ['SourceProduct', IFC.IFCTEXT, engineering.sourceProduct],
    ['ProductBuildUp', IFC.IFCTEXT, engineering.productBasis],
    ['LoadDirectionAndConnections', IFC.IFCTEXT, engineering.arrangement],
    ['CustomConstruction', IFC.IFCTEXT, engineering.structureType === 'custom' ? engineering.customDescription : ''],
    ['DeclaredSpan_mm', IFC.IFCLENGTHMEASURE, engineering.spanMm],
    ['DeclaredAreaLoad_kNPerM2', IFC.IFCPRESSUREMEASURE, engineering.loadArea, unit('PRESSUREUNIT', 'KILO', 'PASCAL')],
    ['DeclaredPointLoad_kN', IFC.IFCFORCEMEASURE, engineering.loadPoint, unit('FORCEUNIT', 'KILO', 'NEWTON')]
  ].filter(([, , value]) => value != null && value !== '');
  const stairProperties = [
    ['StairFamily', IFC.IFCLABEL, d.family.label], ['DesignStatus', IFC.IFCLABEL, 'Concept'],
    ['EngineeringUse', IFC.IFCLABEL, dossier.useLabel],
    ...(['glass', 'grating', 'clt'].includes(engineering.structureType) ? [
      ['TreadStructuralCheckStatus', IFC.IFCLABEL, dossier.resistance.status],
      ['TreadStructuralCheckScope', IFC.IFCTEXT, dossier.resistance.scope]
    ] : []),
    ...(engineering.use !== 'regular' ? [
      ['EscapeCapacityCheckStatus', IFC.IFCLABEL, dossier.escape.status],
      ['EscapeCapacityCheckScope', IFC.IFCTEXT, dossier.escape.scope],
      ...(dossier.escape.capacity != null ? [['EscapeCapacityPersons', IFC.IFCINTEGER, dossier.escape.capacity]] : []),
      ...(engineering.escapePersons != null ? [['AssignedPersons', IFC.IFCINTEGER, engineering.escapePersons]] : [])
    ] : []),
    ...(engineering.use !== 'regular' && engineering.escapeBasis ? [['EscapeRouteBasis', IFC.IFCTEXT, engineering.escapeBasis]] : []),
    ...(engineering.notes ? [['EngineeringNotes', IFC.IFCTEXT, engineering.notes]] : []),
    ...(engineeredTreads ? [
      ['TreadSystem', IFC.IFCLABEL, dossier.structureLabel],
      ['GeometryScope', IFC.IFCTEXT, 'Treden volgens nominale ontwerpcontour. Ruimte voor wangen en bordessen is gereserveerd.']
    ] : [['Material', IFC.IFCLABEL, stair.material], ...technicalProperties]),
    ['FloorToFloorHeight_mm', IFC.IFCLENGTHMEASURE, stair.floorHeight],
    ['OverallWidth_mm', IFC.IFCLENGTHMEASURE, stair.width], ['ClearTreadWidth_mm', IFC.IFCLENGTHMEASURE, d.clearWidth ?? geometry.treads[0].width], ['RiserCount', IFC.IFCINTEGER, d.risers],
    ...(commonRise === null ? [] : [['RiserHeight_mm', IFC.IFCLENGTHMEASURE, commonRise]]),
    ...(geometry.landings.length ? [['LandingElevation_mm', IFC.IFCLENGTHMEASURE, geometry.landings[0].elevation]] : []),
    ['Going_mm', IFC.IFCLENGTHMEASURE, stair.going],
    ['TreadPositionAlongWalkingLine_mm', IFC.IFCLENGTHMEASURE, stair.nosing],
    ...(!engineeredTreads && stair.type==='quarter_turn' ? [
      ['NominalLandingLength_mm', IFC.IFCLENGTHMEASURE, stair.landingLength],
      ['QuarterDepartureOffset_mm', IFC.IFCLENGTHMEASURE, stair.quarterDepartureOffset ?? 0]
    ] : []),
    ...(!engineeredTreads && stair.type==='half_turn' ? [
      ['NominalLandingLength_mm', IFC.IFCLENGTHMEASURE, stair.landingLength],
      ['ReturnFlightOffset_mm', IFC.IFCLENGTHMEASURE, stair.returnFlightOffset ?? 0],
      ['GapBetweenFlights_mm', IFC.IFCLENGTHMEASURE, stair.laneGap]
    ] : []),
    ...(!engineeredTreads || engineering.structureType === 'clt' ? [['DesignedNosingProjection_mm', IFC.IFCLENGTHMEASURE, nosingProjection]] : []),
    ...(stair.type === 'two_quarter_winder' ? [
      ['TwoQuarterLayout', IFC.IFCLABEL, stair.twoQuarterLayout ?? 'automatic'],
      ['MiddleStraightTreads', IFC.IFCINTEGER, d.middleSteps],
      ['MiddleStraightRun_mm', IFC.IFCLENGTHMEASURE, d.middleSteps * stair.going]
    ] : []),
    ['TreadCount', IFC.IFCINTEGER, d.treadCount],
    ...(joined ? [
      ['RiserJoint', IFC.IFCLABEL, housedButtEnds ? 'Tegen de achterrand, boven stuikend, volle kop in de wang' : stair.riserJoint==='full-contour' ? 'Volledige stootbordcontour in boventrede en wang' : rearFixedRisers(stair)
        ? 'Stootbord tegen de achterrand met bovenlip in een ondergroef' : 'Stootbord met gefreesde aansluiting'],
      ...(housedButtEnds ? [
        ['RiserStringerHousingDepth_mm', IFC.IFCLENGTHMEASURE, geometry.housings.settings.depth],
        ['RiserStringerHousingClearance_mm', IFC.IFCLENGTHMEASURE, geometry.housings.settings.clearance]
      ] : [['RiserGrooveDepth_mm', IFC.IFCLENGTHMEASURE, stair.riserGrooveDepth]]),
      ['RiserPocketCount', IFC.IFCINTEGER, geometry.riserJoinery.pockets.length]
    ] : []),
    ...(profiledTimber?[
      ['NosingProfile', IFC.IFCLABEL, stair.noseProfile==='round'?'Upper quarter round':'Upper 45 degree bevel'],
      ['NosingSize_mm', IFC.IFCLENGTHMEASURE, stair.noseSize]
    ]:[]),
    ...(engineeredTreads ? [] : [
      ['StringerType', IFC.IFCLABEL, geometry.stringers.some(b=>b.sawnProfile) ? 'Gezaagde houten wangen met kopsponning in de buitenhoek' : windingFlight ? 'Gesegmenteerde ingekroosde boom met verstek' : 'Zijbomen per zijde'],
      ['StringerUpstand_mm', IFC.IFCLENGTHMEASURE, stair.stringerUpstand??0],
      ['StringerLeft', IFC.IFCLABEL, stair.stringerLeft==='cut'?'Uitgezaagde keepboom':'Ingekroosde boom'],
      ['StringerRight', IFC.IFCLABEL, stair.stringerRight==='cut'?'Uitgezaagde keepboom':'Ingekroosde boom']]),
    ['Revision', IFC.IFCLABEL, model.project.revision],
    ...(aaQuarter ? [
      ['Supplier',IFC.IFCLABEL,'AA Trappen'],['CatalogueModel',IFC.IFCIDENTIFIER,stair.singleQuarterModel],
      ['StringerCount',IFC.IFCINTEGER,geometry.stringers.length],['HousingDepth_mm',IFC.IFCLENGTHMEASURE,stair.aaHousingDepth],
      ['TreadJoint',IFC.IFCLABEL,'Ingekroosde tredekop met taps toelopende flanken']
    ]:[]),
    ...(!engineeredTreads && ['housed','full-contour'].includes(model.joinery?.type) ? [
      ['TreadJoint', IFC.IFCLABEL, model.joinery.type==='full-contour'?'Volledige tredekop ingefreesd in de boom':'Housed tread with shouldered tongues'],
      ['HousingDepth_mm', IFC.IFCLENGTHMEASURE, model.joinery.depth],
      ['HousingTotalClearance_mm', IFC.IFCLENGTHMEASURE, model.joinery.clearance],
      ['HousingShoulder_mm', IFC.IFCLENGTHMEASURE, model.joinery.type==='full-contour'?0:model.joinery.endMargin],
      ['GeometryScope', IFC.IFCLABEL, geometry.finishedTimber?.size ? 'Afgewerkte houtcontouren en gefreesde verbindingen' : joined ? 'Treden met lippen en uitgefreesde stootbord- en tredehuizen' :
        'Nominal coordination solids. Joint geometry in workshop drawings and CAM.']
    ] : []),
    ...(windingFlight ? [
      ['TurnDirection', IFC.IFCLABEL, stair.turnDirection ?? 'left'],
      ['OuterShape', IFC.IFCLABEL, stair.outerShape ?? 'square'],
      ...(singleQuarter ? [
        ['SingleQuarterLayout',IFC.IFCLABEL,stair.singleQuarterModel],
        ['DesignOuterLength_mm',IFC.IFCLENGTHMEASURE,stair.outerLength],
        ['DesignOuterDepth_mm',IFC.IFCLENGTHMEASURE,stair.outerDepth],
        ['DevelopedWalkingLineLength_mm',IFC.IFCLENGTHMEASURE,d.totalRun],
        ...Array.from({length:16},(_,i)=>{
          const line='RiserLine'+String(i+1).padStart(2,'0');
          return [[line+'Offset_mm',IFC.IFCLENGTHMEASURE,stair.singleQuarterOffsets?.[i]??0],
            [line+'Rotation',IFC.IFCPLANEANGLEMEASURE,(stair.singleQuarterRotations?.[i]??0)*Math.PI/180]];
        }).flat()
      ] : fixedEnvelope ? [
        ['DesignOuterLength_mm', IFC.IFCLENGTHMEASURE, stair.outerLength],
        ['DesignOuterDepth_mm', IFC.IFCLENGTHMEASURE, stair.outerDepth],
        ['MiddleStraightOffset_mm', IFC.IFCLENGTHMEASURE, stair.middleOffset],
        ['DevelopedWalkingLineLength_mm', IFC.IFCLENGTHMEASURE, d.totalRun],
        ...[['Lower',stair.firstQuarterAngles,stair.firstQuarterOffsets],['Upper',stair.secondQuarterAngles,stair.secondQuarterOffsets]].flatMap(([quarterName,angles,offsets]) => [
          [quarterName+'QuarterWinders', IFC.IFCINTEGER, angles.length],
          ...angles.map((degrees, i) => [quarterName+'QuarterAngle'+String(i+1).padStart(2,'0'),
            IFC.IFCPLANEANGLEMEASURE, degrees*Math.PI/180]),
          ...(offsets ?? []).map((shift,i) => [quarterName+'QuarterBoundaryOffset'+String(i+1).padStart(2,'0')+'_mm',
            IFC.IFCLENGTHMEASURE,shift])
        ])
      ] : [['WindersPerQuarter', IFC.IFCINTEGER, d.perQuarter]]),
      ['EntryTreads', IFC.IFCINTEGER, d.entrySteps],
      ['ExitTreads', IFC.IFCINTEGER, d.exitSteps]
    ] : [])
  ].map(singleProperty);
  const stairPset = e(IFC.IFCPROPERTYSET, guid('pset', 'design'), null, label('Pset_OpenStairStudio_Design'), text('Open Stair Studio design parameters; dimensions are nominal millimetres'), stairProperties);
  const relationship = (type, from, to, key) => e(type,
    guid('relation', type, key ?? (Array.isArray(from) ? to.GlobalId.value : from.GlobalId.value)), null, null, null, from, to);
  const stairPsetRelation = relationship(IFC.IFCRELDEFINESBYPROPERTIES, [stairElement], stairPset);
  const originPset = e(IFC.IFCPROPERTYSET, guid('pset', 'origin'), null,
    label('OSS_ProjectOrigin'), text('IFC Site plaatsing ten opzichte van het afgesproken projectnulpunt'), [
      ['OriginX_mm', IFC.IFCLENGTHMEASURE, bim.originX],
      ['OriginY_mm', IFC.IFCLENGTHMEASURE, bim.originY],
      ['OriginZ_mm', IFC.IFCLENGTHMEASURE, bim.originZ],
      ['RotationDegrees', IFC.IFCREAL, bim.originRotationDeg ?? 0],
      ['OriginAgreed', IFC.IFCBOOLEAN, bim.originAgreed]
    ].map(singleProperty));
  const originRelation = relationship(IFC.IFCRELDEFINESBYPROPERTIES, [site], originPset);
  const classificationRelations = [];
  if (naakt.some(Boolean)) {
    const pset = e(IFC.IFCPROPERTYSET, guid('pset', 'naakt'), null, label('OSS_NAAKT'),
      text('Projectopgave materiaalbenaming. Alle drie velden zijn nodig voor een volledige NAA.K.T.-naam.'),
      [['Naam', IFC.IFCLABEL, naakt[0]], ['Kenmerk', IFC.IFCLABEL, naakt[1]],
        ['Toepassing', IFC.IFCLABEL, naakt[2]], ['Volledig', IFC.IFCBOOLEAN, naakt.every(Boolean)]]
        .map(singleProperty));
    classificationRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES, [stairElement], pset));
  }

  const axis2 = e(IFC.IFCAXIS2PLACEMENT2D, e(IFC.IFCCARTESIANPOINT, [api.CreateIfcType(sid, IFC.IFCLENGTHMEASURE, 0), api.CreateIfcType(sid, IFC.IFCLENGTHMEASURE, 0)]), null);
  function boxSolid(center, xDirection, xLength, yWidth, zThickness, lowerZ) {
    const profile = e(IFC.IFCRECTANGLEPROFILEDEF, enumValue('AREA'), null, axis2, length(xLength), length(yWidth));
    const base = placementAlong([mm(center.x), mm(center.y), mm(lowerZ)], [0, 0, 1], [xDirection.x, xDirection.y, 0]);
    return e(IFC.IFCEXTRUDEDAREASOLID, profile, base, direction([0, 0, 1]), length(zThickness));
  }
  function treadSolid(tread) {
    const baseZ = tread.elevation - tread.thickness;
    if(profiledTimber) {
      // Joined stairs already carry the workshop contour, including the
      // full-height tongues alongside the profiled edge of each tapered tread.
      const body=tread.noseDetail ? tread : profileTimberTread(tread,stair);
      if(!body.noseDetail) throw new Error('Ongeldige profielmaat aan de voorrand van '+tread.id+'.');
      const vertices=new Map();
      const faces=body.meshFaces.map(polygon=>{
        const loop=polygon.map(v=>{
          if(!vertices.has(v)) vertices.set(v,e(IFC.IFCCARTESIANPOINT,[length(v.x),length(v.y),length(v.z)]));
          return vertices.get(v);
        });
        return e(IFC.IFCFACE,[e(IFC.IFCFACEOUTERBOUND,e(IFC.IFCPOLYLOOP,loop),enumValue('T'))]);
      });
      profiledTreadBrepCount++;
      return e(IFC.IFCFACETEDBREP,e(IFC.IFCCLOSEDSHELL,faces));
    }
    if (!windingFlight && !joined && !tread.fullContour) {
      return boxSolid(tread.center, tread.direction, tread.length, tread.width, tread.thickness, baseZ);
    }
    return polygonPrism(tread);
  }
  function polygonPrism(part) {
    const vertices = part.points.map(p => e(IFC.IFCCARTESIANPOINT, [length(p.x), length(p.y)]));
    const contour = e(IFC.IFCPOLYLINE, [...vertices, vertices[0]]);
    const profile = e(IFC.IFCARBITRARYCLOSEDPROFILEDEF, enumValue('AREA'), label(part.id), contour);
    return e(IFC.IFCEXTRUDEDAREASOLID, profile, axis3([0, 0, mm(part.elevation - part.thickness)]), direction([0, 0, 1]), length(part.thickness));
  }
  function slopedBeamSolid(beam) {
    const { origin, axis, sideAxis } = beam.frame;
    const profile = e(IFC.IFCRECTANGLEPROFILEDEF, enumValue('AREA'), null, axis2, length(beam.thickness), length(beam.width));
    const frame = placementAlong([mm(origin.x), mm(origin.y), mm(origin.z)], [axis.x, axis.y, axis.z], [sideAxis.x, sideAxis.y, sideAxis.z]);
    return e(IFC.IFCEXTRUDEDAREASOLID, profile, frame, direction([0, 0, 1]), length(beam.length));
  }
  function mitredBeamSolid(beam) {
    const vertices = beam.vertices.map(({ x, y, z }) => e(IFC.IFCCARTESIANPOINT, [length(x), length(y), length(z)]));
    const faces = beam.faces.map(indices => {
      const loop = e(IFC.IFCPOLYLOOP, indices.map(index => vertices[index]));
      const boundary = e(IFC.IFCFACEOUTERBOUND, loop, enumValue('T'));
      return e(IFC.IFCFACE, [boundary]);
    });
    return e(IFC.IFCFACETEDBREP, e(IFC.IFCCLOSEDSHELL, faces));
  }
  function representation(solids, explicitType) {
    if (!solids.length) return null;
    // SolidModel admits both swept solids and boundary representations in one Body.
    const type = explicitType ?? (solids.some(item => item.type === IFC.IFCFACETEDBREP) ? 'SolidModel' : 'SweptSolid');
    const shape = e(IFC.IFCSHAPEREPRESENTATION, context, label('Body'), label(type), solids);
    return e(IFC.IFCPRODUCTDEFINITIONSHAPE, null, null, [shape]);
  }
  // IFC uses metres and local 2D profile coordinates. Each cutter keeps the
  // workshop pocket ID, so the actual host and machining feature can be traced.
  const cutsByHost = new Map();
  function registerCut(hostId, pocket, inward) {
    if(geometry.finishedTimber?.has(hostId)) return;
    if (!cutsByHost.has(hostId)) cutsByHost.set(hostId, []);
    cutsByHost.get(hostId).push({pocket, inward});
  }
  if (joined) {
    for (const pocket of geometry.riserJoinery.pockets) registerCut(pocket.hostId, pocket, pocket.inward);
    const riserIds = new Set(geometry.riserJoinery.pockets.map(p => p.id));
    for (const job of geometry.housings?.beams ?? []) {
      for (const pocket of job.pockets) {
        if (riserIds.has(pocket.id)) continue;
        const n = job.frame.zAxis;
        registerCut(job.id, pocket, {x:-n.x, y:-n.y, z:-n.z});
      }
    }
  }
  const newels = engineeredTreads ? [] : geometry.newels ?? [];
  function finishedBody(hostId, blank) {
    const cuts = cutsByHost.get(hostId);
    if (!cuts?.length) return representation([blank]);
    let solid = blank;
    for (const {pocket, inward:n} of cuts) {
      const [o, b] = pocket.worldContour;
      const edgeLength = Math.hypot(b.x-o.x, b.y-o.y, b.z-o.z);
      const x = [(b.x-o.x)/edgeLength, (b.y-o.y)/edgeLength, (b.z-o.z)/edgeLength];
      const y = [n.y*x[2]-n.z*x[1], n.z*x[0]-n.x*x[2], n.x*x[1]-n.y*x[0]];
      const project = (p, axis) => length((p.x-o.x)*axis[0] + (p.y-o.y)*axis[1] + (p.z-o.z)*axis[2]);
      const points = pocket.worldContour.map(p => e(IFC.IFCCARTESIANPOINT, [project(p,x),project(p,y)]));
      const contour = e(IFC.IFCPOLYLINE, [...points,points[0]]);
      const profile = e(IFC.IFCARBITRARYCLOSEDPROFILEDEF, enumValue('AREA'), label(pocket.id), contour);
      const frame = axis3([mm(o.x),mm(o.y),mm(o.z)], [n.x,n.y,n.z], x);
      const cutter = e(IFC.IFCEXTRUDEDAREASOLID, profile, frame, direction([0,0,1]), length(pocket.depth));
      solid = e(IFC.IFCBOOLEANRESULT, enumValue('DIFFERENCE'), solid, cutter);
    }
    return representation([solid], 'CSG');
  }
  const stairChildren = [];
  const timberObjects = engineeredTreads ? [] : [stairElement];
  const flightObjects = [];
  const landingObjects = [];
  const frameObjects = [];
  const screwObjects = [];
  const reservedObjects = [];
  const railingObjects = [];
  const typedDetails = new Map();
  const treadObjects = [];
  const timberStringers = [];
  const laminatedStringers = new Set();
  const planStringers = [];
  const timberNewels = [];
  const timberTreads = [];
  const joineryHosts = new Map();
  const partRelations = [];
  const flightDetails = new Map();
  const flightGroups = [];
  const netByHost = new Map(joined || geometry.finishedTimber?.size ? geometry.parts.map(part => [part.id, part.volume]) : []);
  function addNetVolume(object, setName, volume) {
    if (!Number.isFinite(volume) || volume <= 0) throw new Error('Ongeldig nettovolume voor ' + object.Tag.value);
    const quantity = e(IFC.IFCQUANTITYVOLUME, label('NetVolume'), null, null,
      api.CreateIfcType(sid, IFC.IFCVOLUMEMEASURE, volume), null);
    const set = e(IFC.IFCELEMENTQUANTITY, guid('quantity', object.GlobalId.value), null, label(setName), null,
      label('BaseQuantities'), [quantity]);
    partRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES, [object], set));
  }
  function addOccurrenceProperties(object, name, fields, additional = []) {
    const pset = e(IFC.IFCPROPERTYSET, guid('pset', name, object.GlobalId.value), null, label(name), null, [...fields.map(singleProperty), ...additional]);
    partRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES, [object], pset));
  }
  function addLamination(object, beam) {
    const shape = beam.lamination;
    const layerList = (name, description, key) => e(IFC.IFCPROPERTYLISTVALUE, identifier(name), text(description),
      shape.layers.map(layer => api.CreateIfcType(sid, IFC.IFCLENGTHMEASURE, layer[key])), millimetre);
    addOccurrenceProperties(object, 'OSS_GelamineerdeTrapboom', [
      ['Buigvlak', IFC.IFCLABEL, 'Verticaal zijvlak van de ondervlucht'],
      ['ZijdeBijOplopen', IFC.IFCLABEL, beam.side > 0 ? 'Links' : 'Rechts'],
      ['Binnenstraal_mm', IFC.IFCLENGTHMEASURE, shape.innerRadiusMm],
      ['Buitenstraal_mm', IFC.IFCLENGTHMEASURE, shape.outerRadiusMm],
      ['Buighoek_rad', IFC.IFCPLANEANGLEMEASURE, shape.angleRad],
      ['HorizontaleKop_mm', IFC.IFCLENGTHMEASURE, shape.flatLengthMm],
      ['AantalLamellen', IFC.IFCINTEGER, shape.layerCount],
      ['NettoLameldikte_mm', IFC.IFCLENGTHMEASURE, shape.layerThicknessMm],
      ['Wangdikte_mm', IFC.IFCLENGTHMEASURE, shape.thicknessMm],
      ['Malribdikte_mm', IFC.IFCLENGTHMEASURE, stair.landingMouldPlate],
      ['Malrugbreedte_mm', IFC.IFCLENGTHMEASURE, stair.landingMouldBack],
      ['ZaagtoeslagPerKop_mm', IFC.IFCLENGTHMEASURE, stair.landingLamellaTrim]
    ], [
      layerList('OntwikkeldeHartlengten_mm', 'Van binnen naar buiten, langs de hartlijn vóór de voet- en kopbewerking, exclusief zaagtoeslag.', 'lengthMm'),
      layerList('ZaaglengtenLamellen_mm', 'Van binnen naar buiten, ruwe zaaglengte inclusief schuine voet en toeslag per kop.', 'stockLengthMm')
    ]);
    laminatedStringers.add(object);
  }
  function addPlanLamination(object, beam) {
    const plan=beam.planLamination;
    const pockets=geometry.housings?.planBeams?.find(job=>job.id===beam.id)?.pockets??[];
    const firstFinish=pockets[0]?.layerCuts[0].visibleFinish;
    const lengths=(name,key)=>e(IFC.IFCPROPERTYLISTVALUE,identifier(name),text('Volgorde vanaf de tredekant'),
      plan.layers.map(layer=>api.CreateIfcType(sid,IFC.IFCLENGTHMEASURE,layer[key])),millimetre);
    addOccurrenceProperties(object,'OSS_PlatgebogenTrapboom',[
      ['Buigvlak',IFC.IFCLABEL,'Plattegrond'],
      ['ZijdeInBocht',IFC.IFCLABEL,plan.sideRole==='inner'?'Binnenboom':'Buitenboom'],
      ['Draairichting',IFC.IFCLABEL,plan.hand>0?'Linksom':'Rechtsom'],
      ['Binnenstraal_mm',IFC.IFCLENGTHMEASURE,plan.innerRadiusMm],
      ['Buitenstraal_mm',IFC.IFCLENGTHMEASURE,plan.outerRadiusMm],
      ['StraalTredezijde_mm',IFC.IFCLENGTHMEASURE,plan.faceRadiusMm],
      ['Buighoek_rad',IFC.IFCPLANEANGLEMEASURE,plan.angleRad],
      ['RechteAanloop_mm',IFC.IFCLENGTHMEASURE,plan.entryLengthMm],
      ['RechteUitloop_mm',IFC.IFCLENGTHMEASURE,plan.exitLengthMm],
      ['AantalLamellen',IFC.IFCINTEGER,plan.layerCount],
      ...((Math.abs(plan.layers[0].thicknessMm-plan.layerThicknessMm)<1e-6)?[['NettoLameldikte_mm',IFC.IFCLENGTHMEASURE,plan.layerThicknessMm]]:[]),
      ['Wangdikte_mm',IFC.IFCLENGTHMEASURE,plan.thicknessMm],
      ['AantalTredehuizen',IFC.IFCINTEGER,pockets.filter(p=>!p.riserId).length],
      ['AantalStootbordgroeven',IFC.IFCINTEGER,pockets.filter(p=>p.riserId).length],
      ...(firstFinish?[
        ['TotalePasspeling_mm',IFC.IFCLENGTHMEASURE,model.joinery.clearance],
        ['ZichtspelingPerFlank_mm',IFC.IFCLENGTHMEASURE,pockets[0].visibleSideClearanceMm],
        ['MaatreferentieZichtspeling',IFC.IFCTEXT,'Haaks op de koprand in het ontwikkelde zichtvlak van de trapboom.'],
        ['MaxExtraRuimteZichtzijde_mm',IFC.IFCLENGTHMEASURE,Math.max(...pockets.map(p=>p.mouthAdditionalPlayMm))],
        ['DikteZichtlamel_mm',IFC.IFCLENGTHMEASURE,firstFinish.targetDepthMm],
        ['PunthoekZichtfrees_rad',IFC.IFCPLANEANGLEMEASURE,firstFinish.includedAngleDeg*Math.PI/180],
        ['PuntdiameterZichtfrees_mm',IFC.IFCLENGTHMEASURE,firstFinish.tipDiameterMm],
        ['VrijloopRugZichtlamel_mm',IFC.IFCLENGTHMEASURE,firstFinish.maxBackReliefMm],
        ['Bewerkingswijze',IFC.IFCTEXT,'Zichtlamel met rugzijde boven. Eerst de vensters met de punt-V-frees, daarna de buitencontour met de rechte frees. Volgende lamellen met de trapzijde boven.']
      ]:[]),
      ['Malribdikte_mm',IFC.IFCLENGTHMEASURE,stair.landingMouldPlate],
      ['Malrugbreedte_mm',IFC.IFCLENGTHMEASURE,stair.landingMouldBack],
      ['ZaagtoeslagPerKop_mm',IFC.IFCLENGTHMEASURE,stair.landingLamellaTrim]
    ],[lengths('OntwikkeldeHartlengten_mm','lengthMm'),lengths('ZaaglengtenLamellen_mm','stockLengthMm'),lengths('Lameldikten_mm','thicknessMm')]);
    laminatedStringers.add(object);
    planStringers.push(object);
  }
  function addStairMeasures(object, name, risers, treads, rise) {
    const fields = stairMeasureProperties({risers, treads, rise:rise === null ? null : mm(rise), going:windingFlight ? null : mm(stair.going)});
    if ((!engineeredTreads && stair.riserBoards === 'closed') || engineering.structureType === 'clt')
      fields.push(['NosingLength', IFC.IFCLENGTHMEASURE, mm(nosingProjection), null]);
    addOccurrenceProperties(object,name,fields);
  }
  function addWindingDistribution(object,tread) {
    const dist = tread.windingDistribution;
    if (dist) addOccurrenceProperties(object,'OSS_Tredeverdrijving',[
      ['Quarter',IFC.IFCLABEL,dist.quarter], ['IndexInQuarter',IFC.IFCINTEGER,dist.index],
      ['FrontBoundaryOffset_mm',IFC.IFCLENGTHMEASURE,dist.frontOffsetMm],
      ['BackBoundaryOffset_mm',IFC.IFCLENGTHMEASURE,dist.backOffsetMm]
    ]);
  }
  addStairMeasures(stairElement, 'Pset_StairCommon', d.risers, d.treadCount, commonRise);
  function reservation(id, role, solid, parentPlacement) {
    const object = e(IFC.IFCBUILDINGELEMENTPROXY, partGuid(id), null,
      label(id), text('Ruimtelijke reservering voor ' + role + '. Constructiedetail en materiaal volgen uit de projectuitwerking.'),
      label('Ruimtereservering ' + role), localPlacement(parentPlacement), representation([solid]),
      identifier(id), enumValue('PROVISIONFORSPACE'));
    reservedObjects.push(object);
    return object;
  }
  function engineeringTread(tread, flightPlacement) {
    let shape;
    if (surfaceTreads) {
      // An open walking surface preserves the full winder outline without creating
      // a fictitious steel volume or assuming a solid custom construction.
      const loop = e(IFC.IFCPOLYLOOP, tread.points.map(p => point([mm(p.x), mm(p.y), mm(tread.elevation)])));
      const face = e(IFC.IFCFACE, [e(IFC.IFCFACEOUTERBOUND, loop, enumValue('T'))]);
      shape = representation([e(IFC.IFCFACEBASEDSURFACEMODEL, [e(IFC.IFCCONNECTEDFACESET, [face])])], 'SurfaceModel');
    } else {
      shape = representation([treadSolid(tread)]);
    }
    const plate = e(IFC.IFCPLATE, partGuid(tread.id), null, label(tread.id),
      text(surfaceTreads ? 'Nominaal bovenvlak van de trede.' : 'Nominale buitencontour en inbouwdikte van de trede.'),
      label(dossier.structureLabel), localPlacement(flightPlacement), shape, identifier(tread.id), enumValue('USERDEFINED'));
    addWindingDistribution(plate,tread);
    return plate;
  }
  for (const flight of geometry.flights) {
    const treads = geometry.treads.filter(tread => tread.flightIndex === flight.index);
    const flightPlacement = localPlacement(stairPlacement);
    const plates = engineeredTreads ? treads.map(tread => engineeringTread(tread, flightPlacement)) : [];
    const parts = [...plates];
    if (!engineeredTreads) {
      for (const tread of treads) {
        const body = profiledTimber && !tread.noseDetail ? profileTimberTread(tread,stair) : tread;
        const object = e(IFC.IFCPLATE, partGuid(tread.id), null, label(tread.id), null,
          label('Houten trede'), localPlacement(flightPlacement), geometry.finishedTimber?.has(tread.id)
            ? meshRepresentation(geometry.finishedTimber.get(tread.id)) : finishedBody(tread.id, treadSolid(body)),
          identifier(tread.id), enumValue('USERDEFINED'));
        addNetVolume(object,'Qto_PlateBaseQuantities',netByHost.get(tread.id) ?? body.volume);
        addWindingDistribution(object,tread);
        parts.push(object);
        timberTreads.push(object);
        joineryHosts.set(tread.id, object);
      }
    }
    const sawnByRole=new Map();
    for (const beam of geometry.stringers.filter(item => item.flightIndex === flight.index)) {
      const finished=beam.aaFinished??geometry.finishedTimber?.get(beam.id);
      const solid = !engineeredTreads && finished ? null : beam.faces ? mitredBeamSolid(beam) : slopedBeamSolid(beam);
      if (engineeredTreads) parts.push(reservation(beam.id, 'wang', solid, flightPlacement));
      else {
        const object = e(IFC.IFCMEMBER, partGuid(beam.id), null, label(beam.id), null,
          label(beam.planLamination ? 'In plattegrond gelamineerde trapboom' : beam.lamination ? 'Gelamineerde bordesboom' : 'Houten trapboom'), localPlacement(flightPlacement), finished
            ? meshRepresentation(finished) : finishedBody(beam.id, solid),
          identifier(beam.id), enumValue('STRINGER'));
        timberStringers.push(object);
        if(beam.sawnProfile){
          sawnByRole.set(beam.sawnProfile.role,beam);
          const rebate=beam.sawnProfile.rebates[0];
          addOccurrenceProperties(object,'OSS_GezaagdeWang',[
            ['Onderdeel',IFC.IFCLABEL,beam.name],['Wangdikte_mm',IFC.IFCLENGTHMEASURE,beam.thickness],
            ['Ruwlengte_mm',IFC.IFCLENGTHMEASURE,beam.stockLength],['Ruwbreedte_mm',IFC.IFCLENGTHMEASURE,beam.stockWidth],
            ...(beam.sawnProfile.aaHousings?[
              ['Rol',IFC.IFCLABEL,beam.sawnProfile.role],
              ['AantalHuizen',IFC.IFCINTEGER,beam.sawnProfile.aaHousings.length],
              ...beam.sawnProfile.aaHousings.map((h,i)=>['Huis'+(i+1)+'Diepte_mm',IFC.IFCLENGTHMEASURE,h.depth])
            ]:[]),
            ...(rebate?[['Sponningdiepte_mm',IFC.IFCLENGTHMEASURE,rebate.depthMm]]:[])
          ]);
        }
        if (beam.lamination) addLamination(object, beam);
        if (beam.planLamination) addPlanLamination(object, beam);
        addNetVolume(object,'Qto_MemberBaseQuantities',netByHost.get(beam.id) ?? beam.volume);
        const {foot,head} = beam.endTreatment ?? {};
        if (foot || head) addOccurrenceProperties(object, 'OSS_Boombeeindiging', [
          ...(foot ? [
            ['Voetuitloop_mm', IFC.IFCLENGTHMEASURE, foot.extensionMm],
            ['Vloeropleglengte_mm', IFC.IFCLENGTHMEASURE, foot.bearingLengthMm],
            ['HoogteVoorkant_mm', IFC.IFCLENGTHMEASURE, foot.frontHeightMm],
            ['VasteBuitenmaat', IFC.IFCBOOLEAN, Boolean(foot.fixedEnvelope)]
          ] : []),
          ...(head ? [
            ['Kopafwerking', IFC.IFCLABEL, head.finish],
            ['Koppeil_mm', IFC.IFCLENGTHMEASURE, head.levelMm],
            ['VlakkeKoplengte_mm', IFC.IFCLENGTHMEASURE, head.flatLengthMm]
          ] : [])
        ]);
        parts.push(object);
        joineryHosts.set(beam.id, object);
      }
    }
    if (flight.index === 0) for (const post of newels) {
      const prefix = post.corner+'Newel';
      const name = post.name ?? (post.corner === 'lower' ? 'Onderspil' : 'Bovenspil');
      // Export the finished pocket walls once. Re-evaluating nearly coplanar
      // cuts in downstream mesh readers moved the back of the pocket on TD15.
      const body = post.aaFinished ? meshRepresentation(post.aaFinished) : post.pockets.length ? meshRepresentation(newelShell(post)) :
        representation([polygonPrism({...post,elevation:post.upperZ,thickness:post.upperZ-post.lowerZ})]);
      const obj = e(IFC.IFCMEMBER, partGuid(post.id), null, label(name), null, label('Houten trapspil'),
        localPlacement(flightPlacement), body, identifier(post.id), enumValue('POST'));
      parts.push(obj);
      joineryHosts.set(post.id,obj);
      timberNewels.push(obj);
      timberObjects.push(obj);
      addNetVolume(obj,'Qto_MemberBaseQuantities',post.volume);
      const fields = aaQuarter ? [
        ['Stijl',IFC.IFCLABEL,name],['Width_mm',IFC.IFCLENGTHMEASURE,post.width],
        ['Depth_mm',IFC.IFCLENGTHMEASURE,post.length],['Base_mm',IFC.IFCLENGTHMEASURE,post.lowerZ],
        ['Top_mm',IFC.IFCLENGTHMEASURE,post.upperZ],['ConnectedTreads',IFC.IFCINTEGER,post.connectedTreadIds.length],
        ['ReferentieHuishoogten',IFC.IFCLABEL,'Vanaf de voet van de spil'],
        ['Huisgeometrie',IFC.IFCLABEL,'Nominale aansluiting. Gereedschapsgebonden hoekontlasting op het CNC-opstelblad.'],
        ['AantalTredehuizen',IFC.IFCINTEGER,post.aaMortises.filter(h=>h.kind==='tread').length],
        ['AantalBoomhuizen',IFC.IFCINTEGER,post.aaMortises.filter(h=>h.kind==='stringer').length],
        ...post.aaMortises.flatMap((house,i)=>{
          const key='Huis'+String(i+1).padStart(2,'0');
          return [
            [key+'Onderdeel',IFC.IFCIDENTIFIER,house.partId],
            [key+'Soort',IFC.IFCLABEL,{tread:'Trede',stringer:'Boom',floorNosing:'Welstuk',riser:'Sluitbord'}[house.kind]],
            [key+'Onderkant_mm',IFC.IFCLENGTHMEASURE,house.lowerZ-post.lowerZ],
            [key+'Bovenkant_mm',IFC.IFCLENGTHMEASURE,house.upperZ-post.lowerZ]
          ];
        })
      ] : [
        ['Corner',IFC.IFCLABEL,post.corner],
        ['Connection',IFC.IFCLABEL,stair[prefix+'Housing'] > 0 ? 'Housed' : 'Butt'],
        ...['Width','Depth','OffsetAlong','OffsetAcross','Base','Top',...(stair.type==='two_quarter_winder'?['EndGoing']:[]),'Housing','Clearance'].map(key =>
          [key+'_mm',IFC.IFCLENGTHMEASURE,stair[prefix+key]]),
        ['ConnectedTreads',IFC.IFCINTEGER,post.connectedTreadIds.length],
        ['Pockets',IFC.IFCINTEGER,post.pockets.length]
      ];
      const properties = e(IFC.IFCPROPERTYSET,guid('pset','newel',partKey(post.id)),null,label('OSS_Spil'),null,fields.map(singleProperty));
      partRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES,[obj],properties));
      for (const id of post.connectedTreadIds) {
        const treadObject = joineryHosts.get(id);
        if (!treadObject) throw new Error('Ontbrekende trede bij spilaansluiting '+id);
        const pocket = post.pockets.find(p => p.treadId === id);
        partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS,guid('newel-joint',partKey(post.id),partKey(id)),
          null,label(pocket?.id ?? post.id+' / '+id),null,null,obj,treadObject));
      }
    }
    if(sawnByRole.size){
      const connect=(a,b,name)=>partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS,guid('sawn-stringer-joint',partKey(a.id),partKey(b.id)),
        null,label(name),null,null,joineryHosts.get(a.id),joineryHosts.get(b.id)));
      const single=sawnByRole.has('outer-entry');
      const longOuter=sawnByRole.get(single?'outer-exit':'outer');
      for(const beam of sawnByRole.values()){
        if(beam.sawnProfile.rebates.length)connect(beam,longOuter,'Sponning buitenhoek');
        if(beam.sawnProfile.aaPostIds)
          for(const post of newels.filter(p=>beam.sawnProfile.aaPostIds.includes(p.id)))connect(beam,post,'Binnenwang ingelaten in stijl');
        else if(beam.sawnProfile.role.startsWith('inner'))
          for(const post of newels) connect(beam,post,'Binnenwang tegen spilvlak');
      }
    }
    const flightObject = e(IFC.IFCSTAIRFLIGHT, guid('flight', flight.index), null,
      label(flight.label), text(`Trapvlucht ${flight.index + 1} · ${engineeredTreads ? dossier.structureLabel : stair.material}`),
      label(engineeredTreads ? 'Trapvlucht met afzonderlijke treden' : 'Timber stair flight'),
      flightPlacement, null, identifier(`${stair.mark}-V${flight.index + 1}`),
      api.CreateIfcType(sid, IFC.IFCINTEGER, flight.risers), api.CreateIfcType(sid, IFC.IFCINTEGER, flight.treadCount),
      api.CreateIfcType(sid, IFC.IFCPOSITIVELENGTHMEASURE, mm(flight.rise)),
      windingFlight ? null : api.CreateIfcType(sid, IFC.IFCPOSITIVELENGTHMEASURE, mm(stair.going)),
      enumValue(windingFlight ? 'WINDER' : 'STRAIGHT'));
    stairChildren.push(flightObject);
    flightObjects.push(flightObject);
    addStairMeasures(flightObject, 'Pset_StairFlightCommon', flight.risers, treads.length, flight.rise);
    if (geometry.landings.length) addOccurrenceProperties(flightObject, 'OSS_Vluchtpeilen', [
      ['BaseElevation_mm', IFC.IFCLENGTHMEASURE, flight.baseElevation],
      ['TopElevation_mm', IFC.IFCLENGTHMEASURE, flight.topElevation]
    ]);
    if (!engineeredTreads) timberObjects.push(flightObject);
    const group = { flightObject, flightPlacement, parts };
    flightGroups.push(group);
    for (const tread of treads) {
      flightDetails.set(tread.id + '-SB', group);
      flightDetails.set(tread.id + '-WL', group);
    }
    flightDetails.set(`${stair.mark}-V${flight.index + 1}-UIT-SB`, group);
    if (flight.index === geometry.flights.at(-1).index) flightDetails.set(stair.mark+'-UIT-WS',group);
    treadObjects.push(...plates);
  }
  if (treadObjects.length) {
    const scope = surfaceTreads ? 'Loopvlak met nominale inbouwdikte als eigenschap.' : 'Nominale uitwendige plaatafmetingen.';
    const pset = e(IFC.IFCPROPERTYSET, guid('pset', 'tread-system'), null, label('OSS_TreadSystem'),
      text('Opgegeven projectgegevens van de treden voor ontwerpcoördinatie.'), [
        ...technicalProperties, ['GeometryScope', IFC.IFCTEXT, scope],
        ['NominalTreadThickness_mm', IFC.IFCLENGTHMEASURE, geometry.treads[0].thickness]
      ].map(singleProperty));
    partRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES, treadObjects, pset));
    const materialSpec = { glass: ['Glas', 'glass'], grating: ['Staal', 'steel'], clt: ['Kruislaaghout (CLT)', 'wood'] }[engineering.structureType];
    if (materialSpec) {
      const [name, category] = materialSpec;
      const material = e(IFC.IFCMATERIAL, label(name), null, label(category));
      partRelations.push(relationship(IFC.IFCRELASSOCIATESMATERIAL, treadObjects, material, 'tread-system'));
    }
  }
  for (const landing of geometry.landings) {
    const xs=[...new Set(landing.points.map(p=>p.x))].sort((a,b)=>a-b);
    const ys=[...new Set(landing.points.map(p=>p.y))].sort((a,b)=>a-b);
    const rectangular=landing.points.length===4 && xs.length===2 && ys.length===2;
    const solid=rectangular
      ? boxSolid({x:(xs[0]+xs[1])/2,y:(ys[0]+ys[1])/2},{x:1,y:0},xs[1]-xs[0],ys[1]-ys[0],
        landing.thickness,landing.elevation-landing.thickness)
      : polygonPrism(landing);
    const slab = engineeredTreads ? reservation(landing.id, 'bordes', solid, stairPlacement) :
      e(IFC.IFCSLAB, partGuid(landing.id), null, label(landing.id), text('Trapbordes · conceptplaat'), label('Landing'),
      localPlacement(stairPlacement), geometry.finishedTimber?.has(landing.id)
        ? meshRepresentation(geometry.finishedTimber.get(landing.id)) : finishedBody(landing.id, solid), identifier(landing.id), enumValue('LANDING'));
    stairChildren.push(slab);
    landingObjects.push(slab);
    joineryHosts.set(landing.id, slab);
    if (!engineeredTreads) {
      addOccurrenceProperties(slab, 'OSS_Bordespeil', [['TopElevation_mm', IFC.IFCLENGTHMEASURE, landing.elevation]]);
      timberObjects.push(slab);
      addNetVolume(slab,'Qto_SlabBaseQuantities',netByHost.get(landing.id) ?? landing.volume);
    }
  }
  if (!engineeredTreads) {
    const frameById = new Map();
    for (const member of geometry.landingFrame ?? []) {
      const solid = boxSolid(member.center, member.direction, member.length, member.width,
        member.thickness, member.elevation-member.thickness);
      const object = e(IFC.IFCBEAM, partGuid(member.id), null,
        label(member.id), text('Houten bordesrandligger; gebouwankers projectmatig uit te werken'),
        label('Bordesrandligger'), localPlacement(stairPlacement), representation([solid]),
        identifier(member.id), enumValue('BEAM'));
      stairChildren.push(object);
      frameObjects.push(object);
      frameById.set(member.id, object);
      addNetVolume(object,'Qto_BeamBaseQuantities',member.volume);
      timberObjects.push(object);
    }
    for (const connection of geometry.landingConnections ?? []) {
      const stringer = joineryHosts.get(connection.beamId);
      if (!stringer) throw new Error('Ontbrekende wang bij bordesaansluiting ' + connection.beamId);
      const fields = [
        ['Bordesmerk', IFC.IFCIDENTIFIER, connection.landingId],
        ['Aansluiting', IFC.IFCLABEL, connection.kind],
        ['PeilBovenkantRaam_mm', IFC.IFCLENGTHMEASURE, connection.elevationMm],
        ['AantalRaakvlakken', IFC.IFCINTEGER, connection.contacts.length],
        ['TotaalContactvlak_m2', IFC.IFCAREAMEASURE, connection.contactAreaMm2 / 1e6, squareMetre],
        ['BrutoContactvlak_m2', IFC.IFCAREAMEASURE, connection.grossContactAreaMm2 / 1e6, squareMetre]
      ];
      for (const [index,contact] of connection.contacts.entries()) {
        const member = frameById.get(contact.memberId);
        if (!member || !(contact.areaMm2 > 0)) throw new Error('Ongeldig raamcontact voor wang ' + connection.beamId);
        fields.push(
          ['Randligger' + (index + 1), IFC.IFCIDENTIFIER, contact.memberId],
          ['Contactvlak' + (index + 1) + '_m2', IFC.IFCAREAMEASURE, contact.areaMm2 / 1e6, squareMetre],
          ['BrutoContactvlak' + (index + 1) + '_m2', IFC.IFCAREAMEASURE, contact.grossAreaMm2 / 1e6, squareMetre]
        );
        partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS, guid('landing-contact', partKey(contact.memberId), partKey(connection.beamId)),
          null, label('Bordesraam ' + connection.kind), null, null, member, stringer));
      }
      addOccurrenceProperties(stringer, 'OSS_Bordesaansluiting', fields);
    }
    if (frameObjects.length) {
      const pset = e(IFC.IFCPROPERTYSET, guid('pset', 'landing-frame'), null,
        label('OSS_Bordesraam'), text('Randliggers en stuiknaden; bevestiging constructief uit te werken'), [
          ['Randliggerbreedte_mm', IFC.IFCLENGTHMEASURE, stair.landingFrameWidth],
          ['Randliggerhoogte_mm', IFC.IFCLENGTHMEASURE, stair.landingFrameDepth],
          ['Stuiknaden', IFC.IFCINTEGER, geometry.landingJoints?.length ?? 0],
          ['Schroeven', IFC.IFCINTEGER, geometry.landingFasteners?.length ?? 0],
          ['SchroeftoetsStatus', IFC.IFCLABEL, landingJointCheck.status],
          ['SchroeftoetsScope', IFC.IFCTEXT, landingJointCheck.scope],
          ...(landingJointCheck.governingCase==null?[]:[['MaatgevendBelastinggeval',IFC.IFCLABEL,landingJointCheck.governingCase]]),
          ...(landingJointCheck.designLoad==null?[]:[['Ontwerpbelasting_kN',IFC.IFCREAL,landingJointCheck.designLoad]]),
          ...(landingJointCheck.screwDemand==null?[]:[['Schroefbelasting_kN',IFC.IFCREAL,landingJointCheck.screwDemand]]),
          ...(landingJointCheck.utilization==null?[]:[['Benutting',IFC.IFCREAL,landingJointCheck.utilization]]),
          ...(landingJointCheck.memberChecks?.some(item=>item.bendingUtilization!=null)?[
            ['MaxBuigbenutting',IFC.IFCREAL,Math.max(...landingJointCheck.memberChecks.map(item=>item.bendingUtilization??0))],
            ['MaxDoorbuigingsbenutting',IFC.IFCREAL,Math.max(...landingJointCheck.memberChecks.map(item=>item.deflectionUtilization??0))]
          ]:[]),
          ['Gebouwankers', IFC.IFCLABEL, 'Projectdetail ontbreekt']
        ].map(singleProperty));
      partRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES, frameObjects, pset));
    }
  }

  for(const job of [...(geometry.housings?.beams??[]),...(geometry.housings?.planBeams??[])]) {
    for(const pocket of job.pockets.filter(p=>(p.fullContour || job.planCurved) && !p.riserId)){
      const host=joineryHosts.get(job.id),tread=joineryHosts.get(pocket.treadId);
      if(host && tread) partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS,guid('full-head',partKey(job.id),partKey(pocket.treadId),pocket.id.split('__').slice(2)),null,
        label(pocket.id),null,null,host,tread));
    }
  }
  const detailMaterials = new Map();
  const indexedDetail=p=>p.stockVolumeM3>0 && (p.role==='floorNosing' || p.riserCornerCut || p.fullContour || stair.timberDetail && stair.timberDetail!=='basic' || stair.wellatType==='chamfered');
  const indexedDetailCount=detailParts.filter(indexedDetail).length;
  function meshRepresentation({coordinates,triangles}){
    const coords=e(IFC.IFCCARTESIANPOINTLIST3D,coordinates.map(v=>v.map(length)));
    const indices=triangles.map(t=>t.map(n=>api.CreateIfcType(sid,IFC.IFCPOSITIVEINTEGER,n)));
    return representation([e(IFC.IFCTRIANGULATEDFACESET,coords,null,enumValue('T'),indices,null)],'Tessellation');
  }
  function detailSolid(part){
    if(indexedDetail(part)){
      return meshRepresentation(tessellate(part,p=>[p.x,p.y,p.z]));
    }
    if (facetedShell) {
      const {coordinates,loops}=facetedShell(part.faces);
      const vertices=coordinates.map(coord=>e(IFC.IFCCARTESIANPOINT,
        coord.map(value=>api.CreateIfcType(sid,IFC.IFCLENGTHMEASURE,value))));
      const faces=loops.map(indices=>e(IFC.IFCFACE,[e(IFC.IFCFACEOUTERBOUND,
        e(IFC.IFCPOLYLOOP,indices.map(index=>vertices[index])),enumValue('T'))]));
      return representation([e(IFC.IFCFACETEDBREP,e(IFC.IFCCLOSEDSHELL,faces))],'Brep');
    }
    const vertices=new Map();
    const faces=part.faces.map(polygon=>{
      const loop=polygon.map(v=>{
        const key=[v.x,v.y,v.z].join(',');
        if(!vertices.has(key)) vertices.set(key,e(IFC.IFCCARTESIANPOINT,[length(v.x),length(v.y),length(v.z)]));
        return vertices.get(key);
      });
      return e(IFC.IFCFACE,[e(IFC.IFCFACEOUTERBOUND,e(IFC.IFCPOLYLOOP,loop),enumValue('T'))]);
    });
    return representation([e(IFC.IFCFACETEDBREP,e(IFC.IFCCLOSEDSHELL,faces))],'Brep');
  }
  for (const detail of detailParts) {
    const [entityType, predefined] = {railing:[IFC.IFCRAILING,'HANDRAIL'], member:[IFC.IFCMEMBER,'POST'], plate:[IFC.IFCPLATE,'USERDEFINED']}[detail.kind];
    const flight = flightDetails.get(detail.id);
    const obj = e(entityType, partGuid(detail.id), null, label(detail.label),
      text(detail.role==='floorNosing'?'Welstuk op peil van de afgewerkte vloer.':'Ontwerpcoördinatie van leuning of stootbord.'), label(detail.label),
      localPlacement(flight?.flightPlacement ?? stairPlacement), detailSolid(detail), identifier(detail.id), enumValue(detail.role==='nosingStrip'?'MEMBER':predefined));
    (flight?.parts ?? stairChildren).push(obj);
    if(detail.role==='floorNosing'||(aaQuarter && detail.role==='riser')) joineryHosts.set(detail.id,obj);
    if(detail.floorNosingId) {
      partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS,guid('floor-nosing',partKey(detail.id)),null,
        label('Sluitbord tegen onderzijde welstuk'),null,null,obj,joineryHosts.get(detail.floorNosingId)));
    }
    if (detail.role === 'riser' || detail.role==='floorNosing') addNetVolume(obj,'Qto_PlateBaseQuantities',detail.volumeM3);
    if (detail.riserCornerCut) {
      const {edge:[a,b], areaMm2, hostId} = detail.riserCornerCut;
      addOccurrenceProperties(obj,'OSS_Stootbordkop',[
        ['Boventrede',IFC.IFCIDENTIFIER,hostId],
        ['Bewerking',IFC.IFCLABEL,'Schuine zaagkant aan de spilzijde'],
        ['Zaagkantlengte_mm',IFC.IFCLENGTHMEASURE,Math.hypot(b.x-a.x,b.y-a.y)],
        ['AfgenomenDoorsnede_m2',IFC.IFCAREAMEASURE,areaMm2/1e6,squareMetre]
      ]);
    }
    if(detail.fullContour) addOccurrenceProperties(obj,'OSS_Stootbordcontour',[
      ['Verbinding',IFC.IFCLABEL,housedButtEnds
        ? (detail.riserPockets?.length ? 'Volle stootbordkop in de wang, boven stuikend' : 'Boven stuikend, vrije stootbordkoppen')
        : 'Volledige contour'],
      ['Plaatdikte_mm',IFC.IFCLENGTHMEASURE,detail.thicknessMm],
      ['Zaaghoogte_mm',IFC.IFCLENGTHMEASURE,detail.finishedHeightMm],
      ...(housedButtEnds ? (detail.riserPockets ?? []).filter(p=>p.hostKind==='stringer').flatMap((p,i)=>[
        ['Wanghuis'+(i+1),IFC.IFCIDENTIFIER,p.id],
        ['Wang'+(i+1),IFC.IFCIDENTIFIER,p.hostId],
        ['Wanghuis'+(i+1)+'Diepte_mm',IFC.IFCLENGTHMEASURE,p.depth],
        ['Kop'+(i+1)+'Insteek_mm',IFC.IFCLENGTHMEASURE,p.tongueDepth]
      ]) : []),
      ...detail.joineryFeatures.filter(f=>f.face==='underside').flatMap(f=>[
        ['Groefdrager',IFC.IFCIDENTIFIER,f.hostId],['Groefdiepte_mm',IFC.IFCLENGTHMEASURE,f.depth],
        ['Insteek_mm',IFC.IFCLENGTHMEASURE,f.tongueDepth]])
    ]);
    if (detail.role === 'nosingStrip') addNetVolume(obj,'Qto_MemberBaseQuantities',detail.volumeM3);
    const upperButtHostId = housedButtEnds ? detail.upperButtHostId :
      (stair.riserJoint==='rear-butt' && rearFixedRisers(stair) ? detail.riserCornerCut?.hostId : undefined);
    if (upperButtHostId && !detail.floorNosingId) {
      const upper = joineryHosts.get(upperButtHostId);
      if (!upper) throw new Error('Ontbrekend IFC-onderdeel voor de stuikende bovenrand van '+detail.id+'.');
      partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS, guid('butt-contact',partKey(upperButtHostId),partKey(detail.id)),null,
        label(upperButtHostId+'__'+detail.id+'__butt-contact'),null,null,upper,obj));
    }
    if (detail.rearContact) {
      const {hostId, overlapMm} = detail.rearContact;
      const host = joineryHosts.get(hostId);
      if (!host) throw new Error('Ontbrekend IFC-onderdeel voor de achteraansluiting van '+detail.id+'.');
      partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS, guid('rear-contact', partKey(hostId), partKey(detail.id)), null,
        label(hostId+'__'+detail.id+'__rear-contact'), null, null, host, obj));
      addOccurrenceProperties(obj,'OSS_Stootbordaansluiting',[
        ['OnderdeelAchterrand', IFC.IFCIDENTIFIER, hostId],
        ['Contacthoogte_mm', IFC.IFCLENGTHMEASURE, overlapMm]
      ]);
    }
    // Keep the receiving part and the mating riser selectable in BIM even
    // when an oblique end lands on a different stringer facet at a new nose position.
    for (const pocket of detail.riserPockets ?? []) {
      const host = joineryHosts.get(pocket.hostId);
      if (!host) throw new Error('Ontbrekend IFC-onderdeel voor stootbordgroef '+pocket.id+'.');
      partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS, guid('pocket', partKey(pocket.hostId), partKey(detail.id), pocket.face), null,
        label(pocket.id), null, null, host, obj));
    }
    const typeKey = `${detail.kind}:${detail.role}`;
    if (!typedDetails.has(typeKey)) typedDetails.set(typeKey, []);
    typedDetails.get(typeKey).push(obj);
    if (detail.kind === 'railing' || (detail.kind === 'member' && detail.role !== 'nosingStrip')) railingObjects.push(obj);
    if(indexedDetail(detail)){
      const properties=[
        ['Profiel',IFC.IFCLABEL,detail.profileName],['Merk',IFC.IFCIDENTIFIER,detail.id],
        ['Aslengte',IFC.IFCLENGTHMEASURE,detail.lengthMm],['Ruwlengte',IFC.IFCLENGTHMEASURE,detail.stockLengthMm],
        ['Ruwbreedte',IFC.IFCLENGTHMEASURE,detail.stockWidthMm],['Ruwdikte',IFC.IFCLENGTHMEASURE,detail.stockThicknessMm],
        ['Netto hout',IFC.IFCVOLUMEMEASURE,detail.volumeM3],['Bruto hout',IFC.IFCVOLUMEMEASURE,detail.stockVolumeM3],
        ['Traponderdeel',IFC.IFCLABEL,detail.partOf],['Fabricagebevinding',IFC.IFCTEXT,detail.fabricationIssue]
      ].filter(([, ,value])=>value!=null).map(singleProperty);
      const pset=e(IFC.IFCPROPERTYSET,guid('pset', 'timber-detail', partKey(detail.id)),null,label('OSS_Houtdetail'),null,properties);
      partRelations.push(relationship(IFC.IFCRELDEFINESBYPROPERTIES,[obj],pset));
    }
    if (!detailMaterials.has(detail.material)) detailMaterials.set(detail.material, []);
    detailMaterials.get(detail.material).push(obj);
  }
  if(aaQuarter)for(const b of geometry.stringers)for(const pocket of b.sawnProfile.aaHousings){
    const insert=joineryHosts.get(pocket.partId);
    if(!insert)throw new Error('Ontbrekend IFC-onderdeel bij wanghuis '+pocket.id+'.');
    partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS,guid('aa-housing',partKey(b.id),partKey(pocket.partId)),null,
      label(pocket.id),null,null,joineryHosts.get(b.id),insert));
  }
  if(aaQuarter)for(const p of newels)for(const memberId of p.aaDetailConnections??[]){
    const insert=joineryHosts.get(memberId);
    if(!insert)throw new Error('Ontbrekend onderdeel bij stijlaansluiting '+memberId+'.');
    partRelations.push(e(IFC.IFCRELCONNECTSELEMENTS,guid('aa-arrival-joint',partKey(p.id),partKey(memberId)),null,
      label(p.id+'__'+memberId),null,null,joineryHosts.get(p.id),insert));
  }
  for (const [id,objects] of detailMaterials) {
    const wood = id === 'timber';
    if (wood) timberObjects.push(...objects);
    else {
      const material = e(IFC.IFCMATERIAL, label('Verzinkt staal'), null, label('steel'));
      partRelations.push(relationship(IFC.IFCRELASSOCIATESMATERIAL, objects, material, 'detail-' + id));
    }
  }
  for (const {flightObject, parts} of flightGroups) {
    partRelations.push(relationship(IFC.IFCRELAGGREGATES, flightObject, parts));
  }
  if(!engineeredTreads)for(const screw of geometry.landingFasteners??[]) {
    const object=e(IFC.IFCMECHANICALFASTENER,partGuid(screw.id),null,
      label(screw.id),text(`Bordesraamschroef bij ${screw.jointId}; constructieve weerstand te toetsen`),
      label('Schroef'),localPlacement(stairPlacement),detailSolid(screw),identifier(screw.id),
      api.CreateIfcType(sid,IFC.IFCPOSITIVELENGTHMEASURE,mm(screw.diameter)),
      api.CreateIfcType(sid,IFC.IFCPOSITIVELENGTHMEASURE,mm(screw.length)),enumValue('SCREW'));
    stairChildren.push(object);
    screwObjects.push(object);
  }
  if(screwObjects.length){
    const material=e(IFC.IFCMATERIAL,label('Verzinkt staal'),null,label('steel'));
    partRelations.push(relationship(IFC.IFCRELASSOCIATESMATERIAL,screwObjects,material,'landing-screws'));
  }
  if (timberObjects.length) {
    timberObjects.push(...timberStringers.filter(wang => !laminatedStringers.has(wang)), ...timberTreads);
    const material = e(IFC.IFCMATERIAL, label(specifiedTimber), null, label('wood'));
    partRelations.push(relationship(IFC.IFCRELASSOCIATESMATERIAL, timberObjects, material, 'timber'));
  }
  if (laminatedStringers.size) {
    const materialName = naakt.every(Boolean)
      ? `${naakt[0]} - gebogen gelamineerd - trapboom`
      : laminatedTimberName(stair.material);
    const material = e(IFC.IFCMATERIAL, label(materialName), text('Lamellen gebogen in het vlak van de wang'), label('wood'));
    partRelations.push(relationship(IFC.IFCRELASSOCIATESMATERIAL, [...laminatedStringers], material, 'gelamineerde-bordesbomen'));
  }

  const typeRelations = [];
  function assignType(objects, entity, name, predefined) {
    if (!objects.length) return;
    const type = e(entity, guid('type', entity, name), null, label(name),
      text('Open Stair Studio producttype voor ontwerpcoordinatie'), null, null, null, null,
      label(name), enumValue(predefined));
    typeRelations.push(relationship(IFC.IFCRELDEFINESBYTYPE, objects, type));
  }
  assignType([stairElement], IFC.IFCSTAIRTYPE, `${d.family.label} · ${dossier.structureLabel}`, stairType);
  assignType(flightObjects, IFC.IFCSTAIRFLIGHTTYPE, `${d.family.label} · vlucht`, windingFlight ? 'WINDER' : 'STRAIGHT');
  assignType(landingObjects.filter(o => o.type === IFC.IFCSLAB), IFC.IFCSLABTYPE, 'Trapbordes', 'LANDING');
  assignType(frameObjects, IFC.IFCBEAMTYPE, 'Houten bordesrandligger', 'BEAM');
  if(screwObjects.length){
    const type=e(IFC.IFCMECHANICALFASTENERTYPE,guid('type', 'landing-screw'),null,
      label('Bordesraamschroef'),null,null,null,null,null,label('Schroef'),enumValue('SCREW'),
      api.CreateIfcType(sid,IFC.IFCPOSITIVELENGTHMEASURE,mm(stair.landingScrewDiameter)),
      api.CreateIfcType(sid,IFC.IFCPOSITIVELENGTHMEASURE,mm(stair.landingScrewLength)));
    typeRelations.push(relationship(IFC.IFCRELDEFINESBYTYPE,screwObjects,type));
  }
  assignType(treadObjects, IFC.IFCPLATETYPE, `${dossier.structureLabel} · trede`, 'USERDEFINED');
  assignType(timberTreads, IFC.IFCPLATETYPE, 'Houten trede', 'USERDEFINED');
  assignType(timberStringers.filter(wang => !laminatedStringers.has(wang)), IFC.IFCMEMBERTYPE, 'Houten trapboom', 'STRINGER');
  assignType([...laminatedStringers].filter(wang=>!planStringers.includes(wang)), IFC.IFCMEMBERTYPE, 'Gelamineerde bordesboom', 'STRINGER');
  assignType(planStringers, IFC.IFCMEMBERTYPE, 'In plattegrond gelamineerde trapboom', 'STRINGER');
  assignType(timberNewels, IFC.IFCMEMBERTYPE, 'Houten trapspil', 'POST');
  assignType(reservedObjects, IFC.IFCBUILDINGELEMENTPROXYTYPE, 'Ruimtereservering trapconstructie', 'PROVISIONFORSPACE');
  for (const [key, objects] of typedDetails) {
    const [kind, role] = key.split(':');
    const entity = { railing: IFC.IFCRAILINGTYPE, member: IFC.IFCMEMBERTYPE, plate: IFC.IFCPLATETYPE }[kind];
    const predefined = kind === 'railing' ? 'HANDRAIL' : kind === 'member' ? (role === 'nosingStrip' ? 'MEMBER' : 'POST') : 'USERDEFINED';
    assignType(objects, entity, `Traponderdeel · ${role}`, predefined);
  }

  if (stair.nlsfbCode || stair.nlsfbLandingCode || stair.nlsfbRailingCode) {
    const system = e(IFC.IFCCLASSIFICATION, null, null, null, label('NL-SfB'), null, null, null);
    const groups = new Map();
    const codeFor = object => (landingObjects.includes(object) || frameObjects.includes(object) || screwObjects.includes(object)) ? stair.nlsfbLandingCode || stair.nlsfbCode :
      railingObjects.includes(object) ? stair.nlsfbRailingCode || stair.nlsfbCode : stair.nlsfbCode;
    for (const object of [stairElement, ...stairChildren, ...flightGroups.flatMap(group => group.parts)]) {
      const code = codeFor(object);
      if (!code) continue;
      if (!groups.has(code)) groups.set(code, []);
      groups.get(code).push(object);
    }
    for (const [code, objects] of groups) {
      const reference = e(IFC.IFCCLASSIFICATIONREFERENCE, null, identifier(code), label('NL-SfB-elementcode'), system, null, null);
      classificationRelations.push(relationship(IFC.IFCRELASSOCIATESCLASSIFICATION, objects, reference, code));
    }
  }

  const aggregates = [
    relationship(IFC.IFCRELAGGREGATES, project, [site]),
    relationship(IFC.IFCRELAGGREGATES, site, [building]),
    relationship(IFC.IFCRELAGGREGATES, building, [storey]),
    relationship(IFC.IFCRELAGGREGATES, stairElement, stairChildren),
    relationship(IFC.IFCRELCONTAINEDINSPATIALSTRUCTURE, [stairElement], storey),
    stairPsetRelation, originRelation, ...classificationRelations, ...typeRelations, ...partRelations
  ];
  for (const relation of aggregates) api.WriteLine(sid, relation);
  api.WriteLine(sid, project);
  const bytes = saveIfcFile(api, IFC, sid);
  const validationId = api.OpenModel(bytes);
  if (validationId < 0) throw new Error('De IFC4-export kon niet opnieuw worden geopend.');
  try {
    const schema = api.GetModelSchema(validationId);
    const count = type => api.GetLineIDsWithType(validationId, type).size();
    const stairCount = count(IFC.IFCSTAIR);
    const flightCount = count(IFC.IFCSTAIRFLIGHT);
    const proxyIds = api.GetLineIDsWithType(validationId, IFC.IFCBUILDINGELEMENTPROXY);
    const landingCount = engineeredTreads ? Array.from({length:proxyIds.size()}, (_, i) =>
      api.GetLine(validationId, proxyIds.get(i))).filter(proxy => proxy.ObjectType?.value === 'Ruimtereservering bordes').length : count(IFC.IFCSLAB);
    const brepCount = count(IFC.IFCFACETEDBREP);
    // Each pocket uses one extrusion as the second operand of a difference.
    const cutterCount = [...cutsByHost.values()].reduce((sum, cuts) => sum + cuts.length, 0);
    const solidCount = count(IFC.IFCEXTRUDEDAREASOLID) - cutterCount + brepCount + count(IFC.IFCTRIANGULATEDFACESET);
    const surfaceCount = count(IFC.IFCFACEBASEDSURFACEMODEL);
    const expectedBreps = geometry.stringers.filter(beam=>!!beam.faces && !beam.aaFinished && !geometry.finishedTimber?.has(beam.id)).length + detailParts.length - indexedDetailCount + profiledTreadBrepCount + screwObjects.length;
    const expectedSolids = (surfaceTreads ? 0 : geometry.treads.length) + geometry.landings.length + geometry.stringers.length + newels.length + detailParts.length + frameObjects.length + screwObjects.length;
    if (schema !== IFC.Schemas.IFC4 || stairCount !== 1 || flightCount !== geometry.flights.length ||
        count(IFC.IFCBOOLEANRESULT) !== cutterCount ||
        count(IFC.IFCPLATE) !== (engineeredTreads ? geometry.treads.length : timberTreads.length) + detailParts.filter(p=>p.kind==='plate').length ||
        count(IFC.IFCRAILING) !== detailParts.filter(p=>p.kind==='railing').length ||
        count(IFC.IFCMEMBER) !== timberStringers.length + timberNewels.length + detailParts.filter(p=>p.kind==='member').length ||
        count(IFC.IFCBUILDINGELEMENTPROXY) !== (engineeredTreads ? geometry.stringers.length + geometry.landings.length : 0) ||
        surfaceCount !== (surfaceTreads ? geometry.treads.length : 0) ||
        landingCount !== geometry.landings.length || count(IFC.IFCBEAM) !== frameObjects.length ||
        count(IFC.IFCMECHANICALFASTENER) !== screwObjects.length ||
        solidCount !== expectedSolids || brepCount !== expectedBreps) {
      throw new Error('In de opnieuw geopende IFC4-export ontbreken verwachte traponderdelen.');
    }

    // STEP entity counts alone cannot detect references written to the wrong attribute.
    for (const relation of aggregates) {
      const reopened = api.GetLine(validationId, relation.expressID);
      if (!reopened || reopened.Description !== null) throw new Error('Ongeldige relatie in de IFC4-export.');
      for (const key of Object.keys(relation).filter(key => key.startsWith('Relating') || key.startsWith('Related'))) {
        const expected = relation[key];
        const actual = reopened[key];
        const matches = Array.isArray(expected)
          ? Array.isArray(actual) && actual.length === expected.length && expected.every((item, i) => actual[i]?.value === (item.value ?? item.expressID))
          : actual?.value === (expected.value ?? expected.expressID);
        if (!matches) throw new Error('Een IFC4-relatie verwijst niet naar de verwachte objecten.');
      }
    }
    return { bytes, schema, stairCount, flightCount, landingCount, solidCount, surfaceCount };
  } finally {
    api.CloseModel(validationId);
  }
}
