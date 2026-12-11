/**
 * WORKBRIDGE — dashboard boxes 1-4.
 *
 * Pins the requested dashboard layout:
 *   Box 1 = Ride Booking, with the number of new bookings, opens the booking details
 *   Box 2 = Work opportunity, opens that listing's details
 *   Box 3 = Last discount item: small professional picture with a vertical
 *           DISCOUNT label, and the whole box opens that product's full details
 *   Box 4 = Car for sale, opens the Mall vehicle listings
 *
 * Boxes 2-4 show one real item each; every box is a link that opens the full
 * details, and each box falls back to a plain button when there is no item yet.
 */
import assert from 'node:assert/strict';
import { dashBoxes } from '../public/views/common.js';
import { productPage } from '../public/views/mall-shops.js';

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
  image: 'data:image/png;base64,AAAA',
  details:
    'iPhone 12, 128 GB, battery health 89 percent. Comes with the original charger, a protective case and a screen protector already fitted. No scratches on the screen, small mark on the back corner. Price is final, inspection welcome at the shop.'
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

// 4. Box 3 mirrors the product details page: DISCOUNT on top, picture below
//    it, compact details, and the whole box opens that product's full details.
const box3 = workerBoxes.slice(
  workerBoxes.lastIndexOf('<a', workerBoxes.indexOf('data-box="3-last-product"')),
  workerBoxes.indexOf('data-box="4-car-for-sale"')
);
assert.ok(box3.includes('Last discount item'));
assert.ok(box3.includes('Used phone'), 'box 3 must show the product name');
assert.ok(
  box3.includes('class="dash-discount-flag">DISCOUNT<'),
  'box 3 must carry the DISCOUNT label'
);
assert.ok(
  box3.includes('class="dash-discount-shot"><img src="data:image/png;base64,AAAA"'),
  'the product photo must sit in the box picture frame'
);
assert.ok(
  box3.indexOf('dash-discount-flag') < box3.indexOf('dash-discount-shot'),
  'the DISCOUNT label must sit on top and the picture below it'
);
assert.ok(
  box3.includes('class="dash-discount-price">600 SAR'),
  'box 3 must show the discount price'
);
assert.ok(
  box3.includes('href="#/mall?product=product-1"'),
  'box 3 must open the product full details'
);
ok('box 3 shows DISCOUNT on top, the picture below it and the compact details');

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

// 9. Opening box 3 shows the full product details, not a shortened preview.
const shop = {
  id: 'shop-1',
  name: 'Al Noor Shop',
  phone: '+966500000000',
  address: 'Riyadh, Olaya'
};
const details = productPage({ product, shop, shops: [shop] });
assert.ok(details.includes('Used phone'), 'the details page must show the product name');
assert.ok(
  details.includes('Al Noor Shop · Riyadh, Olaya'),
  'the details page must show the shop name and address'
);
assert.ok(
  details.includes(product.details),
  'the details page must show the complete description without cutting it'
);
assert.ok(details.includes('600') && details.includes('900'), 'both prices must be shown');
assert.ok(details.includes('SAR'), 'the currency must be shown');
assert.ok(
  details.includes('href="tel:+966500000000"'),
  'the details page must offer the shop phone number'
);
assert.ok(details.includes('href="#/mall?shop=shop-1"'), 'the details page must link back to the shop');
ok('opening box 3 shows the full product details with both prices and the shop contact');

// 10. The full details keep the DISCOUNT label vertical and the large picture.
assert.ok(
  details.includes('<span class="discount-badge">DISCOUNT</span>'),
  'the details page must keep the DISCOUNT label'
);
assert.ok(
  details.includes('class="media-with-badge"') && details.includes('class="product-media"'),
  'the details page must show the large product picture with the label beside it'
);
assert.ok(!productPage({ product: { ...product, discount: false }, shop }).includes('DISCOUNT'));
ok('the details page keeps the vertical DISCOUNT label beside the large picture');

console.log(`\n${passed} checks passed`);
