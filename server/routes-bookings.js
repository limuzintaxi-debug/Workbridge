/**
 * BOOKING ROUTES — Business creates a booking, approved drivers offer a price,
 * the business picks a driver, the ride runs through its stages, then payment
 * and commission are recorded.
 *
 * Every transition is validated on the server. The browser only decides which
 * buttons to show; a direct API call cannot skip a stage, act as another party,
 * or read contact details before the selected driver has accepted.
 */
import { Router } from 'express';
import crypto from 'node:crypto';
import { data, persist, flushNow } from './store.js';
import { requireRole, hashPassword } from './security.js';
import { nowIso, round2, str, num, isEmail } from './util.js';
import { inScope, normalizeScope } from './scope.js';
import { currentCommission } from './commission.js';
import { notifyUser, notifyRoles } from './notifications.js';
import {
  VEHICLE_CATEGORIES,
  STATUS_LABELS,
  bookingView,
  eligibleDriver,
  eligibleDrivers,
  driverProfile,
  ensureWorkerProfile,
  nextBookingRef,
  pushEvent,
  roundMoney,
  scopedBookings,
  validOffers,
  openOffers,
  bookingMode,
  bookingEnabled,
  rideBookingOpen
} from './bookings.js';
import { saveSettings } from './store.js';

const router = Router();

/**
 * Owner "Booking Button Settings". With Special Feature selected the ride
 * booking system is switched off, so a POST here is refused even when the
 * request comes from an old saved link or is sent straight to the API. Stored
 * bookings are never deleted by this switch.
 */
function rideClosed(res) {
  return res.status(409).json({
    error: 'ride_booking_closed',
    message:
      'Ride booking is closed. New bookings, offers and booking actions are paused until the owner or an authorised admin opens it again.'
  });
}

/**
 * The global ride booking switch. Every booking mutation and every booking read
 * passes through it, so closing the platform cannot be bypassed with an old
 * link, a bookmark or a direct API call. Stored bookings are never deleted by
 * the switch — only the owner can remove a historical record.
 */
function requireRideOpen(req, res, next) {
  if (rideBookingOpen()) return next();
  return rideClosed(res);
}

router.use((req, res, next) => {
  if (req.method !== 'POST' || req.path !== '/bookings') return next();
  if (!rideBookingOpen()) return rideClosed(res);
  if (bookingEnabled()) return next();
  return res.status(409).json({
    error: 'booking_disabled',
    message: 'Book a Car is unavailable. The owner has switched the booking button to Special Feature.'
  });
});

// Read-side twin of the POST guard below: while "Special Feature" is active, or
// the owner has ride booking closed, the business and worker booking lists are
// refused too, so an old link, a saved request or a direct API call cannot read
// the booking screens or the booking history.
function requireBookingsOn(req, res, next) {
  if (!rideBookingOpen()) return rideClosed(res);
  if (bookingEnabled()) return next();
  return res.status(409).json({
    error: 'booking_disabled',
    message: 'Book a Car is unavailable. The owner has switched the booking button to Special Feature.'
  });
}

function fail(res, status, error, message) {
  return res.status(status).json({ error, message });
}

function notify(userId, title, body, link, extra = {}) {
  return notifyUser(userId, { title, body, link: link || null, ...extra });
}

/** Business bookings and customer "Book Your Car" bookings share one pipeline. */
const isBookingRecord = (b) => Boolean(b && (b.kind === 'business' || b.kind === 'customer'));

const findBooking = (id) =>
  (data().rideBookings || []).find((b) => b.id === id && isBookingRecord(b));

/** Only an approved, active business may book. */
function bookingBusiness(req, res, next) {
  if (!req.user) return fail(res, 401, 'auth_required', 'Please sign in first.');
  if (req.user.role !== 'business') {
    return fail(res, 403, 'role_forbidden', 'Only business accounts can create bookings.');
  }
  if (req.user.status !== 'active') {
    return fail(res, 403, 'account_not_approved', 'Your business account is not approved yet.');
  }
  next();
}

/**
 * Payment is recorded by the business that created the booking, or by the
 * driver who actually collected the fare — the driver has a "Receive Payment"
 * button on every assigned booking, not only on public customer rides. A
 * second attempt is refused further down, so either side may act first.
 */
