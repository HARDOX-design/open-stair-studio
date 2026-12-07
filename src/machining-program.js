// A block starts from clearance at its own XY origin and may repeat the same
// compensated path at several depths. Each fixture supplies its coordinate precision.
let emit;
export function registerMachiningProgramCore(fn) { emit = fn; }
export function machiningProgram(header, cam, blocks, format, subroutines = false) {
  const xy = p => 'X'+format(p.x)+' Y'+format(p.y);
  const input={header, subroutines, safe:format(cam.safeZ), spindle:format(cam.spindleSpeed),
    cutFeed:format(cam.cutFeed), plungeFeed:format(cam.plungeFeed), blocks:blocks.map(b=>({
      caption:b.caption, start:xy(b.start), levels:b.levels.map(format), moves:b.moves.map(xy)
    }))};
  if (emit) return emit(input);
  const lines=[...header];
  function cut(b) {
    b.moves.forEach((move,i)=>lines.push('G1 '+move+(i===0?' F'+input.cutFeed:'')));
  }
  if (subroutines) input.blocks.forEach((b,i)=>{
    const label='o'+(1000+i);
    lines.push(label+' sub');cut(b);lines.push(label+' endsub');
  });
  lines.push('G21 G17 G90 G94 G97 G40 G49 G80 G61 G54','G0 Z'+input.safe,'M3 S'+input.spindle);
  for(const [i,b] of input.blocks.entries()) {
    if (b.caption) lines.push(b.caption);
    for(const z of b.levels) {
      lines.push('G0 Z'+input.safe,'G0 '+b.start,'G1 Z'+z+' F'+input.plungeFeed);
      if(subroutines) lines.push('o'+(1000+i)+' call');
      else cut(b);
    }
  }
  lines.push('G0 Z'+input.safe,'M5','M2');
  return lines.join('\n')+'\n';
}

export function variableDepthProgram(header, cam, finish, operations, format) {
  return emit?.({
    mode: 'variableDepth', header, operations, passes: finish.passes, depth: finish.cuttingDepthMm,
    safe: format(cam.safeZ), cutFeed: format(cam.cutFeed), plungeFeed: format(cam.plungeFeed)
  });
}
