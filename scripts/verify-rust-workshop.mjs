import './register-test-kernel.mjs';

// Run the supplier measurements and workshop round-trips with the same kernel as the app.
for (const suite of [
  'verify-two-quarter', 'verify-single-quarter-layout', 'verify-distributed-tread-cam',
  'verify-aa-quarter-layout', 'verify-aa-stringers', 'verify-single-quarter-stringers',
  'verify-newel-cam', 'verify-aa-post-cam', 'verify-aa-post-coupon',
  'verify-aa-post-exchange', 'verify-timber-stringer-ends', 'verify-practice-winders',
  'verify-housing-cam', 'verify-full-contour-cam', 'verify-riser-nc-fit', 'verify-plan-lamination-cam'
]) {
  await import(`./${suite}.mjs`);
}