function bookingPayer(req, res, next) {
  if (!req.user) return fail(res, 401, 'auth_required', 'Please sign in first.');
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  const isBusinessOwner = req.user.role === 'business' && booking.business_id === req.user.id;
  const isSelectedDriver = booking.selected_driver_id === req.user.id;
  if (!isBusinessOwner && !isSelectedDriver) {
    return fail(res, 403, 'forbidden', 'You cannot record payment for this booking.');
  }
  next();
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function validTime(value) {
  return /^\d{2}:\d{2}$/.test(value);
}

/* ----------------------------------------------------------------- business */

router.post('/bookings', bookingBusiness, (req, res) => {
  const db = data();
  const body = req.body || {};
  const pickup = str(body.pickup, 200);
  const destination = str(body.destination, 200);
  const date = str(body.date, 10);
  const time = str(body.time, 5);
  const category = str(body.vehicle_category, 40);

  if (!pickup) return fail(res, 400, 'missing_pickup', 'Enter the pickup location.');
  if (!destination) return fail(res, 400, 'missing_destination', 'Enter the destination.');
  if (!validDate(date)) return fail(res, 400, 'invalid_date', 'Choose the pickup date.');
  if (!validTime(time)) return fail(res, 400, 'invalid_time', 'Choose the pickup time.');
  if (!VEHICLE_CATEGORIES.includes(category)) {
    return fail(res, 400, 'invalid_category', 'Choose one of the vehicle categories.');
  }

  const profile = db.businessProfiles.find((p) => p.user_id === req.user.id) || {};
  const booking = {
    id: crypto.randomUUID(),
    kind: 'business',
    ref: nextBookingRef(),
    business_id: req.user.id,
    business_name: profile.company_name || req.user.full_name,
    pickup,
    destination,
    date,
    time,
    vehicle_category: category,
    requirements: str(body.requirements, 1000),
    details: str(body.details, 2000),
    currency: str(body.currency, 8) || profile.currency || db.settings.currency || 'SAR',
    country: str(profile.country, 80),
    city: str(profile.city, 80),
    status: 'created',
    offers: [],
    selected_offer_id: null,
    selected_driver_id: null,
    selected_price: null,
    payment: null,
    events: [],
    created_at: nowIso(),
    updated_at: nowIso()
  };
  pushEvent(booking, 'created', req.user);
  db.rideBookings.unshift(booking);

  // Distribution: only admins-approved drivers in the area and category.
  const drivers = eligibleDrivers(booking);
  for (const driver of drivers) {
    notify(
      driver.id,
      'New booking request',
      `${booking.pickup} → ${booking.destination} · ${category}`,
      '#/worker/bookings',
      { kind: 'booking', booking_id: booking.id }
    );
  }

  notifyRoles(['admin', 'owner'], {
    title: 'New booking created',
    body: `${booking.ref}: ${booking.pickup} → ${booking.destination} · ${booking.date} ${booking.time}`,
    link: '#/admin/bookings',
    kind: 'booking',
    booking_id: booking.id
  });

  persist();
  res.status(201).json({ booking: bookingView(booking, req.user), notified_drivers: drivers.length });
});

router.get('/bookings/mine', requireBookingsOn, bookingBusiness, (req, res) => {
  const list = (data().rideBookings || [])
    .filter((b) => b.kind === 'business' && b.business_id === req.user.id)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((b) => bookingView(b, req.user));
  res.json({ bookings: list });
});

/** The business compares the four lowest offers and picks the driver itself. */
router.post('/bookings/:id/select', requireRideOpen, bookingBusiness, (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  if (booking.business_id !== req.user.id) {
    return fail(res, 403, 'forbidden', 'This booking belongs to another business.');
  }
  if (!['created', 'offers'].includes(booking.status)) {
    return fail(res, 409, 'wrong_stage', 'A driver has already been selected for this booking.');
  }
  const offerId = str((req.body || {}).offer_id, 60);
  const offer = openOffers(booking).find((o) => o.id === offerId);
  if (!offer) return fail(res, 404, 'offer_not_found', 'That offer is no longer available.');

  booking.selected_offer_id = offer.id;
  booking.selected_driver_id = offer.driver_id;
  booking.selected_price = roundMoney(offer.price);
  booking.selected_vehicle = offer.vehicle_name;
  pushEvent(booking, 'selected', req.user);

  // Every other offer is closed, so only the selected driver can still act.
  // Closed offers stay on the record for the business's comparison history.
  for (const other of booking.offers || []) {
    if (other.id === offer.id || other.closed_reason) continue;
    other.closed_reason = 'assigned';
    other.closed_at = nowIso();
    notify(
      other.driver_id,
      'Booking assigned',
      `${booking.ref} was assigned to another driver.`,
      '#/worker/bookings'
    );
  }

  // Selection asks that one driver to confirm. The ride does not start until
  // the selected driver accepts, and no other driver can act on this booking.
  pushEvent(booking, 'selected', req.user);
  notify(
    offer.driver_id,
    'Confirm this booking',
    `${booking.ref}: ${booking.pickup} → ${booking.destination} on ${booking.date} at ${booking.time}` +
      ` · ${booking.selected_price} ${booking.currency}${booking.selected_vehicle ? ` · ${booking.selected_vehicle}` : ''}`,
    '#/worker/bookings'
  );

  persist();
  res.json({ booking: bookingView(booking, req.user) });
});

router.post('/bookings/:id/cancel', requireRideOpen, bookingBusiness, (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  if (booking.business_id !== req.user.id) {
    return fail(res, 403, 'forbidden', 'This booking belongs to another business.');
  }
  if (!['created', 'offers', 'selected'].includes(booking.status)) {
    return fail(res, 409, 'wrong_stage', 'A confirmed booking cannot be cancelled here.');
  }
  pushEvent(booking, 'cancelled', req.user);
  if (booking.selected_driver_id) {
    notify(booking.selected_driver_id, 'Booking cancelled', `${booking.ref} was cancelled by the business.`, '#/worker/bookings');
  }
  persist();
  res.json({ booking: bookingView(booking, req.user) });
});

/* ------------------------------------------------------------------- driver */

router.get('/bookings/available', requireBookingsOn, requireRole('worker'), (req, res) => {
  const list = (data().rideBookings || [])
    .filter((b) => isBookingRecord(b) && ['created', 'offers'].includes(b.status))
    .filter((b) => eligibleDriver(req.user, b))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((b) => bookingView(b, req.user));
  res.json({ bookings: list });
});

router.get('/bookings/driver/mine', requireBookingsOn, requireRole('worker'), (req, res) => {
  const list = (data().rideBookings || [])
    .filter(
      (b) =>
        isBookingRecord(b) &&
        (b.selected_driver_id === req.user.id ||
          (b.offers || []).some((offer) => offer.driver_id === req.user.id))
    )
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((b) => bookingView(b, req.user));
  res.json({ bookings: list });
});

/**
 * Declared after the fixed /bookings paths: Express matches in order, so a
 * '/bookings/:id' route registered earlier would swallow '/bookings/available'
 * and '/bookings/driver/mine' and answer them with 404 not_found.
 */
router.get('/bookings/:id', requireRideOpen, (req, res) => {
  if (!req.user) return fail(res, 401, 'auth_required', 'Please sign in first.');
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  const viewer = req.user;
  const allowed =
    viewer.id === booking.business_id ||
    viewer.id === booking.selected_driver_id ||
    (booking.offers || []).some((offer) => offer.driver_id === viewer.id) ||
    viewer.role === 'admin' ||
    viewer.role === 'owner';
  if (!allowed) return fail(res, 403, 'forbidden', 'This booking is not available to you.');
  if (viewer.role === 'admin' && !inScope(viewer, booking)) {
    return fail(res, 403, 'out_of_scope', 'This booking is outside your assigned area.');
  }
  res.json({ booking: bookingView(booking, viewer) });
});

router.post('/bookings/:id/offers', requireRideOpen, requireRole('worker'), (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  if (!['created', 'offers'].includes(booking.status)) {
    return fail(res, 409, 'wrong_stage', 'This booking is no longer open for offers.');
  }
  if (!eligibleDriver(req.user, booking)) {
    return fail(res, 403, 'not_eligible', 'You are not approved for this booking.');
  }
  const body = req.body || {};
  const vehicleName = str(body.vehicle_name, 120);
  // The driver's offer form asks for two things only: price and vehicle name.
  // The category is the booking's own category, which this driver has already
  // been approved for (eligibility was checked above), so it is optional here
  // and defaults to that value instead of being a third form field.
  const vehicleCategory = str(body.vehicle_category, 40) || booking.vehicle_category;
  const price = roundMoney(body.price);
  if (!vehicleName) return fail(res, 400, 'missing_vehicle', 'Enter your vehicle name or model.');
  if (!VEHICLE_CATEGORIES.includes(vehicleCategory)) {
    return fail(res, 400, 'invalid_category', 'Choose a valid vehicle category.');
  }
  if (vehicleCategory !== booking.vehicle_category) {
    return fail(res, 400, 'category_mismatch', 'Your vehicle category must match the booking.');
  }
  const profile = driverProfile(req.user.id) || {};
  const approved = Array.isArray(profile.vehicle_categories) ? profile.vehicle_categories : [];
  if (!approved.includes(vehicleCategory)) {
    return fail(res, 403, 'category_not_approved', 'An admin has not approved you for that vehicle category.');
  }
  if (!(price > 0)) return fail(res, 400, 'invalid_price', 'Enter the price you offer for this booking.');

  if (!Array.isArray(booking.offers)) booking.offers = [];
  const existing = booking.offers.find((offer) => offer.driver_id === req.user.id);
  if (existing) {
    existing.vehicle_name = vehicleName;
    existing.vehicle_category = vehicleCategory;
    existing.price = price;
    existing.updated_at = nowIso();
  } else {
    booking.offers.push({
      id: crypto.randomUUID(),
      driver_id: req.user.id,
      driver_name: req.user.full_name,
      vehicle_name: vehicleName,
      vehicle_category: vehicleCategory,
      price,
      withdrawn: false,
      created_at: nowIso(),
      updated_at: nowIso()
    });
  }
  if (booking.status === 'created') pushEvent(booking, 'offers', req.user);
  else booking.updated_at = nowIso();

  // The business hears about every offer straight away. This is what makes an
  // offer "reach" the dashboard: the bell, the badge and the offer list all
  // update from this record instead of waiting for a manual refresh.
  notify(
    booking.business_id,
    existing ? 'Driver updated their offer' : 'New driver offer received',
    `${vehicleName} — ${price} ${booking.currency} · ${booking.ref}`,
    '#/business/bookings',
    { kind: 'offer', booking_id: booking.id }
  );
  notifyRoles(['admin', 'owner'], {
    title: 'New driver offer submitted',
    body: `${vehicleName} — ${price} ${booking.currency} · ${booking.ref}`,
    link: '#/admin/bookings',
    kind: 'offer',
    booking_id: booking.id
  });

  persist();
  res.status(201).json({ booking: bookingView(booking, req.user) });
});

/** Selected driver accepts — this is the only way a booking is confirmed. */
router.post('/bookings/:id/accept', requireRideOpen, requireRole('worker'), (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  if (booking.selected_driver_id !== req.user.id) {
    return fail(res, 403, 'not_selected', 'You were not selected for this booking.');
  }
  // Selection now confirms the booking, so acceptance stays idempotent for any
  // client or record that still sends it — including rides already under way.
  const CONFIRMED_OR_LATER = [
    'confirmed',
    'pickup',
    'dropoff',
    'complete_order',
    'paid',
    'completed'
  ];
  if (CONFIRMED_OR_LATER.includes(booking.status)) {
    return res.json({ booking: bookingView(booking, req.user) });
  }
  if (booking.status !== 'selected') {
    return fail(res, 409, 'wrong_stage', 'This booking is not waiting for your acceptance.');
  }
  pushEvent(booking, 'confirmed', req.user);
  notify(
    booking.business_id,
    'Booking confirmed',
    `${booking.ref}: your driver accepted. Contact details are now available.`,
    '#/business/bookings',
    { kind: 'confirmed', booking_id: booking.id }
  );
  notifyRoles(['admin', 'owner'], {
    title: 'Booking confirmed',
    body: `${booking.ref} · ${booking.business_name || 'Business'} → ${req.user.full_name || 'Driver'}`,
    link: '#/admin/bookings',
    kind: 'confirmed',
    booking_id: booking.id
  });
  persist();
  res.json({ booking: bookingView(booking, req.user) });
});

const STAGE_ACTION = {
  pickup: {
    from: 'confirmed',
    froms: ['confirmed', 'selected'],
    to: 'pickup',
    error: 'Confirm the booking before pickup.'
  },
  dropoff: { from: 'pickup', to: 'dropoff', error: 'Confirm pickup before drop-off.' },
  'complete-order': { from: 'dropoff', to: 'complete_order', error: 'Confirm drop-off before completing the order.' }
};

for (const [path, rule] of Object.entries(STAGE_ACTION)) {
  router.post(`/bookings/:id/${path}`, requireRideOpen, requireRole('worker'), (req, res) => {
    const booking = findBooking(req.params.id);
    if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
    if (booking.selected_driver_id !== req.user.id) {
      return fail(res, 403, 'not_selected', 'You are not the assigned driver.');
    }
    const allowedFrom = rule.froms || [rule.from];
    if (!allowedFrom.includes(booking.status)) {
      return fail(res, 409, 'wrong_stage', rule.error);
    }
    pushEvent(booking, rule.to, req.user);
    notify(
      booking.business_id,
      `Booking update — ${STATUS_LABELS[rule.to] || rule.to}`,
      `${booking.ref} · ${booking.pickup} → ${booking.destination}`,
      '#/business/bookings',
      { kind: 'status', booking_id: booking.id }
    );
    if (rule.to === 'complete_order') {
      notify(
        booking.business_id,
        'Order completed',
        `${booking.ref}: record the payment to finish the booking.`,
        '#/business/bookings'
      );
    }
    persist();
    res.json({ booking: bookingView(booking, req.user) });
  });
}

/* ------------------------------------------------------------------ payment */

/**
 * Payment is recorded by the business after the ride is finished. Commission is
 * taken from the owner's current setting, and the remainder is what the driver
 * receives. The booking only reaches 'completed' after payment exists.
 */
router.post('/bookings/:id/payment', requireRideOpen, bookingPayer, (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  if (booking.status !== 'complete_order') {
    return fail(res, 409, 'wrong_stage', 'Pickup, drop-off and order completion must be finished before payment.');
  }
  if (booking.payment && booking.payment.status === 'received') {
    return fail(res, 409, 'already_paid', 'This booking is already paid.');
  }
  const body = req.body || {};
  const amount = roundMoney(body.amount === undefined || body.amount === '' ? booking.selected_price : body.amount);
  const reference = str(body.reference, 80);
  const method = str(body.method, 40) || 'bank_transfer';
  if (!(amount > 0)) return fail(res, 400, 'invalid_amount', 'Enter the amount received.');
  if (!reference) return fail(res, 400, 'missing_reference', 'Enter the transaction reference.');

  const commission = currentCommission();
  const rate = Number(commission.rate) || 0;
  const commissionAmount = round2((amount * rate) / 100);
  // The driver always receives the full fare the customer paid. The platform
  // commission is a separate accounting record and is never subtracted from
  // the driver's amount, so payable equals the amount received.
  const payable = round2(amount);

  booking.payment = {
    amount,
    currency: booking.currency,
    commission_rate: rate,
    commission_amount: commissionAmount,
    payable_amount: payable,
    payer: commission.payer || 'business',
    status: 'received',
    reference,
    method,
    received_at: nowIso(),
    recorded_by: req.user.id
  };
  pushEvent(booking, 'paid', req.user);

  const driverUser = data().users.find((u) => u.id === booking.selected_driver_id) || null;
  // Compact commission record — kept even at 0% for a complete audit trail.
  if (!Array.isArray(data().commissions)) data().commissions = [];
  data().commissions.unshift({
    id: crypto.randomUUID(),
    doc_type: 'booking',
    doc_id: booking.id,
    ref: booking.ref,
    amount,
    currency: booking.currency,
    rate,
    commission_amount: commissionAmount,
    payer: commission.payer || 'business',
    worker_id: booking.selected_driver_id,
    worker_name: driverUser ? driverUser.full_name || '' : '',
    vehicle_name: booking.selected_vehicle || '',
    business_id: booking.business_id,
    business_name: booking.business_name || '',
    country: booking.country || '',
    city: booking.city || '',
    recorded_by: req.user.id,
    created_at: nowIso()
  });

  if (booking.selected_driver_id) {
    notify(
      booking.selected_driver_id,
      'Payment received',
      `${booking.ref}: ${amount} ${booking.currency} received.`,
      '#/worker/bookings',
      { kind: 'payment', booking_id: booking.id }
    );
  }
  notifyRoles(['admin', 'owner'], {
    title: commissionAmount > 0 ? 'Payment and commission recorded' : 'Payment recorded',
    body: `${booking.ref} · ${amount} ${booking.currency} · commission ${commissionAmount} ${booking.currency} (${rate}%)`,
    link: '#/admin/bookings',
    kind: 'payment',
    booking_id: booking.id
  });
  persist();
  res.json({ booking: bookingView(booking, req.user) });
});

/** Final step: only after payment exists. */
router.post('/bookings/:id/finalize', requireRideOpen, (req, res) => {
  if (!req.user) return fail(res, 401, 'auth_required', 'Please sign in first.');
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'Booking not found.');
  const isBusiness = req.user.id === booking.business_id;
  const isDriver = req.user.id === booking.selected_driver_id;
  if (!isBusiness && !isDriver && req.user.role !== 'admin' && req.user.role !== 'owner') {
    return fail(res, 403, 'forbidden', 'You cannot finalize this booking.');
  }
  if (booking.status !== 'paid') {
    return fail(res, 409, 'wrong_stage', 'Payment must be recorded before the booking is completed.');
  }
  pushEvent(booking, 'completed', req.user);
  persist();
  res.json({ booking: bookingView(booking, req.user) });
});

