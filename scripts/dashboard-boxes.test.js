/**
 * WORKBRIDGE — dashboard boxes 1-4.
 *
 * Pins the requested dashboard layout:
 *   Box 1 = Ride Booking, with the number of new bookings, opens the booking details
 *   Box 2 = Work opportunity, opens that listing's details
 *   Box 3 = Last discount item, small photo + price, opens more details
 *   Box 4 = Car for sale, opens the Mall vehicle listings
 *
 * Boxes 2-4 show one real item each; every box is a link that opens the full
 * details, and each box falls back to a plain button when there is no item yet.
 */
import assert from 'node:assert/strict';
import { dashBoxes } from '../public/views/common.js';

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`  ok   ${name}`);
};

const job = {
  id: 'job-1',
  title: 'Electrician needed',
  category: 'Electrician',
  location: 'Riyadh',
  pay_amount: 250,
  currency: 'SAR',
  pay_period: 'day'
};
const product = {
  id: 'product-1',
  title: 'Used phone',
  shop_name: 'Al Noor Shop',
  original_price: 900,
  discounted_price: 600,
  discount: true,
  currency: 'SAR',
  image: 'data:image/png;base64,AAAA'
};
const vehicle = {
  id: 'vehicle-1',
  description: 'Toyota Camry 2019, 60000 km, good condition',
  price: 42000,
  currency: 'SAR',
  image: 'data:image/png;base64,BBBB'
};

const workerBoxes = dashBoxes({
  role: 'worker',
  rideOpen: true,
  rideCount: 1,
  rideHref: '#/worker/ride-bookings/booking-1',
  job,
  jobHref: '#/worker/jobs/job-1',
  product,
  vehicle
});
const businessBoxes = dashBoxes({
  role: 'business',
  rideOpen: true,
  job,
  jobHref: '#/business/jobs/job-1',
  product,
  vehicle
});
const emptyBoxes = dashBoxes({ role: 'worker', rideOpen: true });

// 1. Four numbered boxes, in the requested order.
assert.equal((workerBoxes.match(/class="dash-box-num"/g) || []).length, 4);
assert.deepEqual(
  [...workerBoxes.matchAll(/class="dash-box-num">(\d)</g)].map((m) => m[1]),
  ['1', '2', '3', '4']
);
ok('four boxes are rendered in the order 1 ride booking, 2 work, 3 discount item, 4 car');

// 2. Box 1 counts the new ride bookings and opens the booking details.
assert.ok(workerBoxes.includes('1 new ride booking'), 'box 1 must show the new booking count');
assert.ok(
  workerBoxes.includes('href="#/worker/ride-bookings/booking-1"'),
  'box 1 must open the single booking details'
);
ok('box 1 counts new ride bookings and opens the booking details');

// 3. Box 2 shows a work opportunity and opens its details.
assert.ok(workerBoxes.includes('data-box="2-work-opportunity"'));
assert.ok(workerBoxes.includes('Work opportunity'));
assert.ok(workerBoxes.includes('Electrician needed'), 'box 2 must show the listing title');
assert.ok(workerBoxes.includes('Electrician · Riyadh'), 'box 2 must show category and location');
assert.ok(workerBoxes.includes('href="#/worker/jobs/job-1"'), 'box 2 must open the listing details');
assert.ok(
  businessBoxes.includes('href="#/business/jobs/job-1"'),
  'the business box must open its own listing details'
);
ok('box 2 shows a work opportunity and opens more details');

// 4. Box 3 shows the last discount item: small photo, price, opens more details.
assert.ok(workerBoxes.includes('data-box="3-last-product"'));
assert.ok(workerBoxes.includes('Last discount item'));
assert.ok(workerBoxes.includes('Used phone'), 'box 3 must show the product name');
assert.ok(
  workerBoxes.includes('class="dash-box-media"><img src="data:image/png;base64,AAAA"'),
  'box 3 must show the product photo as a small picture'
);
assert.ok(workerBoxes.includes('class="dash-box-price">600 SAR'), 'box 3 must show the discount price');
assert.ok(workerBoxes.includes('href="#/mall?tab=shops"'), 'box 3 must open the Mall shop tab');
assert.ok(workerBoxes.includes('Click to open more details'));
ok('box 3 shows the last discount item with a small photo and price');

// 5. A product without a photo keeps the 📸 mark instead of an empty box.
const noPhoto = dashBoxes({
  role: 'worker',
  rideOpen: true,
  product: { ...product, image: null }
});
assert.ok(noPhoto.includes('📸'), 'a product without a photo must show the 📸 mark');
assert.ok(!noPhoto.includes('<img src="data:image/png;base64,AAAA"'));
ok('box 3 shows the 📸 mark when no photo was uploaded');

// 6. Box 4 shows a car for sale and opens the Mall vehicle tab.
assert.ok(workerBoxes.includes('data-box="4-car-for-sale"'));
assert.ok(workerBoxes.includes('Car for sale'));
assert.ok(workerBoxes.includes('Toyota Camry 2019'), 'box 4 must show the car description');
assert.ok(workerBoxes.includes('class="dash-box-price">42000 SAR'), 'box 4 must show the car price');
assert.ok(workerBoxes.includes('href="#/mall?tab=vehicles"'), 'box 4 must open the vehicle listings');
ok('box 4 shows a car for sale with its price');

// 7. With no data the boxes stay plain buttons: no picture, no price.
assert.equal((emptyBoxes.match(/<img /g) || []).length, 0);
assert.ok(!emptyBoxes.includes('class="dash-box-price"'));
assert.ok(emptyBoxes.includes('href="#/worker/jobs"'), 'the empty work box keeps the Find Work button');
assert.ok(emptyBoxes.includes('href="#/mall?tab=shops"'));
assert.ok(emptyBoxes.includes('href="#/mall?tab=vehicles"'));
ok('empty boxes fall back to plain buttons with no picture or price');

// 8. Both dashboards render the same four boxes.
assert.equal((businessBoxes.match(/class="dash-box-num"/g) || []).length, 4);
assert.ok(businessBoxes.includes('data-box="3-last-product"'));
assert.ok(businessBoxes.includes('data-box="4-car-for-sale"'));
ok('the worker and business dashboards both render four boxes');

console.log(`\n${passed} checks passed`);
