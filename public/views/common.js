import { esc, ageBadge, pill, money, fmtDate, fmtDateTime } from '../ui.js';

// The ?v= query is deliberate: it makes every logo URL distinct from the one a
// previously installed service worker cached, so the approved artwork replaces
// the old mark instead of being served from cache.
export const LOGO = '/assets/logo.png?v=4';

export function options(list, selected) {
  return (list || [])
    .map((value) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(value)}</option>`)
    .join('');
}

export function invoiceRow(inv) {
  const entry = inv.commission;
  const rate = entry ? Number(entry.rate) || 0 : 0;
  const commissionText = rate > 0
    ? `${money(Number(entry.amount) || 0, entry.currency || inv.currency)} · ${rate}%`
    : '0%';
  return `<a class="inv-row" href="#/invoices/${esc(inv.id)}">
      <span class="inv-serial">${esc(inv.serial)}</span>
      <span>${esc(fmtDate(inv.created_at))}</span>
      <span class="inv-total">${money(inv.total, inv.currency)}</span>
      <span class="inv-commission">${esc(commissionText)}</span>
    </a>`;
}

/** Invoice history: one line per invoice with serial, date, bill amount and commission. */
export function invoiceList(list) {
  return `<div class="inv-list">
    <div class="inv-head"><span>Invoice</span><span>Date</span><span>Bill amount</span><span>Commission</span></div>
    ${list.map(invoiceRow).join('')}
  </div>`;
}

export function tabsBar(tabs, path) {
  const here = `#${path}`;
  return `<nav class="subnav no-print">${tabs
    .map(
      ([href, label]) =>
        `<a href="${href}" class="${href === here || (href !== '#/worker' && href !== '#/business' && href !== '#/admin' && here.startsWith(href)) ? 'active' : ''}">${esc(label)}</a>`
    )
    .join('')}</nav>`;
}

/**
 * Every panel can share its own sign-in page. The owner entry is only rendered
 * inside the owner panel, which the server guards with role 'owner', so the
 * owner login URL never appears in public pages or in an ordinary admin panel.
 * A shared link only opens a login form — it never grants access.
 */
const PANEL_LOGIN = {
  worker: '#/worker/signin',
  business: '#/business/signin',
  // The admin sign-in is shared on the public domain, not on whatever host the
  // admin happens to be browsing, so this one target is absolute. The share
  // handler resolves targets with new URL(target, location.href), which keeps an
  // absolute URL as-is and leaves the relative worker/business targets alone.
  admin: 'https://www.workbridges.live/#/admin/signin',
  owner: '#/owner/signin'
};

