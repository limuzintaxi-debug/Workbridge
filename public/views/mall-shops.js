/**
 * WORKBRIDGE MALL — the Electronic Discount Shop side of the Mall.
 *
 * This module renders the shop pages only. The Vehicle section keeps its own
 * module and markup, so the two categories can never mix.
 *
 * Layout rules that matter here:
 *   - The owner's own shop is shown once, in "My Shop", with Open / Update /
 *     Add Product actions.
 *   - Every other shop is listed separately and can only be browsed.
 *   - Removing a shop is an Admin/Owner action; owners edit their shop instead.
 *     The server enforces that too (DELETE /mall/shops/:id).
 *   - Product photos are chosen from the device, previewed, then stored with
 *     the product row so they survive a refresh.
 */
import { api } from '../api.js';
import { esc, toast, busy } from '../ui.js';

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_SIDE = 1200;
const JPEG_QUALITY = 0.82;
// The API accepts data-URL strings up to 900k characters. Compress below that
// so a normal phone photo never fails after the user has already picked it.
const MAX_DATA_URL = 850 * 1000;

/* ------------------------------------------------------------------ helpers */

function currencyOf(product) {
  return product.currency || '';
}

function numberText(value) {
  // Keep the stored number exactly as it is: the existing price logic and the
  // existing tests both depend on the raw value, not a localised format.
  return String(value);
}

function productCount(shop) {
  const count = Number(shop && shop.product_count) || 0;
  return `${count} Product${count === 1 ? '' : 's'}`;
}

function homeHref(me) {
  if (!me) return '#/';
  if (me.role === 'owner') return '#/owner';
  if (me.role === 'admin') return '#/admin';
  if (me.role === 'business') return '#/business';
  if (me.role === 'worker') return '#/worker';
  return '#/';
}

export function signInPrompt(text) {
  return `<div class="card signin-prompt"><p class="muted" style="margin:0">${esc(
    text
  )}</p><div class="btn-row"><a class="btn btn-navy btn-sm" href="#/worker/signin">Worker sign in</a><a class="btn btn-ghost btn-sm" href="#/business/signin">Business sign in</a></div></div>`;
}

/** Original price struck through, current price highlighted. */
export function priceBlock(product) {
  const currency = currencyOf(product);
  const original = Number(product.original_price) || 0;
  const current = Number(product.discounted_price) || 0;
  const isDiscount = Boolean(product.discount) && current > 0 && original > current;

  if (isDiscount) {
    return `<p class="price-block" data-price="discount">
      <span class="price-old" aria-label="Original price">${esc(numberText(original))} ${esc(
        currency
      )}</span>
      <span class="price-now" aria-label="Current price">${esc(numberText(current))} ${esc(
        currency
      )}</span>
    </p>`;
  }
  if (current > 0) {
    return `<p class="price-block"><span class="price-now">${esc(numberText(current))} ${esc(
      currency
    )}</span></p>`;
  }
  if (original > 0) {
    return `<p class="price-block"><span class="price-now">${esc(numberText(original))} ${esc(
      currency
    )}</span></p>`;
  }
  return '<p class="price-block"><span class="muted">Price on request</span></p>';
}

