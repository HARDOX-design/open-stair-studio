// A compiled toolpath already has cutter compensation, origin and cut levels.
// Keep the controller's existing four-decimal coordinate convention at this boundary.
let generate;
export function registerProfileNcCore(fn) { generate = fn; }
const decimal = n => String(Number(n.toFixed(4)));

export function profileProgram(header, cam, path, levels, preparation = [], allowSubroutine = false) {
  const input = {
    header, preparation, allowSubroutine,
    xy:path.map(p => 'X'+decimal(p.x)+' Y'+decimal(p.y)), levels:levels.map(decimal),
    safeZ:decimal(cam.safeZ), spindleSpeed:decimal(cam.spindleSpeed),
    cutFeed:decimal(cam.cutFeed), plungeFeed:decimal(cam.plungeFeed)
  };
  if (generate) return generate(input);
  const lines = [...header];
  const blocks = input.xy.slice(1).map((xy,i) => 'G1 '+xy+(i === 0 ? ' F'+input.cutFeed : ''));
  const reuse = allowSubroutine && path.length * levels.length > 100000;
  if (reuse) {
    lines.push('o1000 sub');
    for (const block of blocks) lines.push(block);
    lines.push('o1000 endsub');
  }
  lines.push('G21 G17 G90 G94 G97 G40 G49 G80 G61 G54','G0 Z'+input.safeZ,'M3 S'+input.spindleSpeed,
    ...preparation,'G0 '+input.xy[0]);
  for (const z of input.levels) {
    lines.push('G1 Z'+z+' F'+input.plungeFeed);
    if (reuse) lines.push('o1000 call');
    else for (const block of blocks) lines.push(block);
  }
  lines.push('G0 Z'+input.safeZ,'M5','M2');
  return lines.join('\n')+'\n';
}