/* -------------------------------------------------------------------- admin */

router.get('/admin/drivers', requireRole('admin', 'owner'), (req, res) => {
  const db = data();
  const rows = db.users
    .filter((u) => u.role === 'worker')
    .map((u) => {
      const profile = driverProfile(u.id) || {};
      return {
        id: u.id,
        full_name: u.full_name,
        phone: u.phone,
        email: u.email,
        status: u.status,
        country: profile.country || '',
        city: profile.city || '',
        vehicle_name: profile.vehicle_name || '',
        booking_approved: profile.booking_approved === true,
        available: profile.available !== false,
        vehicle_categories: Array.isArray(profile.vehicle_categories) ? profile.vehicle_categories : [],
        ride_booking_enabled: u.ride_booking_enabled === true
      };
    })
    .filter((row) => inScope(req.user, row));
  res.json({ drivers: rows, categories: VEHICLE_CATEGORIES });
});

router.patch('/admin/drivers/:id/booking', requireRole('admin', 'owner'), async (req, res) => {
  const db = data();
  const user = db.users.find((u) => u.id === req.params.id && u.role === 'worker');
  if (!user) return fail(res, 404, 'not_found', 'Driver not found.');
  // Create the profile when the account predates it instead of answering 404:
  // the driver exists, so an admin must be able to assign their categories.
  const profile = ensureWorkerProfile(user);
  if (!inScope(req.user, { country: profile.country, city: profile.city })) {
    return fail(res, 403, 'out_of_scope', 'This driver is outside your assigned area.');
  }
  const body = req.body || {};
  if (body.booking_approved !== undefined) {
    profile.booking_approved = Boolean(body.booking_approved);
    user.ride_booking_enabled = Boolean(body.booking_approved);
  }
  // An explicit switch wins over the approval shorthand, so an admin can pause a
  // driver for bookings without clearing their approved categories.
  if (body.ride_booking_enabled !== undefined) {
    user.ride_booking_enabled = Boolean(body.ride_booking_enabled);
  }
  if (body.available !== undefined) profile.available = Boolean(body.available);
  if (body.vehicle_categories !== undefined) {
    const list = Array.isArray(body.vehicle_categories)
      ? body.vehicle_categories
      : String(body.vehicle_categories).split(',');
    profile.vehicle_categories = [...new Set(list.map((c) => str(c, 40)).filter((c) => VEHICLE_CATEGORIES.includes(c)))];
  }
  if (body.vehicle_name !== undefined) profile.vehicle_name = str(body.vehicle_name, 120);
  // Persist before answering: the categories and availability must reach storage
  // before the dashboard reports them as saved.
  const saved = await flushNow();
  if (!saved.ok) {
    return fail(res, 503, 'storage_failed', `Driver settings could not be saved: ${saved.error}`);
  }
  res.json({
    driver: {
      id: user.id,
      booking_approved: profile.booking_approved === true,
      available: profile.available !== false,
      vehicle_categories: profile.vehicle_categories || [],
      ride_booking_enabled: user.ride_booking_enabled === true
    }
  });
});

