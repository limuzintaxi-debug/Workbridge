/**
 * WORKBRIDGE MALL — shop photos and discount section test.
 *
 * Pins the three requested changes:
 *   1. My Shop shows the latest uploaded DISCOUNTED product picture.
 *   2. The Discount section lists other shops' discounted products with the
 *      uploaded picture and the labelled Original / Discount prices, and is
 *      never blank while discounted products exist.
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

// 2. Discount section: other shops' discounted products, picture and labels.
assert.ok(discountPart.includes('Swiss Rick Watch'), 'discount section lists the other shop product');
assert.ok(discountPart.includes('Seiko'), 'discount section shows the shop/brand line');
assert.ok(discountPart.includes('Available'), 'discount section shows availability');
assert.ok(discountPart.includes('Original Price: 900'), 'discount section shows the original price');
assert.ok(discountPart.includes('Discount Price: 150'), 'discount section shows the discount price');
assert.ok(discountPart.includes(`src="${PHOTO}"`), 'discount section shows the uploaded picture');
assert.ok(
  !discountPart.includes('My Discounted Buds'),
  "discount section shows other shops' products, not the viewer's own"
);
ok("Discount section shows other shops' discounted products with picture and prices");

// 3. Never blank while discounted products exist (no other shop has any product).
const ownOnly = shopsPage({
  shops: [myShop],
  products: products.filter((product) => product.shop_id === 's1'),
  me
});
const ownDiscountPart = ownOnly.split('aria-label="Discount products"')[1] || '';
assert.ok(
  ownDiscountPart.includes('My Discounted Buds'),
  'discount section still shows discounted products when no other shop has one'
);
assert.ok(!ownDiscountPart.includes('No products listed yet'), 'discount section is not left empty');
ok('Discount section is never blank while discounted products exist');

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
