/**
 * WORKBRIDGE — dashboard boxes 1-3.
 *
 * Pins the requested dashboard layout:
 *   Box 1 = Ride Booking
 *   Box 2 = Post Work (Business) / Find Work (Worker)
 *   Box 3 = Mall
 *
 * Every box is a plain button. Nothing is previewed on the dashboard screen:
 * no product picture, no price, no listing card. The content only opens after
 * the button is pressed.
 */
import assert from 'node:assert/strict';
import { dashBoxes } from '../public/views/common.js';

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`  ok   ${name}`);
};

const workerBoxes = dashBoxes({ role: 'worker', rideOpen: true });

// 1. Three numbered boxes, in the requested order.
assert.equal((workerBoxes.match(/class="dash-box-num"/g) || []).length, 3);
assert.ok(
  workerBoxes.indexOf('data-box="1-ride-booking"') <
    workerBoxes.indexOf('data-box="2-post-work"'),
  'box 1 must come before box 2'
);
assert.ok(
  workerBoxes.indexOf('data-box="2-post-work"') <
    workerBoxes.indexOf('data-box="3-last-product"'),
  'box 2 must come before box 3'
);
ok('three boxes are rendered in the order 1 ride booking, 2 post work, 3 mall');

// 2. The numbers are visible on the boxes.
assert.ok(workerBoxes.includes('>1<') && workerBoxes.includes('>2<') && workerBoxes.includes('>3<'));
ok('each box carries its number');

// 3. Box 1 opens ride booking, box 2 opens work, box 3 opens the mall.
assert.ok(workerBoxes.includes('Ride Booking'));
assert.ok(workerBoxes.includes('href="#/worker/ride-bookings"'));
assert.ok(workerBoxes.includes('href="#/worker/jobs"'));
assert.ok(workerBoxes.includes('href="#/mall?tab=shops"'));
assert.ok(workerBoxes.includes('Mall'));
ok('the worker boxes open Ride Booking, Find Work and the Mall');

// 4. The business dashboard uses the same boxes with its own routes.
const businessBoxes = dashBoxes({ role: 'business', rideOpen: true });
assert.ok(businessBoxes.includes('href="#/business/bookings"'));
assert.ok(businessBoxes.includes('href="#/business/jobs/new"'));
assert.ok(businessBoxes.includes('Post Work'));
assert.ok(businessBoxes.includes('href="#/mall?tab=shops"'));
ok('the business boxes show Post Work, Book a Car and the Mall');

// 5. No box previews content: no picture, no product name, no price, no listing.
for (const [name, html] of [
  ['worker', workerBoxes],
  ['business', businessBoxes]
]) {
  assert.ok(!html.includes('<img'), `${name} boxes must not render a picture`);
  assert.ok(!html.includes('Discount Price'), `${name} boxes must not render a price`);
  assert.ok(!html.includes('Last product'), `${name} boxes must not preview a product`);
  assert.ok(!html.includes('dash-product'), `${name} boxes must not use the product preview block`);
  assert.ok(!html.includes('job-card'), `${name} boxes must not preview a listing`);
}
ok('boxes stay buttons: no product picture, name, price or listing preview');

// 6. A closed ride booking box does not link to the ride page.
const closed = dashBoxes({ role: 'worker', rideOpen: false });
assert.ok(!closed.includes('href="#/worker/ride-bookings"'));
assert.ok(closed.includes('closed by the admin'));
assert.equal((closed.match(/class="dash-box-num"/g) || []).length, 3);
ok('a closed Ride Booking box no longer links to the ride page');

// 7. The boxes never depend on shop data being loaded.
assert.equal((dashBoxes().match(/class="dash-box-num"/g) || []).length, 3);
ok('the boxes render with no product argument at all');

// 8. No count boxes on the worker or business dashboard.
import { readFileSync } from 'node:fs';
for (const file of ['public/views/worker.js', 'public/views/business.js']) {
  const source = readFileSync(file, 'utf8');
  assert.ok(!source.includes('statCards('), `${file} must not render count boxes on its dashboard`);
  assert.ok(source.includes('dashBoxes('), `${file} must render the numbered boxes`);
}
ok('the four count boxes are gone from the worker and business dashboards');

// 9. The worker dashboard ride count opens the booking details when clicked.
const workerSource = readFileSync('public/views/worker.js', 'utf8');
assert.ok(
  workerSource.includes('open booking details'),
  'the ride booking count must be labelled as opening the booking details'
);
assert.ok(
  workerSource.includes('`#/worker/ride-bookings/${esc(openRides[0].id)}`'),
  'a single new ride booking must link straight to that booking details page'
);
assert.ok(
  workerSource.includes("'#/worker/ride-bookings'"),
  'several ride bookings must link to the ride booking list'
);
assert.ok(
  !workerSource.includes('waiting for your offer'),
  'the dashboard must not describe bookings in a content card'
);
ok('the new ride booking count opens the booking details');

console.log(`\n${passed} checks passed`);