router.get('/admin/bookings', requireRole('admin'), (req, res) => {
  const list = scopedBookings(req.user)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((b) => bookingView(b, req.user));
  res.json({ bookings: list, statuses: STATUS_LABELS });
});

router.get('/admin/payments', requireRole('admin'), (req, res) => {
  const rows = scopedBookings(req.user)
    .filter((b) => b.payment)
    .map((b) => ({
      booking_id: b.id,
      ref: b.ref,
      date: b.payment.received_at,
      business_name: b.business_name || '',
      driver_name: b.selected_vehicle || '',
      amount: b.payment.amount,
      currency: b.payment.currency,
      rate: b.payment.commission_rate,
      commission_amount: b.payment.commission_amount,
      payable_amount: b.payment.payable_amount,
      reference: b.payment.reference,
      status: b.payment.status
    }));
  res.json({ payments: rows });
});

/* -------------------------------------------------------------------- owner */

const BOOKING_MODES = ['book_car', 'special_services'];

async function saveBookingSettings(patch) {
  await saveSettings(patch);
  // persist() alone is fire-and-forget, so wait for the real write when the
  // storage layer exposes it and report a genuine failure instead of "saved".
  const flushed = typeof flushNow === 'function' ? await flushNow() : { ok: true };
  return flushed && flushed.ok === false ? flushed : { ok: true };
}

