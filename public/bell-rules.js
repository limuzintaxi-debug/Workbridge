/**
 * BELL SOUND RULES — the small, pure part of the notification bell.
 *
 * Kept free of DOM, audio and network code so the rules that matter can be
 * checked directly:
 *   • only a genuinely new notification may make a sound;
 *   • a ride booking rings the bell once, never twice for the same booking;
 *   • notifications switched OFF silence everything;
 *   • history that was already on screen stays silent.
 *
 * The existing bell (notify.js) imports these helpers; no second notification
 * system, preference or feed is created here.
 */

// Same titles the existing bell already treats as a ride booking event.
export const RIDE_ALERT = /new booking request|confirm this booking|booking confirmed/i;

export const isRideAlert = (row) => Boolean(row) && RIDE_ALERT.test(String(row.title || ''));

/** Stable key for a booking notification: the booking itself, else the row id. */
export const bookingKey = (row) => {
  if (!row) return '';
  return row.booking_id || row.id || '';
};

/**
 * Rows the bell has not announced yet. The first poll of a page records the
 * history already on screen, so opening the app — or switching pages — never
 * replays a sound for something the user has already seen.
 */
export function freshRows(rows, announced) {
  const fresh = [];
  for (const row of rows || []) {
    if (!row || !row.id || announced.has(row.id)) continue;
    fresh.push(row);
  }
  return fresh;
}

/**
 * What to play for one batch of new notifications:
 *   ring  — a ride booking this worker has not been alerted about yet;
 *   chime — another new notification (chat, offer), which keeps the existing
 *           behaviour instead of changing notification types;
 *   keys  — booking keys to remember, so one booking can never ring twice.
 * With notifications OFF nothing is returned at all; the visual bell, badge and
 * list are handled by the caller and stay on.
 */
export function soundPlan(fresh, sounded, soundOn) {
  const rows = fresh || [];
  if (!soundOn || !rows.length) return { ring: false, chime: false, keys: [] };

  const keys = [];
  for (const row of rows) {
    if (!isRideAlert(row)) continue;
    const key = bookingKey(row);
    if (key && !sounded.has(key) && !keys.includes(key)) keys.push(key);
  }
  if (keys.length) return { ring: true, chime: false, keys };
  // A booking whose sound already played, together with other new events, may
  // still chime for those events — but never ring for that booking again.
  if (rows.some((row) => !isRideAlert(row))) return { ring: false, chime: true, keys: [] };
  return { ring: false, chime: false, keys: [] };
}
