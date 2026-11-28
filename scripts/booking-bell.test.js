#!/usr/bin/env node
/**
 * Worker notification bell rules.
 *
 * The audible part of the bell is browser audio, but everything that decides
 * whether it rings is pure and checked here: one bell per new ride booking,
 * silence for history and for notifications switched OFF, and no second sound
 * for a booking that has already rung.
 *
 * Run with: node scripts/booking-bell.test.js
 */
import assert from 'node:assert/strict';
import { freshRows, soundPlan, isRideAlert, bookingKey } from '../public/bell-rules.js';

let passed = 0;
const ok = (label) => {
  passed += 1;
  console.log(`  ok   ${label}`);
};

const bookingRow = (id, bookingId, title = 'New booking request') => ({
  id,
  booking_id: bookingId,
  title,
  body: 'Al Quoz → Dubai Marina',
  link: '#/worker/bookings',
  kind: 'booking'
});

console.log('\nWORKBRIDGE booking bell test\n');

// A new ride booking rings the bell exactly once.
{
  const plan = soundPlan([bookingRow('n1', 'b1')], new Set(), true);
  assert.deepEqual(plan, { ring: true, chime: false, keys: ['b1'] });
  ok('a new ride booking rings the bell');
}

// Notifications OFF: no bell and no chime, while visual alerts stay on.
{
  const plan = soundPlan([bookingRow('n2', 'b2')], new Set(), false);
  assert.deepEqual(plan, { ring: false, chime: false, keys: [] });
  ok('notifications OFF plays no sound at all');
}

// Notifications ON allows the sound again for a booking not yet announced.
{
  const plan = soundPlan([bookingRow('n3', 'b3')], new Set(), true);
  assert.equal(plan.ring, true);
  ok('notifications ON allows the bell again');
}

// The same booking never rings twice, even for a later event on that booking.
{
  const sounded = new Set(['b4']);
  const plan = soundPlan([bookingRow('n4', 'b4', 'Booking confirmed')], sounded, true);
  assert.equal(plan.ring, false);
  ok('one sound per booking: a second event never rings again');
}

// Two rows for one booking in the same poll produce a single bell and one key.
{
  const plan = soundPlan([bookingRow('n5', 'b5'), bookingRow('n6', 'b5')], new Set(), true);
  assert.deepEqual(plan.keys, ['b5']);
  assert.equal(plan.ring, true);
  ok('duplicate rows for one booking produce a single bell');
}

// A booking notification without a booking id still rings, keyed by its row id.
{
  const row = { id: 'n7', title: 'New booking request', kind: 'general' };
  assert.equal(isRideAlert(row), true);
  assert.equal(bookingKey(row), 'n7');
  const plan = soundPlan([row], new Set(), true);
  assert.deepEqual(plan.keys, ['n7']);
  ok('a booking notification without a booking id still rings once');
}

// History already on screen (first load, page switch, refresh) stays silent.
{
  const announced = new Set(['n8']);
  const fresh = freshRows([bookingRow('n8', 'b8')], announced);
  assert.equal(fresh.length, 0);
  assert.equal(soundPlan(fresh, new Set(), true).ring, false);
  ok('old notifications and refreshes never ring');
}

// Chat keeps the existing soft chime and never rings the booking bell.
{
  const chat = { id: 'n9', booking_id: 'b9', title: 'New message from Ali', kind: 'chat' };
  const plan = soundPlan([chat], new Set(), true);
  assert.equal(plan.ring, false);
  assert.equal(plan.chime, true);
  ok('chat messages keep the existing chime, not the booking bell');
}

// An offer notification is not a booking request: no bell.
{
  const offer = { id: 'n10', booking_id: 'b10', title: 'Driver updated their offer', kind: 'offer' };
  const plan = soundPlan([offer], new Set(), true);
  assert.equal(plan.ring, false);
  ok('an offer notification does not ring the booking bell');
}

// An empty poll is silent.
{
  assert.deepEqual(soundPlan([], new Set(), true), { ring: false, chime: false, keys: [] });
  ok('an empty poll plays nothing');
}

console.log(`\n  ${passed} checks passed\n`);
