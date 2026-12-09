/**
 * WORKBRIDGE MALL — shop photos and discount section test.
 *
 * Pins the requested changes:
 *   1. My Shop shows the latest uploaded DISCOUNTED product picture.
 *   2. The Discount box is ONE box: every shop with a discount is stacked
 *      downwards inside it with its complete details (name, address, phone),
 *      its last discounted product name, price and picture, and the Upload
 *      Picture button with its gallery/camera form inside the same box.
 *   3. The product form offers a gallery picker and a camera capture input.
 *
 * Run: node scripts/mall-shop-photos.test.js
 */
import assert from 'node:assert/strict';
import { shopsPage, addProductForm } from '../public/views/mall-shops.js';

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`  ok   ${name}`);
}

const PHOTO = 'data:image/jpeg;base64,AAAA';
const me = { id: 'u1', role: 'business', full_name: 'Shop Owner', phone: '0500000000' };

const myShop = { id: 's1', owner_id: 'u1', name: 'My Electronics', address: 'Riyadh', product_count: 2 };
const otherShop = {
  id: 's2',
  owner_id: 'u2',
  name: 'Seiko',
  address: 'Jeddah',
  phone: '0501111111',
  product_count: 1
};

// The API returns products newest first.
const products = [
  {
    id: 'p1',
    shop_id: 's1',
    owner_id: 'u1',
    title: 'Plain Cable',
    details: 'Charging cable',
    original_price: 20,
    discounted_price: 0,
    discount: false,
    image: null,
    status: 'published',
    created_at: '2026-01-03T10:00:00.000Z'
  },
  {
    id: 'p2',
    shop_id: 's1',
    owner_id: 'u1',
    title: 'My Discounted Buds',
    details: 'Wireless earbuds',
    original_price: 400,
    discounted_price: 250,
    discount: true,
    image: PHOTO,
    status: 'published',
    created_at: '2026-01-02T10:00:00.000Z'
  },
  {
    id: 'p3',
    shop_id: 's2',
    owner_id: 'u2',
    title: 'Swiss Rick Watch',
    details: 'Automatic watch',
    original_price: 900,
    discounted_price: 150,
    discount: true,
    image: PHOTO,
    status: 'published',
    created_at: '2026-01-01T10:00:00.000Z'
  }
];

const html = shopsPage({ shops: [myShop, otherShop], products, me, isAdmin: false });
const myShopPart = html.split('aria-label="Other shops"')[0];
const discountPart = html.split('aria-label="Discount products"')[1] || '';

// 1. My Shop shows the latest uploaded discounted product picture.
assert.ok(myShopPart.includes('my-shop-latest'), 'My Shop shows the latest product block');
assert.ok(myShopPart.includes('My Discounted Buds'), 'My Shop shows the latest discounted product');
assert.ok(!myShopPart.includes('Plain Cable'), 'My Shop ignores a newer product that is not discounted');
assert.ok(myShopPart.includes(`src="${PHOTO}"`), 'My Shop shows the uploaded picture');
ok('My Shop shows the latest uploaded discounted product picture');

// 2. Discount box: the COMPLETE shop plus its last product name and price.
assert.ok(/class="[^"]*shop-card[^"]*discount-shop[^"]*"/.test(discountPart), 'discount box renders a shop card');
assert.ok(discountPart.includes('data-shop="s2"'), 'the shop card carries the shop identity');
assert.ok(discountPart.includes('>Seiko</a>'), 'discount box shows the full shop name');
assert.ok(discountPart.includes('Jeddah'), 'discount box shows the shop address');
assert.ok(discountPart.includes('tel:0501111111'), 'discount box shows the shop phone so the buyer can call');
assert.ok(discountPart.includes('Open Shop'), 'the full shop can be opened from the discount box');
assert.ok(discountPart.includes('Swiss Rick Watch'), 'discount box shows the last product name');
assert.ok(discountPart.includes('Original Price: 900'), 'discount box shows the original price');
assert.ok(discountPart.includes('Discount Price: 150'), 'discount box shows the discount price');
assert.ok(discountPart.includes(`src="${PHOTO}"`), 'discount box shows the last product picture');
ok('Discount box shows the full shop with its last product name, price and picture');

// 2b. One Discount box: every discount shop is stacked downwards inside it, the
// viewer's own shop first, and the upload controls live inside that same box.
assert.ok(/class="discount-box"/.test(discountPart), 'the discount shops share one box');
const cardsInBox = (discountPart.match(/class="[^"]*discount-shop[^"]*"/g) || []).length;
assert.equal(cardsInBox, 2, 'both shops with a discount are inside the same box');
assert.ok(
  discountPart.indexOf('data-shop="s1"') < discountPart.indexOf('data-shop="s2"'),
  'my own shop is stacked first and the other shop follows below it'
);
assert.ok(
  /data-add-product="s1"[^>]*>Upload Picture</.test(discountPart),
  'the Upload Picture button sits inside the discount box'
);
assert.ok(
  /data-product-slot[\s\S]*id="product-form"/.test(discountPart),
  'the upload form opens inside the same box'
);
assert.ok(
  /id="product-photo"[\s\S]*capture="environment"/.test(discountPart),
  'the upload form keeps the gallery picker and the camera inside the box'
);
assert.ok(
  !discountPart.includes('data-add-product="s2"'),
  "another owner's shop shows no upload button"
);
ok('The Discount box stacks every shop downwards with the upload button inside it');

// 3. Never blank while discounted products exist (no other shop has any product).
const ownOnly = shopsPage({
  shops: [myShop],
  products: products.filter((product) => product.shop_id === 's1'),
  me
});
const ownDiscountPart = ownOnly.split('aria-label="Discount products"')[1] || '';
assert.ok(ownDiscountPart.includes('>My Electronics</a>'), 'the full shop still shows when no other shop has one');
assert.ok(ownDiscountPart.includes('My Discounted Buds'), 'its last product name is shown');
assert.ok(ownDiscountPart.includes('Discount Price: 250'), 'its last product price is shown');
assert.ok(!ownDiscountPart.includes('No discounted products yet'), 'discount box is not left empty');
ok('Discount box is never blank while discounted products exist');

// 3b. A discounted product whose shop is not in the list still gets a card,
// using the shop name stored on its own row.
const orphan = shopsPage({
  shops: [myShop],
  products: [{ ...products[2], shop_name: 'Seiko' }],
  me
});
const orphanPart = orphan.split('aria-label="Discount products"')[1] || '';
assert.ok(orphanPart.includes('Swiss Rick Watch'), 'an unlisted shop product is still listed');
assert.ok(orphanPart.includes('Seiko'), 'its shop name is resolved from the product row');
ok('A discounted product with no shop row still appears in the discount box');

// 4. Product form: gallery picker plus camera capture, with preview.
const form = addProductForm('s1');
assert.ok(
  /id="product-photo"[^>]*type="file"[^>]*accept="image\/\*"/.test(form),
  'gallery picker input accepts images'
);
assert.ok(
  /id="product-camera"[^>]*type="file"[^>]*accept="image\/\*"[^>]*capture="environment"/.test(form),
  'camera input captures a photo directly'
);
assert.ok(form.includes('id="product-preview"'), 'the chosen photo is previewed before saving');
ok('Product form offers a gallery picker and a camera capture input');

console.log(`\n${passed} mall shop photo checks passed\n`);
