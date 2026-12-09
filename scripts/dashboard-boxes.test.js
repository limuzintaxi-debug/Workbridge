/**
 * WORKBRIDGE — dashboard boxes 1-3.
 *
 * Pins the requested dashboard layout:
 *   Box 1 = Ride Booking
 *   Box 2 = Post Work (Business) / Find Work (Worker)
 *   Box 3 = the last product of a shop, with its picture and discount price
 */
import assert from 'node:assert/strict';
import { dashBoxes, lastShopProduct } from '../public/views/common.js';

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`  ok   ${name}`);
};

const PHOTO = 'data:image/jpeg;base64,AAAA';
const product = {
  id: 'p2',
  title: 'My Discounted Buds',
  shop_name: 'My Electronics',
  image: PHOTO,
  discount: true,
  discounted_price: 250,
  original_price: 400
};

const workerBoxes = dashBoxes({ role: 'worker', rideOpen: true, product });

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
ok('three boxes are rendered in the order 1 ride booking, 2 post work, 3 last product');

// 2. The numbers are visible on the boxes.
assert.ok(workerBoxes.includes('>1<') && workerBoxes.includes('>2<') && workerBoxes.includes('>3<'));
ok('each box carries its number');

// 3. Box 1 opens ride booking, box 2 opens work.
assert.ok(workerBoxes.includes('Ride Booking'));
assert.ok(workerBoxes.includes('href="#/worker/ride-bookings"'));
assert.ok(workerBoxes.includes('href="#/worker/jobs"'));
ok('the worker boxes open Ride Booking and Find Work');

// 4. The business dashboard uses the same boxes with its own routes.
const businessBoxes = dashBoxes({ role: 'business', rideOpen: true, product });
assert.ok(businessBoxes.includes('href="#/business/bookings"'));
assert.ok(businessBoxes.includes('href="#/business/jobs/new"'));
assert.ok(businessBoxes.includes('Post Work'));
ok('the business boxes show Post Work and Book a Car');

// 5. Box 3 shows the product picture and its discount price.
assert.ok(workerBoxes.includes('Last product'));
assert.ok(workerBoxes.includes(`src="${PHOTO}"`));
assert.ok(workerBoxes.includes('My Discounted Buds'));
assert.ok(workerBoxes.includes('Discount Price: 250'));
ok('box 3 shows the product picture, its name and the discount price');

// 6. A closed ride booking box does not link to the ride page.
const closed = dashBoxes({ role: 'worker', rideOpen: false, product });
assert.ok(!closed.includes('href="#/worker/ride-bookings"'));
assert.ok(closed.includes('closed by the admin'));
ok('a closed Ride Booking box no longer links to the ride page');

// 7. With no shop product, box 3 still appears and explains itself.
const empty = dashBoxes({ role: 'worker', rideOpen: true, product: null });
assert.equal((empty.match(/class="dash-box-num"/g) || []).length, 3);
assert.ok(empty.includes('No shop product yet'));
ok('box 3 still appears when no shop product exists');

// 8. The newest discounted product with a picture is the one shown.
assert.equal(lastShopProduct([{ id: 'a', image: null, discount: false }, product]).id, 'p2');
assert.equal(lastShopProduct([]), null);
assert.equal(
  lastShopProduct([
    { id: 'plain', image: PHOTO, discount: false },
    { id: 'deal', image: PHOTO, discount: true }
  ]).id,
  'deal'
);
ok('the discounted product with a picture is chosen for box 3');

console.log(`\n${passed} checks passed`);
