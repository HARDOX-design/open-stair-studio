import Drawing from './workshop-dxf.js';
import { ruleProfiles } from './bbl-profiles.js';

// Zwiers, Houtconstructies, pp. 354–355, fig. 709. Work in a vertical
// section, uphill along X. The guide strip contacts the pitched
// arris at e–g; e–f and f–h mark the tread level and the upright riser.
const tolerance = 0.001;

export function stringerScribingTemplate(stair, geometry, details, treadId) {
  if (stair.type !== 'straight' || stair.riserBoards !== 'closed' ||
      stair.riserPosition === 'manual') return null;
  const tread = geometry.treads.find(part => part.id === treadId);
  const riser = details.find(part => part.id === treadId + '-SB');
  if (!tread?.frontEdge || !riser?.riserFrame) return null;
  const beams = geometry.stringers.filter(beam => beam.flightIndex === tread.flightIndex &&
    beam.profile !== 'cut' && !beam.laminated && !beam.endTreatmentIssue);
  if (!beams.length) return null;

  const direction = tread.direction;
  const station = point => point.x * direction.x + point.y * direction.y;
  const going = tread.goingAtWalkline;
  const rise = geometry.flights[tread.flightIndex].rise;
  const nose = station(tread.frontEdge[0]);
  const wel = station(riser.riserFrame.origin) - nose;
  let forewood;
  for (const beam of beams) {
    // A flush-cut head terminates in a level face. topEdge retains the
    // actual inclined arris up to that cut, including any extended foot.
    const [foot, head] = beam.topEdge ?? beam.vertices;
    const pitch = (head.z - foot.z) / (station(head) - station(foot));
    if (!(pitch > 0) || Math.abs(going * pitch - rise) > tolerance)
      return { issue: 'De schuine wangkant en de lijn door de tredeneuzen lopen uiteen. Gebruik de afzonderlijke wangtekening voor de afschrijving.' };
    const atLevel = station(foot) + (tread.elevation - foot.z) / pitch;
    const offset = nose - atLevel;
    if (forewood !== undefined && Math.abs(offset - forewood) > tolerance)
      return { issue: 'De rechte wangen hebben een verschillend voorhout. Gebruik de afzonderlijke wangtekeningen.' };
    forewood = offset;
  }
  if (![going, rise, wel, forewood].every(Number.isFinite) || !(going > 0 && rise > 0) ||
      wel < -tolerance || forewood < -tolerance)
    return { issue: 'De ligging van de neus, het stootbord en de bovenkant van de wang levert geen passende afschrijfmal op.' };
  forewood = Math.max(0, forewood);
  const overhang = Math.max(0, wel);
  const top = overhang + forewood;
  const base = going + top;
  const outline = [[0, 0], [base, 0], [base, rise]];
  if (top > 0) outline.push([going, rise]);
  return { going, rise, wel: overhang, forewood, base, top, outline,
    guide: [[0, 0], [going, rise]], beamIds: beams.map(beam => beam.id) };
}

const dimension = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 6, useGrouping: false });

export function scribingRuleComparison(template, profileId) {
  const profile = ruleProfiles.find(p => p.id === profileId) ?? ruleProfiles.find(p => p.id === 'UNSET');
  const lines = [];
  function compare(label, value, limit, maximum) {
    const fits = maximum ? value <= limit : value >= limit;
    const criterion = maximum ? 'maximum' : 'minimum';
    lines.push({ fits, text: label + ' ' + dimension.format(value) + ' mm · ' + criterion + ' ' +
      dimension.format(limit) + ' mm · ' + (fits ? 'voldoet' : 'voldoet niet') });
  }
  if (Number.isFinite(profile.maxRise) && Number.isFinite(profile.minGoing)) {
    compare('Optrede', template.rise, profile.maxRise, true);
    compare('Aantrede op de klimlijn', template.going, profile.minGoing, false);
  }
  const pending = profile.id === 'NL_RENOVATION'
    ? 'Stel het rechtens verkregen niveau vast bij Controleren.'
    : 'Kies het toepasselijke maatprofiel bij Controleren.';
  return { profile, lines, pending: lines.length ? '' : pending };
}

export const timberProjectDimensions = 'Wel en horizontaal voorhout zijn projectmaten. De traptabellen 3.20 en 4.26 van het Bbl geven hiervoor geen afzonderlijke grensmaat.';

export function scribingTemplateDxf(template, comparison) {
  const drawing = new Drawing();
  drawing.setUnits('Millimeters');
  drawing.addLayer('MAL-CONTOUR', Drawing.ACI.WHITE, 'CONTINUOUS');
  drawing.setActiveLayer('MAL-CONTOUR');
  drawing.drawPolyline(template.outline, true);
  drawing.addLayer('GELEILAT-REFERENTIE', Drawing.ACI.CYAN, 'CONTINUOUS');
  drawing.setActiveLayer('GELEILAT-REFERENTIE');
  drawing.drawLine(...template.guide[0], ...template.guide[1]);
  drawing.addLayer('TOELICHTING', Drawing.ACI.WHITE, 'CONTINUOUS');
  drawing.setActiveLayer('TOELICHTING');
  const notes = [comparison.profile.label, ...comparison.lines.map(line => line.text),
    comparison.pending, comparison.profile.source && comparison.profile.article, timberProjectDimensions].filter(Boolean);
  notes.forEach((note, i) => drawing.drawText(0, -8 - 7 * i, 3.5, 0, note));
  return drawing.toDxfString();
}
