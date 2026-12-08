import { api } from './api.js?v=23';
import { esc, setDefaultCurrency } from './ui.js?v=23';
// app.js calls t() and initLang() while building the shell and booting, so these
// must be imported here; without them boot threw ReferenceError and the page
// rendered nothing but the skip link.
import { initLang, t, langSwitcher, applyDirection, bindLangSwitcher } from './i18n.js?v=26';
import { bellHtml, initNotifications } from './notify.js?v=28';
import { initChatPopup } from './chat-popup.js?v=1';
import * as pub from './views/public.js?v=24';
import * as worker from './views/worker.js?v=24';
import * as business from './views/business.js?v=25';
import * as admin from './views/admin.js?v=23';
import * as docs from './views/docs.js?v=23';
import * as account from './views/account.js?v=23';
import * as ride from './views/ride.js?v=23';
import * as mall from './views/mall.js?v=25';
import * as owner from './views/owner.js?v=25';
import * as bookings from './views/bookings.js?v=27';
import * as chat from './views/chat.js?v=26';
import { openAgreementView } from './views/agreement-open.js?v=23';

const state = { user: null, meta: null };

const PANEL_HOME = { worker: '#/worker', business: '#/business', admin: '#/admin', owner: '#/owner' };

const NAV = {
  worker: [
    ['#/worker', 'nav.dashboard'],
    ['#/worker/bookings', 'Bookings'],
    ['#/worker/jobs', 'nav.findWork'],
    ['#/worker/applications', 'nav.applications'],
    ['#/worker/agreements', 'nav.agreements'],
    ['#/agreement/new', 'New Agreement'],
    ['#/worker/invoices', 'nav.invoices'],
    ['#/worker/notifications', 'nav.alerts'],
    ['#/worker/ride-bookings', 'Ride Booking'],
    ['#/worker/profile', 'nav.profile']
  ],
  // The Business Panel header renders this list in the approved order: Settings
  // first, then the daily actions, then Book a Car. Profile and Sign Out live
  // inside Settings instead of being separate navigation buttons.
  business: [
    ['#/business/settings', 'Settings'],
    ['#/business', 'nav.dashboard'],
    ['#/business/jobs/new', 'Post Work'],
    ['#/business/workers', 'Workers'],
    ['#/business/applications', 'Applications'],
    ['#/agreement/new', 'New Agreements'],
    ['#/business/invoices', 'nav.invoices'],
    ['#/business/jobs', 'nav.listings'],
    ['#/mall', 'Mall'],
    ['#/business/bookings', 'Book a Car']
  ],
  admin: [
    ['#/admin', 'nav.overview'],
    ['#/admin/users', 'nav.users'],
    ['#/admin/drivers', 'Drivers'],
    ['#/admin/bookings', 'Bookings & Payments'],
    ['#/admin/institutions', 'nav.institutions'],
    ['#/admin/listings', 'nav.listings'],
    ['#/admin/documents', 'nav.documents'],
    ['#/admin/commission', 'nav.commission'],
    ['#/admin/ride-booking', 'Ride Booking'],
    ['#/admin/mall', 'Mall'],
    ['#/admin/reports', 'nav.reports'],
    ['#/admin/settings', 'nav.settings']
  ],
  owner: [
    ['#/owner', 'Applications'],
    ['#/owner/admins', 'Admins'],
    ['#/owner/platform', 'Platform'],
    ['#/admin', 'Primary Admin']
  ]
};

const PUBLIC_NAV = [
  ['#/worker/signin', 'nav.findWork'],
  ['#/business/signin', 'nav.postWork'],
  ['#/book-car', 'Book Your Car'],
  ['#/mall', 'Mall'],
  ['#/institutions', 'nav.institutions'],
  ['#/support', 'nav.help']
];

// Owner-controlled "Booking Button Settings": the only two labels are
// "Book a Car" and "Special Feature". The same switch hides the worker
// booking links so no stale booking button survives the mode change.
function bookingsOn() {
  return (state.meta && state.meta.booking_mode) !== 'special_services';
}

// The owner's separate ride booking switch. Closing it hides the public
// Book Your Car entry and the worker ride booking link, while Book a Car
// (business bookings) keeps working exactly as before.
function rideBookingOpen() {
  if (!state.meta) return true;
  if (state.meta.booking_mode === 'special_services') return false;
  return state.meta.ride_booking_open !== false;
}