// The switch itself stays permanently reachable for the owner and for an
// authorised admin; only the historical-booking endpoints below stay owner-only.
router.get('/owner/booking-mode', requireRole('owner', 'admin'), (req, res) => {
  res.json({ mode: bookingMode(), options: BOOKING_MODES });
});

router.patch('/owner/booking-mode', requireRole('owner', 'admin'), async (req, res) => {
  const mode = String((req.body && req.body.mode) || '').trim();
  if (!BOOKING_MODES.includes(mode)) {
    return fail(res, 400, 'invalid_mode', 'Choose either Book a Car or Special Feature.');
  }
  const stamp = { mode, updated_at: new Date().toISOString(), updated_by: req.user.id };
  data().settings.bookingButton = stamp;
  const saved = await saveBookingSettings({ bookingButton: stamp });
  if (!saved.ok) {
    return fail(res, 503, 'storage_failed', 'The setting could not be saved. Please try again.');
  }
  res.json({ mode, options: BOOKING_MODES, message: `Booking button set to ${mode === 'book_car' ? 'Book a Car' : 'Special Feature'}.` });
});

/** Owner-only archive: every stored booking, newest first. */
router.get('/owner/bookings/archive', requireRole('owner'), (req, res) => {
  const rows = (data().rideBookings || [])
    .filter((booking) => booking && booking.id)
    .map((booking) => ({
      id: booking.id,
      reference: booking.reference || booking.id,
      status: booking.status || '',
      business: booking.business_name || '',
      driver: booking.driver_name || '',
      vehicle: booking.vehicle_name || '',
      price: booking.agreed_price != null ? booking.agreed_price : booking.total_amount,
      currency: (booking.payment && booking.payment.currency) || '',
      date: booking.date || '',
      created_at: booking.created_at || ''
    }))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  res.json({ bookings: rows, audit: (data().settings && data().settings.bookingAudit) || [] });
});

