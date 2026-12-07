let projectValidationCore;
export function registerProjectValidationCore(validate) { projectValidationCore=validate; }

// A null reply is a successful check; undefined selects the startup JS path.
export function projectValidation(input) {
  return projectValidationCore?.(input);
}
