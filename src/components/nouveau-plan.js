export const nouveauPlanFields = [
  { key: 'plan', label: 'Verloop in plattegrond', type: 'select', default: 'arc',
    options: [['arc', 'Cirkelboog'], ['reverse', 'S-bocht met tegenkromming'], ['ellipse', 'Elliptische boog']] },
  { key: 'elongation', label: 'Lengte-as ellips', unit: '%', type: 'number', default: 130,
    min: 100, max: 200, step: 1, visibleWhen: p => p.plan === 'ellipse' && p.sweep > 0 },
  { key: 'flare', label: 'Verbreding buitenzijde eerste trede', unit: 'mm', type: 'number',
    default: 0, min: 0, max: 700, step: 1 }
];

// Stations run from the first nosing to the storey floor. Each transverse
// section follows the centreline normal, including at the S-curve inflection.
export function nouveauPoint(p) {
  const count = p.risers - 1;
  const centre = p.radius + p.width / 2;
  const angle = p.sweep * Math.PI / 180;
  const mirror = p.turn === 'right' ? -1 : 1;
  return (station, radius, z) => {
    const u = station / count;
    const entry = Math.max(0, 1 - u * 3);
    const offset = radius - centre + (p.flare ?? 0) * entry ** 2 * (radius - p.radius) / p.width;
    let x = station * p.going, y = p.width / 2, nx = 0, ny = 1;
    if (angle > 0) {
      const t = u * angle;
      const stretch = p.plan === 'ellipse' ? (p.elongation ?? 130) / 100 : 1;
      // The minimum centreline curvature radius stays at centre. This keeps
      // the inside edge regular even on a wide, strongly elongated stair.
      x = centre * stretch ** 2 * Math.sin(t);
      y = p.width / 2 + centre * stretch * (Math.cos(t) - 1);
      let heading = t;
      if (p.plan === 'reverse' && u > 0.5) {
        heading = angle - t;
        x = centre * (2 * Math.sin(angle / 2) - Math.sin(heading));
        y = centre * (2 * Math.cos(angle / 2) - Math.cos(heading)) - p.radius;
      }
      const speed = Math.hypot(Math.sin(heading), stretch * Math.cos(heading));
      nx = Math.sin(heading) / speed;
      ny = stretch * Math.cos(heading) / speed;
    }
    return {x:x + offset * nx, y:mirror * (y + offset * ny), z};
  };
}