/** Owner-only: one stored booking in full, used by the archive editor. */
router.get('/owner/bookings/:id', requireRole('owner'), (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'That booking no longer exists.');
  res.json({ booking });
});

/**
 * Owner-only edit of a stored booking. Only the fields below can change; ids,
 * offers and payment records stay untouched so financial history stays intact.
 * The switch does not apply here: the owner manages the archive whether ride
 * booking is open or closed.
 */
const OWNER_EDITABLE_TEXT = [
  ['pickup', 200],
  ['destination', 200],
  ['requirements', 1000],
  ['details', 2000],
  ['business_name', 160],
  ['driver_name', 160],
  ['vehicle_name', 120],
  ['currency', 8]
];

router.patch('/owner/bookings/:id', requireRole('owner'), async (req, res) => {
  const booking = findBooking(req.params.id);
  if (!booking) return fail(res, 404, 'not_found', 'That booking no longer exists.');
  const body = req.body || {};
  const previous = {};
  const changed = {};

  if (body.status !== undefined) {
    const status = str(body.status, 40);
    if (!STATUS_LABELS[status]) return fail(res, 400, 'invalid_status', 'Choose a valid booking status.');
    previous.status = booking.status;
    booking.status = status;
    changed.status = status;
  }
  for (const [key, limit] of OWNER_EDITABLE_TEXT) {
    if (body[key] === undefined) continue;
    previous[key] = booking[key];
    booking[key] = str(body[key], limit);
    changed[key] = booking[key];
  }
  if (body.date !== undefined) {
    const date = str(body.date, 10);
    if (!validDate(date)) return fail(res, 400, 'invalid_date', 'Use the date format YYYY-MM-DD.');
    previous.date = booking.date;
    booking.date = date;
    changed.date = date;
  }
  if (body.time !== undefined) {
    const time = str(body.time, 5);
    if (!validTime(time)) return fail(res, 400, 'invalid_time', 'Use the time format HH:MM.');
    previous.time = booking.time;
    booking.time = time;
    changed.time = time;
  }
  if (body.vehicle_category !== undefined) {
    const category = str(body.vehicle_category, 40);
    if (category && !VEHICLE_CATEGORIES.includes(category)) {
      return fail(res, 400, 'invalid_category', 'Choose one of the vehicle categories.');
    }
    previous.vehicle_category = booking.vehicle_category;
    booking.vehicle_category = category;
    changed.vehicle_category = category;
  }
  if (body.agreed_price !== undefined && body.agreed_price !== '') {
    const price = roundMoney(body.agreed_price);
    if (!(price >= 0)) return fail(res, 400, 'invalid_price', 'Enter a valid agreed price.');
    previous.agreed_price = booking.agreed_price;
    booking.agreed_price = price;
    changed.agreed_price = price;
  }

  if (!Object.keys(changed).length) {
    return fail(res, 400, 'nothing_to_update', 'Change at least one booking detail.');
  }

  booking.updated_at = new Date().toISOString();
  const settings = data().settings;
  const audit = Array.isArray(settings.bookingAudit) ? settings.bookingAudit : [];
  audit.unshift({
    action: 'booking_edited',
    booking_id: booking.id,
    reference: booking.reference || booking.id,
    changes: changed,
    by: req.user.id,
    at: booking.updated_at
  });
  settings.bookingAudit = audit.slice(0, 500);

  const saved = await flushNow();
  if (!saved || !saved.ok) {
    // A failed write must never look like a successful edit.
    Object.assign(booking, previous);
    settings.bookingAudit = audit.slice(1);
    return fail(res, 503, 'storage_failed', 'The booking could not be saved. Please try again.');
  }
  res.json({ booking, changes: changed });
});