/** One product card: photo, name, DISCOUNT label, prices, shop actions. */
export function productCard(
  product,
  { me = null, isAdmin = false, phone = '', showShop = false, showFacts = false } = {}
) {
  const isMine = Boolean(me) && (product.owner_id === me.id || isAdmin);
  const callable = String(phone || '').trim();
  return `<article class="product-card" data-product="${esc(product.id)}">
    <div class="product-media">
      ${
        product.image
          ? `<img src="${esc(product.image)}" alt="${esc(product.title || 'Product')}" loading="lazy" />`
          : '<div class="product-media-empty">No photo</div>'
      }
      ${product.discount ? '<span class="discount-badge">DISCOUNT</span>' : ''}
    </div>
    <div class="product-body">
      <h3 class="product-title">${esc(product.title || 'Product')}</h3>
      ${
        showShop && product.shop_name
          ? `<p class="product-shop muted">${esc(product.shop_name)}</p>`
          : ''
      }
      ${product.details ? `<p class="product-details">${esc(product.details)}</p>` : ''}
      ${
        showFacts
          ? `<ul class="discount-facts">
        <li>${product.status && product.status !== 'published' ? 'Unavailable' : 'Available'}</li>
        <li>Original Price: ${esc(numberText(Number(product.original_price) || 0))}</li>
        <li>Discount Price: ${esc(numberText(Number(product.discounted_price) || 0))}</li>
      </ul>`
          : ''
      }
      ${priceBlock(product)}
      <div class="btn-row product-actions">
        ${
          callable
            ? `<a class="btn btn-navy btn-sm" href="tel:${esc(callable)}">Call Shop</a>`
            : ''
        }
        ${
          product.shop_id
            ? `<a class="btn btn-ghost btn-sm" href="#/mall?shop=${esc(product.shop_id)}">Open Shop</a>`
            : ''
        }
        ${
          isMine
            ? `<button type="button" class="btn btn-ghost btn-sm" data-remove-product="${esc(
                product.id
              )}">Remove</button>`
            : ''
        }
      </div>
    </div>
  </article>`;
}

export function productGrid(products, options = {}) {
  if (!products.length) {
    return `<div class="empty">${
      options.showShop ? 'No products listed yet.' : 'No products in this shop yet.'
    }</div>`;
  }
  return `<div class="product-grid">${products
    .map((product) => productCard(product, options))
    .join('')}</div>`;
}

/** Side navigation of every available shop (chips on small screens). */
export function shopNav(shops, activeId = null) {
  const item = (shop) => `<a class="shop-nav-item${
    shop.id === activeId ? ' is-active' : ''
  }" href="#/mall?shop=${esc(shop.id)}"${
    shop.id === activeId ? ' aria-current="page"' : ''
  }>
      <span class="shop-nav-name">${esc(shop.name)}</span>
      <span class="shop-nav-count">${Number(shop.product_count) || 0}</span>
    </a>`;
  return `<nav class="shop-nav" aria-label="Shops">
    <a class="shop-nav-item${activeId ? '' : ' is-active'}" href="#/mall?tab=shops">All shops</a>
    ${shops.map(item).join('')}
  </nav>`;
}

/* -------------------------------------------------------------------- forms */

export function createShopForm(me) {
  return `<details class="shop-create" id="shop-create">
    <summary class="btn btn-navy shop-create-toggle">Create your shop</summary>
    <form id="shop-form" class="card shop-form">
      <h3 style="margin-top:0">Create your shop</h3>
      <div class="field"><label for="shop-name">Shop name</label><input id="shop-name" name="name" required /></div>
      <div class="field"><label for="shop-phone">Phone number</label><input id="shop-phone" name="phone" inputmode="tel" value="${esc(
        (me && me.phone) || ''
      )}" /></div>
      <div class="field"><label for="shop-address">Short address</label><input id="shop-address" name="address" placeholder="e.g. Riyadh Gallery" /></div>
      <div class="field"><label for="shop-description">Short description (optional)</label><input id="shop-description" name="description" /></div>
      <button type="submit" class="btn btn-navy">Create shop</button>
    </form>
  </details>`;
}

export function updateShopForm(shop) {
  return `<form id="shop-edit-form" class="card shop-form" data-shop-id="${esc(shop.id)}">
    <h3 style="margin-top:0">Update shop</h3>
    <div class="field"><label for="shop-edit-name">Shop name</label><input id="shop-edit-name" name="name" value="${esc(
      shop.name || ''
    )}" required /></div>
    <div class="field"><label for="shop-edit-phone">Phone number</label><input id="shop-edit-phone" name="phone" inputmode="tel" value="${esc(
      shop.phone || ''
    )}" /></div>
    <div class="field"><label for="shop-edit-address">Short address</label><input id="shop-edit-address" name="address" value="${esc(
      shop.address || ''
    )}" /></div>
    <div class="field"><label for="shop-edit-description">Short description</label><input id="shop-edit-description" name="description" value="${esc(
      shop.description || ''
    )}" /></div>
    <div class="btn-row">
      <button type="submit" class="btn btn-navy">Save changes</button>
      <button type="button" class="btn btn-ghost" data-cancel-shop-edit>Cancel</button>
    </div>
  </form>`;
}

/**
 * The upload-picture controls, kept in one place so every Add Product form
 * (My Shop, the shop page and the Discount box) offers the same gallery picker,
 * camera capture and preview.
 */
function imagePickerFields() {
  return `<div class="field">
      <label for="product-photo">Product image — from your gallery</label>
      <input id="product-photo" name="image" type="file" accept="image/*" class="file-input" />
      <label for="product-camera" style="display:block;margin-top:10px">Product image — take a photo</label>
      <input id="product-camera" name="image_camera" type="file" accept="image/*" capture="environment" class="file-input" />
      <p class="muted file-hint">Choose a photo from your gallery or take one with your camera.</p>
      <div class="image-preview" id="product-preview" hidden><img alt="Selected product image preview" /></div>
    </div>`;
}

export function addProductForm(shopId) {
  return `<form id="product-form" class="card shop-form" data-shop-id="${esc(shopId)}">
    <h3 style="margin-top:0">Add a product</h3>
    <div class="field"><label for="product-title">Product name</label><input id="product-title" name="title" required /></div>
    <div class="field">
      <label for="product-details">Product description</label>
      <textarea id="product-details" name="details" rows="3" required placeholder="Describe the product."></textarea>
    </div>
    ${imagePickerFields()}
    <div class="split">
      <div class="field"><label for="product-original">Original price</label><input id="product-original" name="original_price" type="number" min="0" step="0.01" /></div>
      <div class="field"><label for="product-discount">Discount (%)</label><input id="product-discount" name="discount_percent" type="number" min="0" max="100" step="1" /></div>
      <div class="field"><label for="product-discounted">Available / current discounted price</label><input id="product-discounted" name="discounted_price" type="number" min="0" step="0.01" /></div>
    </div>
    <p class="muted" id="product-price-hint" hidden></p>
    <div class="btn-row">
      <button type="submit" class="btn btn-navy">Add product</button>
      <button type="button" class="btn btn-ghost" data-cancel-product>Cancel</button>
    </div>
  </form>`;
}

/* ------------------------------------------------------------------- cards */

/**
 * The owner's own shop: name, location, product count, the latest uploaded
 * discounted product photo and the three actions.
 */
export function myShopCard(shop, { latest = null } = {}) {
  return `<article class="card my-shop" id="my-shop" data-shop="${esc(shop.id)}">
    <div class="shop-head">
      <div>
        <h3 class="shop-name">${esc(shop.name)}</h3>
        <p class="muted shop-meta">${esc(shop.address || 'Location not given')}</p>
        <p class="muted shop-meta">${productCount(shop)}</p>
      </div>
      <span class="pill ok">My Shop</span>
    </div>
    ${
      latest
        ? `<div class="my-shop-latest">
      <div class="product-media">
        ${
          latest.image
            ? `<img src="${esc(latest.image)}" alt="${esc(
                latest.title || 'Latest product'
              )}" loading="lazy" />`
            : '<div class="product-media-empty">No photo</div>'
        }
        ${latest.discount ? '<span class="discount-badge">DISCOUNT</span>' : ''}
      </div>
      <div class="product-body">
        <p class="muted shop-meta" style="margin:0">Latest discounted product</p>
        <p class="product-title" style="margin:2px 0 0">${esc(latest.title || 'Product')}</p>
        ${priceBlock(latest)}
      </div>
    </div>`
        : ''
    }
    <div class="btn-row">
      <a class="btn btn-navy btn-sm" href="#/mall?shop=${esc(shop.id)}">Open Shop</a>
      <button type="button" class="btn btn-ghost btn-sm" data-edit-shop="${esc(
        shop.id
      )}">Update Shop</button>
      <button type="button" class="btn btn-ghost btn-sm" data-add-product="${esc(
        shop.id
      )}">Add Product</button>
    </div>
    <div class="shop-slot" data-shop-edit-slot hidden>${updateShopForm(shop)}</div>
    <div class="shop-slot" data-product-slot hidden>${addProductForm(shop.id)}</div>
  </article>`;
}