// Every booking entry is removed from the navigation while "Special Feature" is
// active — nothing is relabelled, so no booking button or history link survives.
const HIDDEN_WHEN_SPECIAL = new Set([
  '#/book-car',
  '#/worker/bookings',
  '#/worker/ride-bookings',
  '#/business/bookings'
]);

// Removed while the owner (or an authorised admin) has ride booking closed. The
// worker booking links and history go with the business Book a Car entry, and
// the pages themselves redirect to their dashboard, so an old link, a bookmark
// or the back button shows no booking screen anywhere in those two panels.
const HIDDEN_WHEN_RIDE_CLOSED = new Set([
  '#/book-car',
  '#/worker/bookings',
  '#/worker/ride-bookings',
  '#/business/bookings'
]);

// Business Panel header. Line one is the WorkBridge title with a small
// "Business" label; line two is one navigation row in the approved order with
// the bell, the language switch and the Share Link control. On an internal page
// the row collapses (and a Back control appears) so the page itself gets the
// screen; the page shows the branding with the secondary row underneath.
function businessHeader(path) {
  const links = (NAV.business || [])
    .filter(([href]) => bookingsOn() || !HIDDEN_WHEN_SPECIAL.has(href))
    .filter(([href]) => rideBookingOpen() || !HIDDEN_WHEN_RIDE_CLOSED.has(href));
  const here = `#${path}`;
  // The most specific matching link wins, so /business/jobs/new highlights
  // "Post Work" while /business/jobs and its detail pages highlight "Listings".
  const activeHref = links
    .map(([href]) => href)
    .filter((href) => (href === '#/business' ? here === href : here === href || here.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
  const inner = path !== '/business' && path !== '/business/';
  return `<div class="biz-head">
      <a class="brand" href="#/business"><img src="/assets/logo.png?v=4" alt="" width="40" height="40" /><span class="brand-name">Work<span>Bridge</span></span></a>
      <span class="biz-label">Business</span>
      <div class="biz-controls">
        ${bellHtml()}
        ${langSwitcher()}
        <button type="button" class="btn btn-ghost btn-sm" data-share-url="#/business/signin">Share Link</button>
        ${inner ? '<a class="btn btn-ghost btn-sm biz-back" href="#/business">Back</a>' : ''}
      </div>
    </div>
    ${
      inner
        ? ''
        : `<nav class="biz-nav">${links
            .map(
              ([href, label]) =>
                `<a href="${href}" class="${href === activeHref ? 'active' : ''}">${esc(t(label, label))}</a>`
            )
            .join('')}</nav>`
    }`;
}

function topbarHtml(path) {
  const role = state.user ? state.user.role : null;
  if (role === 'business') return businessHeader(path);
  const links = role ? NAV[role] || [] : PUBLIC_NAV;
  const active = (href) => (`#${path}` === href || (`#${path}`).startsWith(`${href}/`) ? 'active' : '');
  return `<a class="brand" href="#/"><img src="/assets/logo.png?v=4" alt="" width="40" height="40" /><span class="brand-name">WORK<span>BRIDGE</span></span></a>
    <nav>
      ${links
        .filter(([href]) => bookingsOn() || !HIDDEN_WHEN_SPECIAL.has(href))
        .filter(([href]) => rideBookingOpen() || !HIDDEN_WHEN_RIDE_CLOSED.has(href))
        .map(([href, key]) => `<a href="${href}" class="${active(href)}">${esc(t(key))}</a>`)
        .join('')}
      ${role ? bellHtml() : ''}
      ${langSwitcher()}
      ${
        role
          ? `<a href="#/account" class="${active('#/account')} hide-sm">${esc(t('auth.account'))}</a><span class="who">${esc(
              state.user.full_name
            )} · ${esc(role)}</span><button class="btn btn-ghost btn-sm" data-signout>${esc(t('nav.signOut'))}</button>`
          : `<a href="#/admin/signin">${esc(t('nav.admin'))}</a>`
      }
    </nav>`;
}

function footerHtml() {
  return `<div><img class="footer-logo" src="/assets/logo.png?v=4" alt="WORKBRIDGE" width="48" height="48" /> WORKBRIDGE — ${esc(t('brand.tagline'))}</div>
    <div style="margin-top:6px">Help &amp; Support: <a href="mailto:Limuzin@196vip.si">Limuzin@196vip.si</a> · <a href="#/institutions">${esc(
      t('home.institutionTitle')
    )}</a></div>
    <div class="muted" style="margin-top:6px;font-size:0.75rem">© ${new Date().getFullYear()} WORKBRIDGE</div>`;
}

function commissionBanner() {
  if (!state.user) return '';
  const setting = (state.meta && state.meta.commission) || { rate: 0, payer: 'business' };
  const rate = Number(setting.rate) || 0;
  const payer =
    setting.payer === 'worker'
      ? 'worker pays'
      : setting.payer === 'both'
        ? 'worker & business pay'
        : 'business pays';
  return `<div class="commission-bar" id="commission-bar" data-rate="${rate}">
    <span>${esc(t('commission.current'))}: <strong>${rate}%</strong></span>
    <span class="muted">${rate > 0 ? esc(payer) : esc(t('commission.off'))}</span>
  </div>`;
}

function ctxFor(parts, query) {
  return {
    user: state.user,
    meta: state.meta,
    parts,
    query,
    refresh: render,
    setUser: (user) => {
      state.user = user || null;
    },
    setCommission: (commission) => {
      if (state.meta && commission) state.meta.commission = commission;
    }
  };
}

function guard(role, ctx) {
  if (!state.user) {
    return { redirect: role === 'admin' ? '#/admin/signin' : `#/${role}/signin` };
  }
  const allowed =
    state.user.role === role || (role === 'admin' && state.user.role === 'owner');
  if (!allowed) {
    return { redirect: PANEL_HOME[state.user.role] || '#/' };
  }
  return null;
}

function guardAny(roles, ctx) {
  if (!state.user) return { redirect: '#/' };
  const allowed =
    roles.includes(state.user.role) || (state.user.role === 'owner' && roles.includes('admin'));
  if (!allowed) return { redirect: PANEL_HOME[state.user.role] || '#/' };
  return null;
}

async function route(path, parts, query) {
  const ctx = ctxFor(parts, query);

  // An authenticated user — including someone opening the installed app icon —
  // lands on their own dashboard instead of the public landing page.
  if (path === '/') {
    if (state.user) return { redirect: PANEL_HOME[state.user.role] || '#/worker' };
    return pub.homeView(ctx);
  }
  if (path === '/support') return pub.supportView(ctx);
  if (path === '/institutions') return pub.institutionsView(ctx);
  if (path === '/reset-password') return account.resetPasswordView(ctx);
  if (path === '/setup') return account.setupView(ctx);
  if (path === '/book-car') return bookingsOn() ? ride.bookCarView(ctx) : bookings.specialServicesView(ctx);
  // Private customer tracking link: compare offers and choose a driver.
  if (parts[0] === 'track' && parts[1]) return ride.trackBookingView(ctx, parts[1]);
  // Global "Special Feature" switch: the booking screens are not reachable at
  // all — no relabelled page, no stale link, no direct hash. Stored records stay.
  if (!bookingsOn()) {
    const locked = {
      '/book-car': '#/',
      '/business/bookings': '#/business',
      '/worker/bookings': '#/worker',
      '/worker/ride-bookings': '#/worker'
    };
    if (locked[path]) return { redirect: locked[path] };
  }
  if (path === '/mall') return mall.mallView(ctx);
  if (path === '/admin-apply') return owner.applyView(ctx);
  // Dedicated administrator entry points. They must resolve before the generic
  // /(worker|business|admin)/(signin|signup) matcher so an admin never sees the
  // public sign-in/sign-up template.
  if (path === '/admin/signin') return pub.adminSigninView(ctx);
  // Private owner entry point, routed before the guarded /owner/* matcher so the
  // owner can authenticate without going through the admin login page.
  if (path === '/owner/signin') return pub.ownerSigninView(ctx);
  if (path === '/admin/recover') return pub.adminRecoverView(ctx);
  if (path === '/worker/ride-bookings')
    return (
      guard('worker', ctx) ||
      // The owner's ride booking switch closes this page on its own: a stale
      // link lands on the dashboard instead of a ride booking screen.
      (!rideBookingOpen() ? { redirect: '#/worker' } : null) ||
      (bookingsOn() ? ride.workerRideView(ctx) : bookings.specialServicesView(ctx))
    );
  // Booking system, one view per panel. Declared before the generic panel
  // matcher so these paths never fall through to the default panel view.
  if (parts[0] === 'chat' && parts[1]) {
    return guardAny(['worker', 'business'], ctx) || chat.chatView(ctx, parts[1]);
  }
  // With "Special Feature" selected the booking screens are replaced, so a
  // saved link or bookmark cannot reach the booking form, its actions or the
  // Worker Booking History — the switch only locks, never deletes records.
  if (path === '/business/bookings')
    return (
      guard('business', ctx) ||
      // The global ride booking switch closes the business booking screens too:
      // a saved link, a bookmark or the back button lands on the dashboard.
      (!rideBookingOpen() ? { redirect: '#/business' } : null) ||
      (bookingsOn() ? bookings.businessBookingsView(ctx) : bookings.specialServicesView(ctx))
    );
  if (path === '/worker/bookings')
    return (
      guard('worker', ctx) ||
      // Same ride booking switch: the driver booking page and its Booking
      // History are not reachable while ride booking is closed.
      (!rideBookingOpen() ? { redirect: '#/worker' } : null) ||
      (bookingsOn() ? bookings.driverBookingsView(ctx) : bookings.specialServicesView(ctx))
    );
  if (path === '/admin/drivers') return guard('admin', ctx) || bookings.adminDriversView(ctx);
  if (path === '/admin/bookings') return guard('admin', ctx) || bookings.adminBookingsView(ctx);
  if (path === '/owner/platform') return guard('owner', ctx) || bookings.ownerPlatformView(ctx);
  if (path === '/owner/booking-button') return guard('owner', ctx) || owner.bookingButtonView(ctx);
  if (path === '/agreement/new') {
    return guardAny(['worker', 'business', 'admin'], ctx) || openAgreementView(ctx);
  }

  const authMatch = path.match(/^\/(worker|business|admin)\/(signin|signup)$/);
  if (authMatch) {
    return pub.authView({ ...ctx, role: authMatch[1], mode: authMatch[2] });
  }

  if (parts[0] === 'worker') return guard('worker', ctx) || worker.view(ctx);
  if (parts[0] === 'business') return guard('business', ctx) || business.view(ctx);
  if (parts[0] === 'admin') return guard('admin', ctx) || admin.view(ctx);
  if (parts[0] === 'owner') return guard('owner', ctx) || owner.view(ctx);
  if (path === '/account') {
    return guardAny(['worker', 'business', 'admin'], ctx) || account.accountView(ctx);
  }
  if (parts[0] === 'agreements') {
    return guardAny(['worker', 'business', 'admin'], ctx) || docs.agreementView(ctx);
  }
  if (parts[0] === 'invoices') {
    return guardAny(['worker', 'business', 'admin'], ctx) || docs.invoiceView(ctx);
  }

  return {
    title: 'Page not found',
    html: `<div class="container"><div class="empty">Page not found. <a href="#/">Back to home</a></div></div>`
  };
}

function errorView(error) {
  const status = error && error.status;
  if (status === 401) {
    return {
      title: 'Sign in',
      html: `<div class="container"><div class="notice notice-danger">Please sign in to continue.</div>
        <p style="margin-top:12px"><a class="btn btn-navy" href="#/">Go to home</a></p></div>`
    };
  }
  return {
    title: 'Something went wrong',
    html: `<div class="container"><div class="notice notice-danger">${esc(
      (error && error.message) || 'Something went wrong.'
    )}</div></div>`
  };
}

let rendering = false;
let pendingRender = false;
let renderedHash = null;

function currentHash() {
  return location.hash || '#/';
}

async function render() {
  // A navigation that arrives while a render is in flight must never be dropped:
  // queue it and run again as soon as the current render has finished.
  if (rendering) {
    pendingRender = true;
    return;
  }
  rendering = true;
  try {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [pathPart, queryPart] = raw.split('?');
    const path = pathPart || '/';
    const query = new URLSearchParams(queryPart || '');
    const parts = path.split('/').filter(Boolean);

    // The booking switch is platform-wide and stored in the database, so the
    // shared metadata is refreshed on every render. A Business or Worker panel
    // therefore follows an Owner/Admin change at once — after a refresh, a new
    // login or reopening the installed app — instead of using the boot snapshot.
    if (state.user) await refreshMeta();

    let view;
    try {
      view = await route(path, parts, query);
    } catch (error) {
      if (error && error.status === 401) {
        state.user = null;
        await loadSession();
      }
      view = errorView(error);
    }

    if (view && view.redirect) {
      if (location.hash !== view.redirect) {
        location.hash = view.redirect;
      } else {
        // Already on the redirect target: record it so we do not loop.
        renderedHash = currentHash();
      }
      return;
    }

    const container = document.getElementById('view');
    container.innerHTML = `${commissionBanner()}${view.html || ''}`;
    const topbar = document.getElementById('topbar');
    topbar.innerHTML = topbarHtml(path);
    // The Business Panel header is its own block: a title line and one
    // navigation row that collapses on an internal page.
    topbar.className = state.user && state.user.role === 'business' ? 'topbar biz' : 'topbar';
    initNotifications();
    initChatPopup(state.user);
    // A booking that becomes available or is assigned must reach the driver's own
    // list too, not only the bell. Bound once per page load so renders cannot
    // stack duplicate listeners.
    if (!window.__wbBookingPing) {
      window.__wbBookingPing = true;
      window.addEventListener('wb:booking-ping', () => {
        if (state.user && state.user.role === 'worker' && location.hash.startsWith('#/worker/bookings')) {
          render();
        }
      });
    }
    bindLangSwitcher(document.getElementById('topbar'), () => render());
    document.getElementById('footer').innerHTML = footerHtml();
    document.title = view.title
      ? `${view.title} · WORKBRIDGE`
      : 'WORKBRIDGE — Booking • Agreement • Institutional & Social Support • Invoice Maker';
    renderedHash = currentHash();

    // Panel share link: shares that panel's own sign-in URL. A shared link only
    // opens a login form — the recipient still needs their own authorized account.
    for (const button of document.querySelectorAll('[data-share-url]')) {
      button.addEventListener('click', async () => {
        const url = new URL(button.dataset.shareUrl || '#/', location.href).href;
        if (navigator.share) {
          try {
            await navigator.share({ title: 'WORKBRIDGE sign in', url });
          } catch {
            /* the user dismissed the share sheet */
          }
          return;
        }
        try {
          await navigator.clipboard.writeText(url);
          toast('Login link copied');
        } catch {
          window.prompt('Copy this login link', url);
        }
      });
    }

    for (const button of document.querySelectorAll('[data-signout]')) {
      button.addEventListener('click', async () => {
        try {
          await api.post('/auth/logout');
        } catch {
          /* ignore */
        }
        state.user = null;
        location.hash = '#/';
        await render();
      });
    }

    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    if (typeof view.mount === 'function') await view.mount();
  } finally {
    rendering = false;
    // Safety net: if the URL changed while we were rendering, render it now.
    if (pendingRender || currentHash() !== renderedHash) {
      pendingRender = false;
      render().catch(() => {});
    }
  }
}

async function loadSession() {
  try {
    const me = await api.get('/auth/me');
    state.user = me.user || null;
  } catch {
    state.user = null;
  }
}

async function refreshMeta() {
  try {
    const meta = await api.get('/meta');
    if (meta && typeof meta === 'object') state.meta = meta;
  } catch {
    /* keep the last known metadata if this request fails */
  }
}

async function loadMeta() {
  try {
    state.meta = await api.get('/meta');
  } catch {
    state.meta = {
      categories: ['Driver', 'Laborer', 'Electrician', 'Plumber', 'Other'],
      institution_types: ['NGO', 'Charity', 'Social Support Organization', 'Other'],
      pay_periods: ['hour', 'day', 'week', 'month', 'project'],
      support_email: 'Limuzin@196vip.si',
      commission: { enabled: false, rate: 0, payer: 'business' }
    };
  }
  const meta = state.meta || {};
  setDefaultCurrency((meta.currency && meta.currency.default) || meta.default_currency || 'SAR');
  initLang((meta.languages && meta.languages.default) || 'en');
}

window.addEventListener('hashchange', render);

// Clean paths (for example /setup) are served the app shell by the server, so map
// them onto the hash router to keep deep links working.
const DEEP_LINK = /^\/(setup|support|institutions|reset-password|account|worker|business|admin|agreements|invoices)(\/|$)/;

function normalizeDeepLink() {
  if (location.hash && location.hash !== '#') return;
  const pathname = location.pathname.replace(/\/+$/, '');
  if (!pathname || pathname === '/' || !DEEP_LINK.test(pathname)) return;
  history.replaceState(null, '', `${pathname}#${pathname}`);
}

window.addEventListener('DOMContentLoaded', async () => {
  normalizeDeepLink();
  await Promise.all([loadSession(), loadMeta()]);
  await render();
});

if ('serviceWorker' in navigator) {
  // A returning visitor can still be controlled by an older worker. updateViaCache
  // keeps sw.js itself out of the HTTP cache, reg.update() forces the check, and
  // the single reload on controllerchange swaps the page onto the new build.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      await registration.update().catch(() => {});
    } catch {
      /* offline or unsupported: the app still works without a worker */
    }
  });
}
