export let validateComponent;
export function registerComponentValidation(validate) { validateComponent = validate; }

// JSON would coerce non-finite form inputs to null, which means "absent"
// for optional well and ground records. All their numeric dimensions are bounded.
export function componentJsonValue(key,value) {
  if(typeof value !== 'number' || Number.isFinite(value)) return value;
  if(key === 'params' && Number.isNaN(value)) return false;
  return value === -Infinity ? -Number.MAX_VALUE : Number.MAX_VALUE;
}