/** Another owner's shop — browse and call only. */
export function shopCard(shop, { me = null, isAdmin = false } = {}) {
  const canDelete = isAdmin || (me && me.role === 'owner');
  return `<article class="card shop-card" data-shop="${esc(shop.id)}">
    <div class="shop-head">
      <div>
        <h3 class="shop-name"><a href="#/mall?shop=${esc(shop.id)}">${esc(shop.name)}</a></h3>
        <p class="muted shop-meta">${esc(shop.address || 'Location not given')}</p>
        <p class="muted shop-meta">${productCount(shop)}</p>
      </div>
    </div>
    <div class="btn-row">
      ${
        shop.phone
          ? `<a class="btn btn-navy btn-sm" href="tel:${esc(shop.phone)}">Call Shop</a>`
          : ''
      }
      <a class="btn btn-ghost btn-sm" href="#/mall?shop=${esc(shop.id)}">Open Shop</a>
      ${
        canDelete
          ? `<button type="button" class="btn btn-danger btn-sm" data-remove-shop="${esc(
              shop.id
            )}">Remove Shop</button>`
          : ''
      }
    </div>
  </article>`;
}

/* ------------------------------------------------------------------- pages */

/**
 * A complete shop inside the Discount box: the shop's own details plus its
 * last discounted product picture, name and price.
 */
export function discountShopCard(shop, { latest = null, me = null, isAdmin = false } = {}) {
  const canDelete = isAdmin || (me && me.role === 'owner');
  const canUpload = Boolean(me) && (shop.owner_id === me.id || isAdmin);
  return `<article class="card shop-card discount-shop" data-shop="${esc(shop.id)}">
    <div class="shop-head">
      <div>
        <h3 class="shop-name"><a href="#/mall?shop=${esc(shop.id)}">${esc(shop.name)}</a></h3>
        <p class="muted shop-meta">${esc(shop.address || 'Location not given')}</p>
        <p class="muted shop-meta">${productCount(shop)}</p>
      </div>
      <span class="discount-badge is-static">DISCOUNT</span>
    </div>
    ${
      shop.phone
        ? `<p class="shop-meta shop-phone">Phone: <a href="tel:${esc(shop.phone)}">${esc(
            shop.phone
          )}</a></p>`
        : ''
    }
    ${shop.description ? `<p class="muted shop-meta">${esc(shop.description)}</p>` : ''}
    ${
      latest
        ? `<div class="discount-latest">
      <div class="product-media">
        ${
          latest.image
            ? `<img src="${esc(latest.image)}" alt="${esc(
                latest.title || 'Last product'
              )}" loading="lazy" />`
            : '<div class="product-media-empty">No photo</div>'
        }
      </div>
      <div class="product-body">
        <p class="muted shop-meta" style="margin:0">Last product</p>
        <p class="product-title" style="margin:2px 0 0">${esc(latest.title || 'Product')}</p>
        <ul class="discount-facts">
          <li>${latest.status && latest.status !== 'published' ? 'Unavailable' : 'Available'}</li>
          <li>Original Price: ${esc(numberText(Number(latest.original_price) || 0))}</li>
          <li>Discount Price: ${esc(numberText(Number(latest.discounted_price) || 0))}</li>
        </ul>
        ${priceBlock(latest)}
      </div>
    </div>`
        : ''
    }
    <div class="btn-row">
      ${
        shop.phone
          ? `<a class="btn btn-navy btn-sm" href="tel:${esc(shop.phone)}">Call Shop</a>`
          : ''
      }
      <a class="btn btn-ghost btn-sm" href="#/mall?shop=${esc(shop.id)}">Open Shop</a>
      ${
        canUpload
          ? `<button type="button" class="btn btn-navy btn-sm" data-add-product="${esc(
              shop.id
            )}">Upload Picture</button>`
          : ''
      }
      ${
        canDelete
          ? `<button type="button" class="btn btn-danger btn-sm" data-remove-shop="${esc(
              shop.id
            )}">Remove Shop</button>`
          : ''
      }
    </div>
    ${
      canUpload
        ? `<div class="shop-slot" data-product-slot hidden>${addProductForm(shop.id)}</div>`
        : ''
    }
  </article>`;
}

export function shopsPage({ shops = [], products = [], me = null, isAdmin = false, tabBar = '' } = {}) {
  const myShop = me ? shops.find((shop) => shop.owner_id === me.id) || null : null;
  const otherShops = myShop ? shops.filter((shop) => shop.id !== myShop.id) : shops;
  const phoneFor = (product) => {
    const match = shops.find((item) => item.id === product.shop_id);
    return match ? match.phone || '' : '';
  };

  // Products arrive newest first, so the first discounted product that has a
  // photo is the latest uploaded discount picture of this shop.
  const myProducts = myShop ? products.filter((product) => product.shop_id === myShop.id) : [];
  const latestDiscount =
    myProducts.find((product) => product.discount && product.image) ||
    myProducts.find((product) => product.discount) ||
    null;

  // The Discount box shows the COMPLETE shop that published a discount — its
  // name, address, phone and product count — with that shop's last discounted
  // product picture, name and price.
  const discounted = products
    .filter((product) => product.discount)
    .map((product) => ({
      // Older rows may not carry the shop name, so resolve it from the shop list.
      ...product,
      shop_name:
        product.shop_name || (shops.find((shop) => shop.id === product.shop_id) || {}).name || ''
    }));

  // Products arrive newest first, so the first discounted product with a photo
  // is the shop's last uploaded discount picture.
  const latestDiscountOf = (shopId) =>
    discounted.find((product) => product.shop_id === shopId && product.image) ||
    discounted.find((product) => product.shop_id === shopId) ||
    null;

  const knownShopIds = new Set(shops.map((shop) => shop.id));
  const discountedShopIds = new Set(discounted.map((product) => product.shop_id));
  const otherDiscountShops = otherShops.filter((shop) => discountedShopIds.has(shop.id));
  // The owner's own shop comes first, so its Upload Picture button is always
  // available inside the box, then every other shop with a discount. Every card
  // is stacked below the previous one inside the same box.
  const myDiscountShop = myShop && discountedShopIds.has(myShop.id) ? [myShop] : [];
  const discountShops = [...myDiscountShop, ...otherDiscountShops];
  // A discounted product whose shop is not in the list still gets a card.
  const discountOrphans = discounted.filter((product) => !knownShopIds.has(product.shop_id));

  const myShopSection = myShop
    ? `<section class="mall-section" aria-label="My Shop">
        <h2 class="mall-h2">My Shop</h2>
        ${myShopCard(myShop, { latest: latestDiscount })}
      </section>`
    : `<section class="mall-section" aria-label="My Shop">
        <h2 class="mall-h2">My Shop</h2>
        ${
          me
            ? createShopForm(me)
            : signInPrompt('Sign in as a worker or business to open a shop or publish a product.')
        }
      </section>`;

  return `<div class="container">
    <div class="section-head">
      <div>
        <h1>WORKBRIDGE MALL</h1>
        <p class="muted" style="margin:0">Electronic shops and their discount products.</p>
      </div>
      ${tabBar}
    </div>
    <div class="mall-layout">
      <aside class="mall-side">${shopNav(shops, null)}</aside>
      <div class="mall-main">
        ${myShopSection}
        <section class="mall-section" aria-label="Other shops">
          <h2 class="mall-h2">Other shops</h2>
          ${
            otherShops.length
              ? `<div class="shop-grid">${otherShops
                  .map((shop) => shopCard(shop, { me, isAdmin }))
                  .join('')}</div>`
              : '<div class="empty">No other shops yet.</div>'
          }
        </section>
        <section class="mall-section" aria-label="Discount products">
          <h2 class="mall-h2">Discount products</h2>
          ${
            discountShops.length || discountOrphans.length
              ? `${
                  discountShops.length
                    ? `<div class="discount-box">${discountShops
                        .map((shop) =>
                          discountShopCard(shop, {
                            latest: latestDiscountOf(shop.id),
                            me,
                            isAdmin
                          })
                        )
                        .join('')}</div>`
                    : ''
                }${
                  discountOrphans.length
                    ? productGrid(discountOrphans, {
                        me,
                        isAdmin,
                        phone: phoneFor,
                        showShop: true,
                        showFacts: true
                      })
                    : ''
                }`
              : '<div class="empty">No discounted products yet.</div>'
          }
        </section>
      </div>
    </div>
  </div>`;
}

export function shopPage({ shop, shops = [], products = [], me = null, isAdmin = false } = {}) {
  const isMine = Boolean(me) && shop.owner_id === me.id;
  const canDelete = isAdmin || (me && me.role === 'owner');
  const phone = shop.phone || '';

  return `<div class="container">
    <div class="btn-row page-nav">
      <a class="btn btn-ghost btn-sm" href="#/mall?tab=shops">← Electronic Discount Shop</a>
      <a class="btn btn-ghost btn-sm" href="${homeHref(me)}">Home</a>
    </div>
    <div class="mall-layout">
      <aside class="mall-side">${shopNav(shops, shop.id)}</aside>
      <div class="mall-main">
        <div class="card shop-head-card">
          <div class="shop-head">
            <div>
              <h2 class="shop-name">${esc(shop.name)}</h2>
              <p class="muted shop-meta">${esc(shop.address || 'Location not given')}</p>
              <p class="muted shop-meta">${productCount(shop)}</p>
            </div>
            ${isMine ? '<span class="pill ok">My Shop</span>' : ''}
          </div>
          <div class="btn-row">
            ${
              phone
                ? `<a class="btn btn-navy btn-sm" href="tel:${esc(phone)}">Call Shop</a>`
                : ''
            }
            ${
              isMine
                ? `<button type="button" class="btn btn-ghost btn-sm" data-edit-shop="${esc(
                    shop.id
                  )}">Update Shop</button>
                   <button type="button" class="btn btn-ghost btn-sm" data-add-product="${esc(
                     shop.id
                   )}">Add Product</button>`
                : ''
            }
            ${
              canDelete
                ? `<button type="button" class="btn btn-danger btn-sm" data-remove-shop="${esc(
                    shop.id
                  )}">Remove Shop</button>`
                : ''
            }
          </div>
          ${
            isMine
              ? `<div class="shop-slot" data-shop-edit-slot hidden>${updateShopForm(shop)}</div>
                 <div class="shop-slot" data-product-slot hidden>${addProductForm(shop.id)}</div>`
              : ''
          }
        </div>
        ${productGrid(products, {
          me,
          isAdmin,
          phone: () => phone,
          showShop: false
        })}
      </div>
    </div>
  </div>`;
}

/* -------------------------------------------------------------- image input */

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode_failed'));
    image.src = dataUrl;
  });
}

/**
 * Turn a chosen device photo into a small JPEG data URL.
 *
 * Android photos are often much larger than the API accepts, so they are
 * scaled down here. A file the browser cannot decode (for example HEIC on
 * desktop) produces a clear message instead of a silent failure.
 */
export async function prepareImage(file) {
  if (!file) return null;
  const type = String(file.type || '');
  if (type && !/^image\//i.test(type)) {
    throw new Error('Please choose an image file (JPG, PNG or WebP).');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('That image is too large. Please choose one under 12 MB.');
  }
  const dataUrl = await readAsDataUrl(file);
  let image;
  try {
    image = await loadImage(dataUrl);
  } catch {
    throw new Error('That image could not be read. Please choose a JPG or PNG photo.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width || MAX_SIDE, image.height || MAX_SIDE));
  const width = Math.max(1, Math.round((image.width || MAX_SIDE) * scale));
  const height = Math.max(1, Math.round((image.height || MAX_SIDE) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, width, height);
  const shrunk = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return shrunk.startsWith('data:image/') ? shrunk : dataUrl;
}
/* ------------------------------------------------------------------- mount */

/** Wire the shop forms. Called from the Mall view's mount(). */
export function mountShops(ctx, { shopId = null } = {}) {
  const showSlot = (slot, visible) => {
    if (slot) slot.hidden = !visible;
  };

  for (const button of document.querySelectorAll('[data-edit-shop]')) {
    button.addEventListener('click', () => {
      const card = button.closest('.my-shop, .shop-head-card') || document;
      showSlot(card.querySelector('[data-shop-edit-slot]'), true);
      showSlot(card.querySelector('[data-product-slot]'), false);
    });
  }

  for (const button of document.querySelectorAll('[data-add-product]')) {
    button.addEventListener('click', () => {
      const card =
        button.closest('.my-shop, .shop-head-card, .discount-shop, [data-shop]') || document;
      const slot = card.querySelector('[data-product-slot]');
      // Inside the Discount box the button opens the upload form in the same
      // card, and closes it again when tapped a second time.
      const opening = Boolean(slot && slot.hidden);
      showSlot(slot, opening);
      showSlot(card.querySelector('[data-shop-edit-slot]'), false);
      const form = card.querySelector('#product-form');
      if (opening && form) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  for (const button of document.querySelectorAll('[data-cancel-shop-edit]')) {
    button.addEventListener('click', () => {
      const slot = button.closest('[data-shop-edit-slot]');
      showSlot(slot, false);
    });
  }

  for (const button of document.querySelectorAll('[data-cancel-product]')) {
    button.addEventListener('click', () => {
      const slot = button.closest('[data-product-slot]');
      showSlot(slot, false);
    });
  }

  const shopForm = document.getElementById('shop-form');
  if (shopForm) {
    shopForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = shopForm.querySelector('button[type="submit"]');
      busy(submit, true, 'Creating…');
      try {
        const result = await api.post('/mall/shops', {
          name: shopForm.name.value.trim(),
          phone: shopForm.phone.value.trim(),
          address: shopForm.address.value.trim(),
          description: shopForm.description.value.trim()
        });
        toast('Shop created.', 'ok');
        location.hash = `#/mall?shop=${result.shop.id}`;
      } catch (error) {
        toast(error.message, 'error');
        busy(submit, false);
      }
    });
  }

  const shopEdit = document.getElementById('shop-edit-form');
  if (shopEdit) {
    shopEdit.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = shopEdit.querySelector('button[type="submit"]');
      busy(submit, true, 'Saving…');
      try {
        await api.patch(`/mall/shops/${shopEdit.dataset.shopId}`, {
          name: shopEdit.name.value.trim(),
          phone: shopEdit.phone.value.trim(),
          address: shopEdit.address.value.trim(),
          description: shopEdit.description.value.trim()
        });
        toast('Shop updated.', 'ok');
        await ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
        busy(submit, false);
      }
    });
  }

  // The Add Product form can appear in My Shop, on the shop page and inside the
  // Discount box, so every copy is wired to its own card.
  for (const productForm of document.querySelectorAll('#product-form')) {
    // Two sources for the same photo: the gallery picker and the camera.
    // Choosing either one previews it before anything is saved.
    const photoInputs = [
      productForm.querySelector('#product-photo'),
      productForm.querySelector('#product-camera')
    ].filter(Boolean);
    const preview = productForm.querySelector('#product-preview');
    let pendingImage = null;

    const clearPreview = () => {
      pendingImage = null;
      if (preview) {
        preview.hidden = true;
        const img = preview.querySelector('img');
        if (img) img.removeAttribute('src');
      }
    };

    for (const input of photoInputs) {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        clearPreview();
        // Only one source may hold a photo, so the saved image is unambiguous.
        for (const other of photoInputs) if (other !== input) other.value = '';
        if (!file) return;
        try {
          pendingImage = await prepareImage(file);
          const img = preview && preview.querySelector('img');
          if (img && pendingImage) {
            img.src = pendingImage;
            preview.hidden = false;
          }
          toast('Image ready.', 'ok');
        } catch (error) {
          input.value = '';
          toast(error.message, 'error');
        }
      });
    }

    // Discount % and the discounted price stay in step, in both directions.
    const original = productForm.querySelector('#product-original');
    const percent = productForm.querySelector('#product-discount');
    const discounted = productForm.querySelector('#product-discounted');
    const hint = productForm.querySelector('#product-price-hint');
    const round2 = (value) => Math.round(value * 100) / 100;

    const applyPercent = () => {
      const base = Number(original && original.value) || 0;
      const pct = Math.max(0, Math.min(100, Number(percent && percent.value) || 0));
      if (!base || !pct) {
        if (hint) hint.hidden = true;
        return;
      }
      const price = round2(base * (1 - pct / 100));
      if (discounted) discounted.value = String(price);
      if (hint) {
        hint.textContent = `${pct}% off — current price ${price}`;
        hint.hidden = false;
      }
    };

    if (percent) percent.addEventListener('input', applyPercent);
    if (original) original.addEventListener('input', applyPercent);

    productForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = productForm.querySelector('button[type="submit"]');
      const targetShop = productForm.dataset.shopId || shopId;
      if (!targetShop) {
        toast('Open your shop before adding a product.', 'error');
        return;
      }
      busy(submit, true, 'Publishing…');
      try {
        const chosen = photoInputs.find((input) => input.files && input.files[0]) || null;
        const image = pendingImage || (chosen ? await prepareImage(chosen.files[0]) : null);
        await api.post('/mall/products', {
          shop_id: targetShop,
          title: productForm.title.value.trim(),
          details: productForm.details.value.trim(),
          original_price: Number(productForm.original_price.value || 0),
          discounted_price: Number(productForm.discounted_price.value || 0),
          image
        });
        toast('Product published.', 'ok');
        await ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
        busy(submit, false);
      }
    });
  }

  for (const button of document.querySelectorAll('[data-remove-product]')) {
    button.addEventListener('click', async () => {
      busy(button, true, 'Removing…');
      try {
        await api.del(`/mall/products/${button.dataset.removeProduct}`);
        toast('Product removed.', 'ok');
        await ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
        busy(button, false);
      }
    });
  }

  // Only rendered for an Admin or the Owner, and the API enforces the same rule.
  for (const button of document.querySelectorAll('[data-remove-shop]')) {
    button.addEventListener('click', async () => {
      busy(button, true, 'Removing…');
      try {
        await api.del(`/mall/shops/${button.dataset.removeShop}`);
        toast('Shop removed.', 'ok');
        location.hash = '#/mall?tab=shops';
        await ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
        busy(button, false);
      }
    });
  }
}
