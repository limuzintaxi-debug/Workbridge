/**
 * WORKBRIDGE MALL — category isolation test.
 *
 * The reported bug: clicking "Electronic Discount Shop" still showed the
 * vehicle options, because the Mall rendered both categories in one page and
 * ignored the ?tab=shops URL. This test pins the fix down at the level where it
 * actually broke:
 *
 *   1. mallCategory() maps each Mall URL to exactly one category.
 *   2. mallPage() renders only that category — no vehicle content on the shop
 *      pages, no shop content on the vehicle page.
 *   3. mallView() only fetches the selected category's records, so a switch
 *      cannot leave the other category's data on screen.
 *   4. Switching back and forth stays stable (no mixing, deterministic output).
 *
 * Run: node scripts/mall-category.test.js
 */
import assert from 'node:assert/strict';
import { mallCategory, mallPage, mallView } from '../public/views/mall.js';

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`  ok   ${name}`);
}

const me = { id: 'u1', role: 'business', full_name: 'Test Business', phone: '0500000000' };

const vehicle = {
  id: 'v1',
  seller_id: 'u1',
  description: 'Toyota Hilux 2019 diesel',
  price: 45000,
  currency: 'SAR',
  location: 'Riyadh',
  contact_phone: '0500000000'
};

const shop = {
  id: 's1',
  owner_id: 'u1',
  name: 'Al Noor Electronics',
  phone: '0551112222',
  address: 'Olaya',
  product_count: 1
};

const product = {
  id: 'p1',
  shop_id: 's1',
  shop_name: 'Al Noor Electronics',
  owner_id: 'u1',
  title: 'Samsung 55 inch TV',
  details: 'Original 3000 discounted 2200',
  original_price: 3000,
  discounted_price: 2200,
  discount: true,
  currency: 'SAR'
};

/** Strings that only ever belong to the Vehicle section. */
const VEHICLE_ONLY = [
  'Buy Your Car',
  'Sell Your Car',
  'Sell your vehicle',
  'id="vehicle-form"',
  'data-remove-vehicle',
  'Toyota Hilux 2019 diesel'
];

/**
 * Strings that only ever belong to the Electronic Discount Shop section.
 * A shop owner manages their shop from "My Shop": Open / Update / Add Product.
 * Removing a shop is an Admin/Owner moderation action, so `data-remove-shop` is
 * deliberately not part of this list — an owner must never see it.
 */
const SHOP_ONLY = [
  'Al Noor Electronics',
  'Samsung 55 inch TV',
  'My Shop',
  'Update Shop',
  'Add Product',
  'id="product-form"',
  'Call Shop'
];

function assertAbsent(html, strings, where) {
  for (const text of strings) {
    assert.ok(!html.includes(text), `${where} must not contain "${text}"`);
  }
}

function assertPresent(html, strings, where) {
  for (const text of strings) {
    assert.ok(html.includes(text), `${where} is missing "${text}"`);
  }
}

async function stubApi(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    const body = handler(String(url), init);
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    }
  };
}

/* 1. Every Mall button resolves to its own category ----------------------- */

assert.equal(mallCategory(new URLSearchParams('')), 'vehicles');
assert.equal(mallCategory(new URLSearchParams('tab=shops')), 'shops');
assert.equal(mallCategory(new URLSearchParams('shop=s1')), 'shop');
assert.equal(mallCategory(null), 'vehicles', 'a bare #/mall is the Vehicle section');
ok('each Mall button resolves to its own category');

/* 2. Vehicle page shows vehicles only ------------------------------------ */

const vehiclePage = mallPage({
  category: 'vehicles',
  vehicles: [vehicle],
  shops: [shop],
  products: [product],
  me,
  meta: { ride_booking_open: true, booking_mode: 'book_car' }
});

assert.match(vehiclePage.title, /Vehicles/);
assertPresent(vehiclePage.html, [...VEHICLE_ONLY, 'Book Your Car', '45000'], 'the Vehicle page');
assertAbsent(vehiclePage.html, SHOP_ONLY, 'the Vehicle page');
ok('the Vehicle page shows vehicle options, listings and forms only');

/* 3. Electronic Discount Shop page shows shops and products only --------- */