/** Owner-only: delete several historical bookings in one confirmed action. */
router.post('/owner/bookings/delete-bulk', requireRole('owner'), async (req, res) => {
  const ids = Array.isArray((req.body || {}).ids)
    ? req.body.ids.map((id) => str(id, 80)).filter(Boolean)
    : [];
  if (!ids.length) return fail(res, 400, 'no_selection', 'Select at least one booking.');

  const db = data();
  const rows = db.rideBookings || [];
  const removed = [];
  for (const id of ids) {
    const index = rows.findIndex((booking) => booking && booking.id === id);
    if (index === -1) continue;
    removed.push({ booking: rows[index], index });
    rows.splice(index, 1);
  }
  if (!removed.length) return fail(res, 404, 'not_found', 'None of those bookings exist.');

  const settings = db.settings;
  const audit = Array.isArray(settings.bookingAudit) ? settings.bookingAudit : [];
  const at = new Date().toISOString();
  for (const item of removed) {
    const booking = item.booking;
    audit.unshift({
      action: 'booking_deleted',
      booking_id: booking.id,
      reference: booking.reference || booking.id,
      status: booking.status || '',
      business_id: booking.business_id || null,
      driver_id: booking.selected_driver_id || null,
      amount: booking.agreed_price != null ? booking.agreed_price : (booking.payment && booking.payment.total) || null,
      by: req.user.id,
      at,
      bulk: true
    });
  }
  settings.bookingAudit = audit.slice(0, 500);

  const saved = await flushNow();
  if (!saved || !saved.ok) {
    // Restore every removed row so a failed write cannot lose bookings.
    for (const item of [...removed].sort((a, b) => a.index - b.index)) {
      rows.splice(item.index, 0, item.booking);
    }
    settings.bookingAudit = audit.slice(removed.length);
    return fail(res, 503, 'storage_failed', 'The bookings could not be deleted. Please try again.');
  }
  res.json({ deleted: removed.map((item) => item.booking.id), audit: settings.bookingAudit.slice(0, 20) });
});

/** Owner-only hard delete of one historical booking, with an audit entry. */
router.delete('/owner/bookings/:id', requireRole('owner'), async (req, res) => {
  const db = data();
  const rows = db.rideBookings || [];
  const index = rows.findIndex((booking) => booking && booking.id === req.params.id);
  if (index === -1) return fail(res, 404, 'not_found', 'That booking no longer exists.');

  const [removed] = rows.splice(index, 1);
  const settings = db.settings;
  const audit = Array.isArray(settings.bookingAudit) ? settings.bookingAudit : [];
  audit.unshift({
    action: 'booking_deleted',
    booking_id: removed.id,
    reference: removed.reference || removed.id,
    status: removed.status || '',
    business_id: removed.business_id || null,
    driver_id: removed.selected_driver_id || null,
    amount: removed.agreed_price != null ? removed.agreed_price : (removed.payment && removed.payment.total) || null,
    by: req.user.id,
    at: new Date().toISOString()
  });
  settings.bookingAudit = audit.slice(0, 500);
  // flushNow writes the whole store (bookings and settings) and reports a real
  // failure, so a deleted booking can never reappear after a reload.
  const saved = await flushNow();
  if (!saved || !saved.ok) {
    // Put the booking back so a failed write can never look like a deletion.
    rows.splice(index, 0, removed);
    settings.bookingAudit = audit.slice(1);
    return fail(res, 503, 'storage_failed', 'The booking could not be deleted. Please try again.');
  }
  res.json({ deleted: removed.id, audit: settings.bookingAudit.slice(0, 20) });
});

