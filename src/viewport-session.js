// Stair and component views never draw simultaneously. Keep one spare surface
// across a view change, including the promise that is still compiling shaders.
let spare;
let runtime;
let sequence = 0;

function loadRuntime() {
  runtime ??= import('./viewport-wasm/stair_viewport.js').then(async module => {
    await module.default();
    return module.StairScene;
  }).catch(error => { runtime = null; throw error; });
  return runtime;
}

function dispose(slot) {
  if (spare === slot) spare = null;
  clearTimeout(slot.timer);
  slot.disposed = true;
  slot.events?.abort();
  slot.renderer?.free();
  slot.renderer = null;
}

async function initialize(slot) {
  const StairScene = await loadRuntime();
  const candidates = window.isSecureContext && navigator.gpu ? ['WebGPU', 'WebGL2'] : ['WebGL2'];
  // During WebView2 startup an adapter may be advertised before it is
  // available. Retry a prompt rejection once; never repeat a timed-out call.
  const retry = new Set(candidates);
  while (candidates.length) {
    const backend = candidates.shift();
    if (slot.disposed) return;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', '3D-model van de trap');
    const eventName = 'stair-gpu-loss-' + ++sequence;
    const events = slot.events = new AbortController();
    const lost = event => {
      event.preventDefault();
      // Do not call free() from inside a wgpu callback borrowing the scene.
      queueMicrotask(() => {
        if (events.signal.aborted) return;
        if (slot.owner) slot.owner();
        else dispose(slot);
      });
    };
    window.addEventListener(eventName, lost, {signal: events.signal});
    canvas.addEventListener('webglcontextlost', lost, {signal: events.signal});
    let timer, timedOut = false;
    try {
      const opening = StairScene.open(canvas, backend === 'WebGL2', eventName);
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          opening.then(renderer => renderer.free(), () => {});
          reject(new Error(backend + ' reageert niet bij het starten.'));
        }, 12000);
      });
      const renderer = await Promise.race([opening, timeout]);
      if (slot.disposed) { renderer.free(); return; }
      Object.assign(slot, {canvas, renderer, backend});
      return;
    } catch (error) {
      clearTimeout(timer);
      events.abort();
      console.warn('Open BIM Suite ' + backend, error);
      if (!slot.disposed && !timedOut && retry.delete(backend)) {
        await new Promise(resolve => setTimeout(resolve, 600));
        candidates.unshift(backend);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Geen werkende WebGPU- of WebGL2-sessie.');
}

export function acquireViewport(onLoss) {
  const slot = spare ?? {};
  spare = null;
  clearTimeout(slot.timer);
  slot.owner = onLoss;
  slot.ready ??= initialize(slot).catch(error => {
    dispose(slot);
    throw error;
  });
  return slot;
}

export function releaseViewport(slot, reusable) {
  if (!slot) return;
  slot.owner = null;
  slot.canvas?.remove();
  if (!reusable || slot.disposed || spare) return dispose(slot);
  spare = slot;
  slot.timer = setTimeout(() => dispose(slot), 3000);
}
