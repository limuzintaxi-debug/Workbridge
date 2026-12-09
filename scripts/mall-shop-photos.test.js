/**
 * WORKBRIDGE MALL — one box per shop.
 *
 * Pins the requested behaviour:
 *   1. Each shop is rendered ONCE. The separate "My Shop" shop card and the
 *      "Other shops" copy are gone, so the first shop box is not duplicated.
 *   2. All shops are stacked downwards in one list: the viewer's own shop
 *      first, the next shop directly below it in the same box style.
 *   3. Every box keeps the same details plus the last product picture.
 *   4. The owner's Upload Picture / Update Shop controls sit inside that box,
 *      with the gallery picker and camera capture inside the same form.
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

const myShop = {
  id: 's1',
  owner_id: 'u1',
  name: 'My Electronics',
  address: 'Riyadh',
  product_count: 2
};
const otherShop = {
  id: 's2',
  owner_id: 'u2',
  name: 'Seiko',
  address: 'Jeddah',
  phone: '0501111111',
  product_count: 1
};

// Newest first: p1 is newer but NOT discounted, so the discounted p2 stays the
// last product picture of my shop.
const products = [
  {
    id: 'p1',
    shop_id: 's1',
    title: 'Plain Cable',
    discount: false,
    price: 20,
    original_price: 20,
    discounted_price: 20,
    status: 'published',
    image: null,
    created_at: '2026-01-03'
  },
  {
    id: 'p2',
    shop_id: 's1',
    title: 'My Discounted Buds',
    discount: true,
    price: 250,
    original_price: 400,
    discounted_price: 250,
    status: 'published',
    image: PHOTO,
    created_at: '2026-01-02'
  },
  {
    id: 'p3',
    shop_id: 's2',
    title: 'Swiss Rick Watch',
    discount: true,
    price: 150,
    original_price: 900,
    discounted_price: 150,
    status: 'published',
    image: PHOTO,
    created_at: '2026-01-01'
  }
];

const countOf = (haystack, needle) => haystack.split(needle).length - 1;
// The nav also carries aria-label="Shops", so scope to the shops section itself.
const sectionPart = (page) =>
  page.split('<section class="mall-section" aria-label="Shops">')[1] || '';

const html = shopsPage({ shops: [myShop, otherShop], products, me, isAdmin: false });
const stackPart = sectionPart(html);

// 1. One box per shop — the duplicate first shop box is removed.
assert.equal(countOf(html, 'data-shop="s1"'), 1, 'my shop is rendered exactly once');
assert.equal(countOf(html, 'data-shop="s2"'), 1, 'the other shop is rendered exactly once');
assert.ok(!html.includes('id="my-shop"'), 'the separate My Shop shop box is gone');
assert.ok(!html.includes('aria-label="Other shops"'), 'the duplicate Other shops list is gone');
assert.ok(!html.includes('aria-label="Discount products"'), 'the separate Discount products list is gone');
ok('each shop is rendered in one box only');

// 2. Stacked downwards: mine first, the next shop below it.
assert.ok(/class="shop-stack"/.test(stackPart), 'the shops share one stacked list');
assert.equal(countOf(stackPart, 'card shop-card shop-box'), 2, 'both shops are boxes in that list');
assert.ok(
  stackPart.indexOf('data-shop="s1"') < stackPart.indexOf('data-shop="s2"'),
  'my box comes first and the next shop follows below it'
);
ok('all shops are stacked downwards in the same list');

// 3. Same details plus the last product picture in every box.
assert.ok(stackPart.includes('>My Electronics</a>'), 'the box shows the shop name');
assert.ok(stackPart.includes('Riyadh'), 'the box shows the address');
assert.ok(/2 Product/.test(stackPart), 'the box shows the product count');
assert.ok(stackPart.includes('>Seiko</a>'), 'the next box shows its shop name');
assert.ok(stackPart.includes('tel:0501111111'), 'the next box shows a callable phone number');
assert.ok(stackPart.includes('Swiss Rick Watch'), 'the next box shows its last product name');
assert.ok(/Original Price: 900/.test(stackPart), 'the next box shows the original price');
assert.ok(/Discount Price: 150/.test(stackPart), 'the next box shows the discount price');
assert.ok(stackPart.includes(`src="${PHOTO}"`), 'the last product picture is shown');
assert.ok(stackPart.includes('My Discounted Buds'), 'my box shows my last product');
assert.ok(
  !stackPart.includes('Plain Cable'),
  'a newer non-discounted product does not replace the last product'
);
ok('each box keeps the shop details and its last product picture');

// 4. The owner controls sit inside my own box.
const myBox = stackPart.split('data-shop="s2"')[0];
assert.ok(
  /data-add-product="s1"[^>]*>Upload Picture</.test(myBox),
  'the Upload Picture button is inside my box'
);
assert.ok(/data-edit-shop="s1"[^>]*>Update Shop</.test(myBox), 'Update Shop is inside my box');
assert.ok(/data-product-slot[\s\S]*id="product-form"/.test(myBox), 'the upload form opens inside my box');
assert.ok(
  /id="product-photo"[\s\S]*capture="environment"/.test(myBox),
  'the gallery picker and camera are inside my box'
);
assert.ok(!stackPart.includes('data-add-product="s2"'), "another owner's box shows no upload button");
ok('the owner controls sit inside the same box as the shop');

// 5. A single shop still renders its one box.
const ownOnly = shopsPage({
  shops: [myShop],
  products: products.filter((product) => product.shop_id === 's1'),
  me
});
const ownStack = sectionPart(ownOnly);
assert.ok(ownStack.includes('>My Electronics</a>'), 'my only shop is still shown');
assert.ok(ownStack.includes('My Discounted Buds'), 'with its last product name');
assert.ok(/Discount Price: 250/.test(ownStack), 'with its last product price');
assert.ok(!ownStack.includes('No shops yet'), 'the list is not left empty');
ok('a single shop still renders its one box');

// 6. A discounted product whose shop is missing from the list still appears.
const orphan = shopsPage({
  shops: [myShop],
  products: [{ ...products[2], shop_name: 'Seiko' }],
  me
});
assert.ok(orphan.includes('Swiss Rick Watch'), 'an unlisted shop product is still listed');
assert.ok(orphan.includes('Seiko'), 'its shop name is resolved from the product row');
ok('a discounted product with no shop row still appears');

// 7. Product form: gallery picker plus camera capture, with preview.
const form = addProductForm('s1');
assert.ok(/id="product-photo"[^>]*type="file"/.test(form), 'the form has a gallery file input');
assert.ok(
  /id="product-camera"[^>]*capture="environment"/.test(form),
  'the form has a camera capture input'
);
assert.ok(/id="product-preview"/.test(form), 'the form previews the chosen photo');
assert.ok(/type="submit"/.test(form), 'the form can be submitted');
ok('the upload form offers a gallery picker and a camera capture');

// 8. The DISCOUNT label sits at the side of the picture, not over it.
assert.equal(
  countOf(stackPart, 'media-with-badge'),
  2,
  'each shop picture is wrapped so a label can sit beside it'
);
assert.ok(
  /<div class="product-media">[\s\S]*?<\/div>\s*<span class="discount-badge">DISCOUNT<\/span>/.test(
    stackPart
  ),
  'the DISCOUNT label follows the picture instead of covering it'
);
assert.ok(
  !/<div class="product-media">[^<]*<span class="discount-badge">/.test(stackPart),
  'no DISCOUNT label is rendered inside the picture box'
);
ok('the DISCOUNT label sits at the side of the picture');

console.log(`\n${passed} checks passed`);