const shopsPage = mallPage({
  category: 'shops',
  vehicles: [vehicle],
  shops: [shop],
  products: [product],
  me,
  meta: { ride_booking_open: true, booking_mode: 'book_car' }
});

assert.match(shopsPage.title, /Electronic Discount Shop/);
assertPresent(
  shopsPage.html,
  [...SHOP_ONLY, 'DISCOUNT', 'Open Shop', 'Olaya', '1 Product', '2200'],
  'the shop page'
);
assertAbsent(shopsPage.html, VEHICLE_ONLY, 'the shop page');
assertAbsent(shopsPage.html, ['Book Your Car'], 'the shop page');
ok('the Electronic Discount Shop page shows shops and products only');

/* 4. One shop stays inside its own category ------------------------------ */

const shopPage = mallPage({
  category: 'shop',
  vehicles: [vehicle],
  shops: [shop],
  products: [product],
  shop,
  me,
  meta: { ride_booking_open: true, booking_mode: 'book_car' }
});

assertPresent(
  shopPage.html,
  ['Samsung 55 inch TV', 'id="product-form"', 'href="#/mall?tab=shops"', 'Update Shop', 'Add Product'],
  'the shop page'
);
assertAbsent(shopPage.html, VEHICLE_ONLY, 'the shop page');
assertAbsent(shopPage.html, ['Book Your Car'], 'the shop page');
assert.ok(
  !shopPage.html.includes('data-remove-shop'),
  'a shop owner must never see Remove Shop — Update Shop replaces it'
);
ok('a single shop keeps the electronic content and a back link to its category');

/* 4b. Shop management permissions ---------------------------------------- */

const visitor = { id: 'w9', role: 'worker', full_name: 'Visitor Worker', phone: '0500000009' };
const visitorPage = mallPage({
  category: 'shop',
  shops: [shop],
  products: [product],
  shop,
  me: visitor
});
assertPresent(visitorPage.html, ['Samsung 55 inch TV', 'Call Shop'], 'a visitor shop page');
assert.ok(
  !visitorPage.html.includes('id="product-form"') &&
    !visitorPage.html.includes('Update Shop') &&
    !visitorPage.html.includes('data-remove-shop'),
  'a visitor can browse and call, but cannot edit, add products or remove the shop'
);

const adminUser = { id: 'a1', role: 'admin', full_name: 'Admin User' };
const adminPage = mallPage({
  category: 'shop',
  shops: [shop],
  products: [product],
  shop,
  me: adminUser
});
assertPresent(adminPage.html, ['data-remove-shop'], 'the admin shop page');

const workerMall = mallPage({ category: 'shops', shops: [shop], products: [product], me: visitor });
assertPresent(
  workerMall.html,
  ['Create your shop', 'id="shop-form"', 'Other shops', 'Call Shop'],
  'the Worker Mall page'
);
assert.ok(
  !workerMall.html.includes('Update Shop') && !workerMall.html.includes('data-remove-shop'),
  'a worker without a shop only gets the create option'
);
ok('shop editing is limited to its owner while only Admin and Owner can remove a shop');

/* 5. A stale shop link returns to the electronics category --------------- */

const missingShop = mallPage({ category: 'shop', shop: null, me, meta: {} });
assert.ok(missingShop.html.includes('href="#/mall?tab=shops"'), 'a stale link must offer the way back');
assertAbsent(missingShop.html, [...VEHICLE_ONLY, ...SHOP_ONLY], 'a missing shop page');
ok('a stale shop link returns the user to the correct Mall category');

/* 6. Book Your Car follows the existing owner settings ------------------- */

const closed = mallPage({
  category: 'vehicles',
  me,
  meta: { ride_booking_open: false, booking_mode: 'book_car' }
});
const special = mallPage({
  category: 'vehicles',
  me,
  meta: { ride_booking_open: true, booking_mode: 'special_services' }
});
assert.ok(!closed.html.includes('Book Your Car'), 'Book Your Car must be hidden while ride booking is closed');
assert.ok(!special.html.includes('Book Your Car'), 'Book Your Car must be hidden under Special Feature');
assert.ok(closed.html.includes('Sell Your Car'), 'the rest of the Vehicle section keeps working');
ok('Book Your Car follows the existing ride booking and button settings');

/* 7. mallView only fetches the selected category ------------------------- */

