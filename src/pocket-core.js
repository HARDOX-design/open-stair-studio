let kernel;
export function registerPocketCamCore(generate) { kernel = generate; }
export function hasPocketCamCore() { return Boolean(kernel); }
export function pocketCam(data) { return kernel?.(data); }