export function shareButton(path) {
  // Views pass either '#/business' or '/business', so strip an optional hash and
  // any leading slashes before reading the panel segment.
  const panel = String(path || '')
    .replace(/^#/, '')
    .replace(/^\/+/, '')
    .split('/')[0];
  const target = PANEL_LOGIN[panel];
  if (!target) return '';
  return `<button type="button" class="btn btn-ghost btn-sm" data-share-panel="${panel}" data-share-url="${target}">Share link</button>`;
}

/**
 * The Worker and Business panels show this same Share link beside their panel
 * heading in the authenticated header (topbarHtml in app.js), so the page body
 * must not render a second copy of it.
 */
export function shareMovedToHeader(path) {
  const panel = String(path || '')
    .replace(/^#/, '')
    .replace(/^\/+/, '')
    .split('/')[0];
  return panel === 'worker' || panel === 'business';
}

export function panelShell({ title, subtitle, tabs, path, body, actions }) {
  const share = shareMovedToHeader(path) ? '' : shareButton(path);
  // Header actions (a panel's primary shortcut) sit on the same row as Share
  // link, so they are reachable without scrolling to the end of the page.
  const headActions = [actions, share].filter(Boolean).join('');
  return `<div class="container">
    <div class="section-head"><div><h1>${esc(title)}</h1>${
      subtitle ? `<p class="muted" style="margin:0">${esc(subtitle)}</p>` : ''
    }</div>${headActions ? `<div class="btn-row head-actions">${headActions}</div>` : ''}</div>
    ${tabs ? tabsBar(tabs, path) : ''}
    ${body}
  </div>`;
}

export function jobCard(job, actions = '') {
  const description = String(job.description || '');
  const short = description.length > 170 ? `${description.slice(0, 170)}…` : description;
  return `<article class="job-card">
    <header>
      <div>
        <h3>${esc(job.title)}</h3>
        <div class="job-meta">
          <span class="tag">${esc(job.category)}</span>
          ${job.location ? `<span>${esc(job.location)}</span>` : ''}
          <span>Posted ${esc(fmtDate(job.created_at))}</span>
          ${job.application_count !== undefined ? `<span>${job.application_count} applicant(s)</span>` : ''}
        </div>
      </div>
      <div style="text-align:right">${ageBadge(job)}<div style="margin-top:4px">${pill(job.status)}</div></div>
    </header>
    <p class="muted" style="margin:8px 0 0">${esc(short)}</p>
    <div class="job-pay">${money(job.pay_amount)} / ${esc(job.pay_period)}</div>
    ${actions ? `<div class="btn-row">${actions}</div>` : ''}
  </article>`;
}

export function signaturePadHtml(id = 'signature', label = 'Signature') {
  return `<div class="field">
    <label for="${id}">${esc(label)}</label>
    <div class="signature-box"><canvas id="${id}" aria-label="${esc(label)} pad"></canvas></div>
    <p class="sig-hint">Sign with your finger on a touchscreen, or draw with the mouse.
      <button type="button" class="btn btn-ghost btn-sm" data-clear-sig="${id}">Clear Signature</button>
    </p>
  </div>`;
}

export function docHead(title, ref, createdAt) {
  return `<div class="doc-head">
    <div>
      <img src="${LOGO}" alt="WORKBRIDGE" />
      <div class="doc-title">${esc(title)}</div>
    </div>
    <div style="text-align:right">
      <div class="doc-ref">Ref: ${esc(ref)}</div>
      <div class="doc-ref">${esc(fmtDateTime(createdAt))}</div>
    </div>
  </div>`;
}

export function printBar(backHref, backLabel) {
  return `<div class="btn-row no-print" style="max-width:780px;margin:0 auto 12px">
    <button class="btn btn-navy" data-print>Save as PDF / Print</button>
    <a class="btn btn-ghost" href="${backHref}">${esc(backLabel)}</a>
  </div>`;
}

export function bindPrintButtons() {
  for (const button of document.querySelectorAll('[data-print]')) {
    button.addEventListener('click', () => window.print());
  }
}

export function institutionsCard(institutions) {
  if (!institutions || !institutions.length) {
    return `<div class="card"><h3>Institutional &amp; Social Support</h3>
      <p class="muted">No institutions have been approved yet.</p>
      <a class="btn btn-ghost btn-sm" href="#/institutions">Register an institution</a></div>`;
  }
  return `<div class="card"><h3>Institutional &amp; Social Support</h3>
    <p class="muted" style="margin-bottom:8px">Approved organizations you can work with.</p>
    <div>${institutions
      .map((i) => `<span class="tag">${esc(i.name)}</span>`)
      .join('')}</div>
    <a class="link-quiet" href="#/institutions">How institutional support works</a></div>`;
}

export function statCards(entries) {
  return `<div class="stats">${entries
    .map(([label, value]) => `<div class="stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`)
    .join('')}</div>`;
}

/**
 * The three dashboard boxes in the requested order:
 *   1 Ride Booking · 2 Post Work · 3 Mall
 *
 * Every box is a plain button. Nothing is previewed inside a box — no product
 * photo, no price and no listing — so the dashboard stays a button screen and
 * the content is opened only after the button is pressed.
 */
export function dashBoxes({
  role = 'worker',
  rideOpen = true,
  workLabel = '',
  rideCount = 0,
  rideHref = '',
  job = null,
  jobHref = '',
  product = null,
  vehicle = null
} = {}) {
  const isBusiness = role === 'business';
  // Each panel names its own work box; the shared helper only supplies the default.
  const workTitle = workLabel || (isBusiness ? 'Post Work' : 'Find Work');
  const priceText = (amount, currency) => {
    const value = Number(amount) || 0;
    if (!value) return '';
    return `${value.toFixed(2).replace(/\.00$/, '')} ${currency || ''}`.trim();
  };
  // A small, framed picture. A discount item also carries its DISCOUNT label
  // written vertically beside the photo, so the label never covers the product.
  const thumb = (item, { discount = false } = {}) => `<span class="dash-thumb">
      <span class="dash-thumb-frame">${
        item && item.image
          ? `<img src="${esc(item.image)}" alt="" loading="lazy" />`
          : '<span class="dash-thumb-empty" aria-hidden="true">📸</span>'
      }</span>
      ${discount ? '<span class="dash-thumb-flag">DISCOUNT</span>' : ''}
    </span>`;

  const rideBox = rideOpen
    ? `<a class="dash-box" href="${esc(
        rideHref || (isBusiness ? '#/business/bookings' : '#/worker/ride-bookings')
      )}" data-box="1-ride-booking">
      <span class="dash-box-num">1</span>
      <span class="dash-box-title">Ride Booking</span>
      <span class="dash-box-sub">${
        rideCount > 0
          ? `${rideCount} new ride booking${rideCount === 1 ? '' : 's'} — open booking details`
          : isBusiness
            ? 'Book a car and compare driver offers'
            : 'Receive ride requests and send offers'
      }</span>
    </a>`
    : `<div class="dash-box is-closed" data-box="1-ride-booking">
      <span class="dash-box-num">1</span>
      <span class="dash-box-title">Ride Booking</span>
      <span class="dash-box-sub">Ride booking is closed by the admin right now.</span>
    </div>`;

  // Box 2 shows one work opportunity; the whole box opens that listing's details.
  const jobBox = job
    ? `<a class="dash-box has-content" href="${esc(jobHref)}" data-box="2-work-opportunity">
      <span class="dash-box-num">2</span>
      <span class="dash-box-title">Work opportunity</span>
      <span class="dash-box-line">${esc(job.title || 'Open listing')}</span>
      <span class="dash-box-line is-muted">${esc(
        [job.category, job.location].filter(Boolean).join(' · ') || 'Open work'
      )}</span>
      <span class="dash-box-price">${esc(priceText(job.pay_amount, job.currency))}${
        job.pay_period ? ` / ${esc(job.pay_period)}` : ''
      }</span>
      <span class="dash-box-sub">Click to open more details</span>
    </a>`
    : `<a class="dash-box" href="${
        isBusiness ? '#/business/jobs/new' : '#/worker/jobs'
      }" data-box="2-post-work">
      <span class="dash-box-num">2</span>
      <span class="dash-box-title">${esc(workTitle)}</span>
      <span class="dash-box-sub">${
        isBusiness ? 'Post a work opportunity for workers' : 'Browse open work and apply'
      }</span>
    </a>`;

  // Box 3 mirrors the product details page the owner approved: the DISCOUNT
  // label across the top, the picture directly below it and compact details,
  // so the box reads exactly like the item. The whole box opens the details.
  const productHref = product && product.id ? `#/mall?product=${product.id}` : '#/mall?tab=shops';
  const productBox = product
    ? `<a class="dash-box has-content dash-discount-box" href="${esc(productHref)}" data-box="3-last-product">
      <span class="dash-box-num">3</span>
      <span class="dash-box-title">Last discount item</span>
      ${product.discount ? '<span class="dash-discount-flag">DISCOUNT</span>' : ''}
      <span class="dash-discount-shot">${
        product.image
          ? `<img src="${esc(product.image)}" alt="" loading="lazy" />`
          : '<span class="dash-thumb-empty" aria-hidden="true">📸</span>'
      }</span>
      <span class="dash-discount-body">
        <span class="dash-discount-line">${esc(
          product.title || product.shop_name || 'Discount item'
        )}</span>
        ${
          product.shop_name
            ? `<span class="dash-discount-line is-muted">${esc(product.shop_name)}</span>`
            : ''
        }
        <span class="dash-discount-price">${esc(
          priceText(product.discounted_price || product.original_price, product.currency)
        )}</span>
      </span>
      <span class="dash-box-sub">Click to open full details</span>
    </a>`
    : `<a class="dash-box" href="#/mall?tab=shops" data-box="3-last-product">
      <span class="dash-box-num">3</span>
      <span class="dash-box-title">Mall</span>
      <span class="dash-box-sub">Open the Mall for vehicles and shop products</span>
    </a>`;

  // Box 4 shows one car for sale from the Mall's vehicle listings.
  const vehicleBox = vehicle
    ? `<a class="dash-box has-content" href="#/mall?tab=vehicles" data-box="4-car-for-sale">
      <span class="dash-box-num">4</span>
      <span class="dash-box-title">Car for sale</span>
      ${thumb(vehicle)}
      <span class="dash-box-line">${esc((vehicle.description || '').slice(0, 70))}</span>
      <span class="dash-box-price">${esc(priceText(vehicle.price, vehicle.currency))}</span>
      <span class="dash-box-sub">Click to open more details</span>
    </a>`
    : `<a class="dash-box" href="#/mall?tab=vehicles" data-box="4-car-for-sale">
      <span class="dash-box-num">4</span>
      <span class="dash-box-title">Car for sale</span>
      <span class="dash-box-sub">Browse cars for sale in the Mall</span>
    </a>`;

  return `<div class="dash-boxes">
    ${rideBox}
    ${jobBox}
    ${productBox}
    ${vehicleBox}
  </div>`;
}