router.get('/owner/platform', requireRole('owner'), (req, res) => {
  const db = data();
  const bookings = (db.rideBookings || []).filter((b) => isBookingRecord(b));
  const paid = bookings.filter((b) => b.payment);
  const byCurrency = new Map();
  for (const booking of paid) {
    const key = booking.payment.currency || '—';
    const row = byCurrency.get(key) || { currency: key, bookings: 0, gross: 0, commission: 0, payable: 0 };
    row.bookings += 1;
    row.gross = round2(row.gross + (Number(booking.payment.amount) || 0));
    row.commission = round2(row.commission + (Number(booking.payment.commission_amount) || 0));
    row.payable = round2(row.payable + (Number(booking.payment.payable_amount) || 0));
    byCurrency.set(key, row);
  }
  const statusCounts = {};
  for (const booking of bookings) {
    statusCounts[booking.status] = (statusCounts[booking.status] || 0) + 1;
  }
  res.json({
    commission_setting: currentCommission(),
    accounts: {
      owner: db.users.filter((u) => u.role === 'owner').length,
      admins: db.users.filter((u) => u.role === 'admin').length,
      businesses: db.users.filter((u) => u.role === 'business').length,
      drivers: db.users.filter((u) => u.role === 'worker').length
    },
    bookings: { total: bookings.length, by_status: statusCounts },
    money: [...byCurrency.values()],
    recent_payments: paid
      .sort((a, b) => new Date(b.payment.received_at) - new Date(a.payment.received_at))
      .slice(0, 20)
      .map((b) => ({
        ref: b.ref,
        date: b.payment.received_at,
        business_name: b.business_name,
        amount: b.payment.amount,
        currency: b.payment.currency,
        rate: b.payment.commission_rate,
        commission_amount: b.payment.commission_amount,
        payable_amount: b.payment.payable_amount,
        reference: b.payment.reference
      }))
  });
});

/** Owner creates an admin directly with an explicit scope. */
router.post('/owner/admins/create', requireRole('owner'), (req, res) => {
  const db = data();
  const body = req.body || {};
  const email = str(body.email, 160).toLowerCase();
  const fullName = str(body.full_name, 120);
  const password = String(body.password || '');
  if (!isEmail(email)) return fail(res, 400, 'invalid_email', 'Enter a valid email address.');
  if (!fullName) return fail(res, 400, 'missing_name', 'Enter the admin name.');
  if (password.length < 10) return fail(res, 400, 'weak_password', 'Use a password of at least 10 characters.');
  if (db.users.some((u) => u.email === email)) {
    return fail(res, 409, 'email_taken', 'Another account already uses that email.');
  }
  const user = {
    id: crypto.randomUUID(),
    role: 'admin',
    full_name: fullName,
    email,
    phone: str(body.phone, 40),
    password_hash: hashPassword(password),
    status: 'active',
    admin_scope: normalizeScope(body.scope),
    session_epoch: 0,
    created_at: nowIso(),
    approved_at: nowIso(),
    created_by: req.user.id
  };
  db.users.push(user);
  persist();
  res.status(201).json({
    admin: { id: user.id, email: user.email, full_name: user.full_name, admin_scope: user.admin_scope }
  });
});

/** Owner changes an admin's scope or suspends/reactivates the account. */
router.patch('/owner/admins/:id/access', requireRole('owner'), (req, res) => {
  const db = data();
  const admin = db.users.find((u) => u.id === req.params.id && u.role === 'admin');
  if (!admin) return fail(res, 404, 'not_found', 'Admin account not found.');
  const body = req.body || {};
  if (body.scope !== undefined) admin.admin_scope = normalizeScope(body.scope);
  if (body.status !== undefined) {
    const status = str(body.status, 20);
    if (!['active', 'suspended'].includes(status)) {
      return fail(res, 400, 'invalid_status', 'Choose active or suspended.');
    }
    admin.status = status;
    admin.session_epoch = (Number(admin.session_epoch) || 0) + 1;
  }
  if (body.full_name !== undefined) admin.full_name = str(body.full_name, 120) || admin.full_name;
  persist();
  res.json({
    admin: { id: admin.id, full_name: admin.full_name, status: admin.status, admin_scope: admin.admin_scope }
  });
});

/** Owner-only list of administrators. The owner account itself is never included. */
router.get('/owner/admins/list', requireRole('owner'), (req, res) => {
  const admins = data()
    .users.filter((u) => u.role === 'admin')
    .map((u) => ({
      id: u.id,
      full_name: u.full_name,
      email: u.email,
      status: u.status,
      admin_scope: u.admin_scope || { level: 'none' },
      created_at: u.created_at
    }));
  res.json({ admins });
});

export default router;