const vehiclesCalls = await (async () => {
  const stub = await stubApi(() => ({ vehicles: [vehicle] }));
  try {
    const view = await mallView({ query: new URLSearchParams(''), user: me, meta: {}, refresh() {} });
    assert.deepEqual(stub.calls, ['/api/mall/vehicles'], 'the Vehicle section must not fetch shops or products');
    assert.match(view.title, /Vehicles/);
    assertPresent(view.html, ['Toyota Hilux 2019 diesel'], 'the Vehicle section');
    assertAbsent(view.html, SHOP_ONLY, 'the Vehicle section');
    return stub.calls;
  } finally {
    stub.restore();
  }
})();
assert.deepEqual(vehiclesCalls, ['/api/mall/vehicles']);
ok('opening the Vehicle section fetches and renders vehicles only');

const shopsStub = await stubApi(() => ({ shops: [shop], products: [product], vehicles: [vehicle] }));
let shopsView;
try {
  shopsView = await mallView({
    query: new URLSearchParams('tab=shops'),
    user: me,
    meta: {},
    refresh() {}
  });
  assert.deepEqual(
    shopsStub.calls.sort(),
    ['/api/mall/products', '/api/mall/shops'],
    'the shop section must not fetch vehicles'
  );
  assert.match(shopsView.title, /Electronic Discount Shop/);
  assertPresent(shopsView.html, SHOP_ONLY, 'the shop section');
  assertAbsent(shopsView.html, VEHICLE_ONLY, 'the shop section');
} finally {
  shopsStub.restore();
}
ok('opening Electronic Discount Shop fetches and renders shops and products only');

/* 8. Repeated switching never mixes the categories ----------------------- */

for (const category of ['vehicles', 'shops', 'vehicles', 'shops']) {
  const page = mallPage({
    category,
    vehicles: [vehicle],
    shops: [shop],
    products: [product],
    me,
    meta: { ride_booking_open: true, booking_mode: 'book_car' }
  });
  if (category === 'vehicles') {
    assertPresent(page.html, VEHICLE_ONLY, 'the Vehicle section after switching');
    assertAbsent(page.html, SHOP_ONLY, 'the Vehicle section after switching');
  } else {
    assertPresent(page.html, SHOP_ONLY, 'the shop section after switching');
    assertAbsent(page.html, VEHICLE_ONLY, 'the shop section after switching');
  }
}
ok('switching repeatedly between the two sections never mixes them');

/* 9. Refreshing a section shows the same category content ---------------- */

const refreshStub = await stubApi(() => ({ shops: [shop], products: [product] }));
try {
  const first = await mallView({
    query: new URLSearchParams('tab=shops'),
    user: me,
    meta: {},
    refresh() {}
  });
  const second = await mallView({
    query: new URLSearchParams('tab=shops'),
    user: me,
    meta: {},
    refresh() {}
  });
  assert.equal(first.html, second.html, 'a refresh must render the same category');
  assert.match(second.title, /Electronic Discount Shop/);
  assertAbsent(second.html, VEHICLE_ONLY, 'the refreshed shop section');
} finally {
  refreshStub.restore();
}
ok('refreshing a section keeps showing that same category');

/* 10. Open Shop navigation contract ---------------------------------------
   Every shop link points at #/mall?shop=<id>. A hash link never fires a page
   load event, so this contract is pinned here instead of with a browser URL
   assertion that waits for a "load" navigation. */

const navMall = mallPage({ category: 'shops', shops: [shop], products: [product], me });
assert.ok(
  navMall.html.includes(`href="#/mall?shop=${shop.id}"`),
  'My Shop must link to its own shop route'
);
assert.equal(
  mallCategory(new URLSearchParams(`shop=${shop.id}`)),
  'shop',
  'the Open Shop link must resolve to the single-shop route'
);
const openedShop = mallPage({
  category: 'shop',
  shops: [shop],
  products: [product],
  shop,
  me
});
assertPresent(
  openedShop.html,
  ['Samsung 55 inch TV', 'href="#/mall?tab=shops"'],
  'the shop page opened from an Open Shop link'
);
assertAbsent(openedShop.html, VEHICLE_ONLY, 'the shop page opened from an Open Shop link');
ok('Open Shop links resolve to the shop route and render that shop only');

console.log(`\nWORKBRIDGE mall category test\n\n  ${passed} checks passed\n`);
