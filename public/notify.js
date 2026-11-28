/**
 * NOTIFICATION BELL, SOUND AND WEB PUSH.
 *
 * The bell is one component shared by every signed-in dashboard. It polls the
 * unread count, so it keeps working without push permission, and it plays a
 * short two-tone chime (generated in the browser, no audio file to download)
 * when the unread count grows.
 *
 * The sound preference is stored per user on the server, so it survives logout,
 * a new device and a server restart. Visual notifications stay on when the
 * sound is muted.
 *
 * Push is best effort: an installed PWA on a browser that supports Web Push gets
 * a tickle from the service worker; where the platform does not support it, the
 * bell and the in-app sound still work and nothing is claimed to be delivered.
 */
import { api } from './api.js';
import { esc, fmtDateTime, toast } from './ui.js';
import { freshRows, soundPlan } from './bell-rules.js?v=1';

let started = false;
let timer = null;
let soundOn = true;
// Notification ids already announced. Keeping them here means a repeated poll of
// the same rows — or a reload that lists yesterday's notifications — never plays
// a second sound or opens a second chat popup for the same event.
const announced = new Set();
// Bookings whose bell has already rung. One booking produces several rows over
// its life (request, selection, confirmation); this keeps it to one sound.
const sounded = new Set();
let seeded = false;
let audioContext = null;
// Mobile browsers only allow audio after a real gesture. Once unlocked we
// remember it, so the worker is never asked to enable the sound again.
let audioUnlocked = false;
let audioArmed = false;
let ringCount = 0;
const AUDIO_FLAG = 'wb:bell-audio';

// Poll often enough that a new booking or message is noticed while the driver is
// using the app, without turning the bell into a busy loop.
const POLL_MS = 5000;

/** Bell button + slide-down list. Safe to re-render: listeners are delegated. */
export function bellHtml() {
  return `<div class="bell" id="notif-bell">
    <button type="button" class="bell-btn" data-bell-toggle aria-label="Notifications" aria-expanded="false">
      <span aria-hidden="true">&#128276;</span>
      <span class="bell-badge" data-bell-badge hidden>0</span>
    </button>
    <div class="bell-panel" data-bell-panel hidden>
      <div class="bell-head">
        <strong>Notifications</strong>
        <button type="button" class="link-btn" data-bell-readall>Mark all read</button>
      </div>
      <label class="bell-sound">
        <input type="checkbox" data-bell-sound checked />
        <span>Notification sound</span>
      </label>
      <div class="bell-list" data-bell-list><div class="empty">Loading&hellip;</div></div>
    </div>
  </div>`;
}

function audioCtx() {
  if (audioContext) return audioContext;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  try {
    audioContext = new Ctx();
  } catch {
    audioContext = null;
  }
  return audioContext;
}

function rememberUnlocked() {
  audioUnlocked = true;
  try {
    localStorage.setItem(AUDIO_FLAG, '1');
  } catch {
    // Private mode: the sound still works for this session.
  }
  paintAudio();
}

/**
 * Unlock audio inside a real user gesture. Chrome and mobile Safari refuse to
 * start an AudioContext created outside one, so the first tap or key press of
 * the session runs a silent zero-length blip. Nothing is prompted, no extra
 * button is added, and the existing sound preference is untouched.
 */
export function unlockBellAudio() {
  if (audioUnlocked) return true;
  const ctx = audioCtx();
  if (!ctx) return false;
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Some browsers dislike a zero-length buffer; resume() below still counts.
  }
  if (ctx.state === 'running') {
    rememberUnlocked();
    return true;
  }
  ctx
    .resume()
    .then(() => {
      if (ctx.state === 'running') rememberUnlocked();
    })
    .catch(() => {});
  return false;
}

/** Arm the unlock on the first interaction of this page load, then stand down. */
function armAudio() {
  if (audioArmed) return;
  audioArmed = true;
  const detach = () => {
    document.removeEventListener('pointerdown', gesture, true);
    document.removeEventListener('keydown', gesture, true);
    document.removeEventListener('touchstart', gesture, true);
  };
  function gesture() {
    if (audioUnlocked || unlockBellAudio()) detach();
  }
  document.addEventListener('pointerdown', gesture, true);
  document.addEventListener('keydown', gesture, true);
  document.addEventListener('touchstart', gesture, true);
}

function chime() {
  const ctx = audioCtx();
  if (!ctx) return;
  const play = () => {
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // Two rising notes: audible without being intrusive.
    [
      { at: 0, hz: 880 },
      { at: 0.16, hz: 1180 }
    ].forEach(({ at, hz }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.22, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.24);
    });
  };
  if (ctx.state === 'running') play();
  else ctx.resume().then(play).catch(() => {});
}

/**
 * The ride booking bell: a short two-strike ring built from a triangle strike
 * plus two soft partials, so it reads as a bell on a phone speaker without
 * being loud. Generated in the browser — no audio file to download.
 */
function ringBell() {
  const ctx = audioCtx();
  if (!ctx) return false;
  const play = () => {
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    for (const at of [0, 0.2]) {
      [1046.5, 1568, 2093].forEach((hz, index) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = index === 0 ? 'triangle' : 'sine';
        osc.frequency.value = hz;
        gain.gain.setValueAtTime(0.0001, now + at);
        gain.gain.exponentialRampToValueAtTime(index === 0 ? 0.16 : 0.05, now + at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + at + (index === 0 ? 0.9 : 0.55));
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + at);
        osc.stop(now + at + 1);
      });
    }
  };
  if (ctx.state === 'running') {
    play();
    return true;
  }
  ctx.resume().then(play).catch(() => {});
  return false;
}

/** Live-check diagnostics: audio state and how many times the bell rang. */
function paintAudio() {
  const root = document.getElementById('notif-bell');
  if (!root) return;
  root.dataset.bellAudio = audioUnlocked ? 'unlocked' : 'locked';
  root.dataset.bellRings = String(ringCount);
}

function paintBadge(unread) {
  const badge = document.querySelector('[data-bell-badge]');
  if (!badge) return;
  const count = Number(unread) || 0;
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.hidden = count === 0;
  paintAudio();
}

function itemHtml(row) {
  return `<button type="button" class="bell-item${row.read ? '' : ' unread'}" data-notif-open="${esc(
    row.id
  )}" data-notif-link="${esc(row.link || '')}">
    <span class="bell-item-title">${esc(row.title)}</span>
    ${row.body ? `<span class="bell-item-body">${esc(row.body)}</span>` : ''}
    <span class="bell-item-time">${esc(fmtDateTime(row.created_at))}</span>
  </button>`;
}

function paintList(rows) {
  const list = document.querySelector('[data-bell-list]');
  if (!list) return;
  list.innerHTML = rows.length
    ? rows.map(itemHtml).join('')
    : '<div class="empty">No notifications yet.</div>';
}

function paintSound(on) {
  soundOn = on !== false;
  const box = document.querySelector('[data-bell-sound]');
  if (box) box.checked = soundOn;
}

/** The booking a chat notification belongs to: explicit field, or its link. */
const chatBookingId = (row) => {
  if (row && row.booking_id) return row.booking_id;
  const match = /^#\/chat\/([^/?]+)/.exec(String((row && row.link) || ''));
  return match ? match[1] : null;
};

// A ride that became available to a driver, or was assigned to them.
const BOOKING_ALERT = /new booking request|confirm this booking|booking confirmed/i;

/**
 * Announce what is genuinely new since the previous poll:
 *   • one chime per batch — never one per row, and never twice for one id;
 *   • a visible line plus `wb:booking-ping` for a new or newly assigned booking;
 *   • `wb:chat-ping` for a chat message, which opens the small chat popup.
 * The first poll only records the history already on screen, so opening a page
 * stays silent instead of replaying old events.
 */
function announceNew(rows) {
  if (!seeded) {
    seeded = true;
    for (const row of rows) if (row && row.id) announced.add(row.id);
    return;
  }
  const fresh = freshRows(rows, announced);
  for (const row of fresh) announced.add(row.id);
  if (!fresh.length) return;

  // One sound per batch. The booking bell rings only for a booking this worker
  // has not been alerted about yet; chat keeps the existing soft chime. With
  // notifications OFF nothing is played, while badge, toast and chat popup stay.
  const plan = soundPlan(fresh, sounded, soundOn);
  if (plan.ring) {
    ringCount += 1;
    ringBell();
    if (sounded.size > 500) sounded.clear();
    for (const key of plan.keys) sounded.add(key);
    paintAudio();
  } else if (plan.chime) {
    chime();
  }

  for (const row of fresh) {
    const bookingId = chatBookingId(row);
    if (row.kind === 'chat' || /^#\/chat\//.test(String(row.link || ''))) {
      if (bookingId) {
        window.dispatchEvent(
          new CustomEvent('wb:chat-ping', {
            detail: { bookingId, title: row.title, body: row.body }
          })
        );
      }
      continue;
    }
    if (BOOKING_ALERT.test(String(row.title || ''))) {
      toast(`${row.title}${row.body ? ` — ${row.body}` : ''}`);
      window.dispatchEvent(
        new CustomEvent('wb:booking-ping', {
          detail: { title: row.title, body: row.body, link: row.link }
        })
      );
    }
  }
}

async function refresh() {
  if (!document.getElementById('notif-bell')) return;
  let result;
  try {
    result = await api.get('/notifications?limit=40');
  } catch {
    return; // Signed out, or the page is mid-navigation.
  }
  paintBadge(result.unread);
  paintList(result.notifications || []);
  paintSound(result.sound);
  announceNew(result.notifications || []);
}

function closePanel() {
  const panel = document.querySelector('[data-bell-panel]');
  const button = document.querySelector('[data-bell-toggle]');
  if (panel) panel.hidden = true;
  if (button) button.setAttribute('aria-expanded', 'false');
}

/** One delegated listener + one poll timer, however often the bell re-renders. */
export function initNotifications() {
  if (started) {
    refresh({ announce: false });
    paintAudio();
    return;
  }
  started = true;

  // Mobile browsers only allow audio after a gesture: arm the unlock for the
  // first tap/keypress, and resume silently when the worker already enabled it.
  armAudio();
  try {
    if (localStorage.getItem(AUDIO_FLAG) === '1') unlockBellAudio();
  } catch {
    // Storage unavailable: armAudio still handles the first gesture.
  }
  paintAudio();

  document.addEventListener('click', async (event) => {
    const toggle = event.target.closest('[data-bell-toggle]');
    if (toggle) {
      const panel = document.querySelector('[data-bell-panel]');
      const open = panel && panel.hidden;
      if (panel) panel.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) refresh({ announce: false });
      return;
    }

    const readAll = event.target.closest('[data-bell-readall]');
    if (readAll) {
      readAll.disabled = true;
      try {
        await api.post('/notifications/read-all');
        await refresh({ announce: false });
      } catch {
        /* ignore */
      }
      readAll.disabled = false;
      return;
    }

    const item = event.target.closest('[data-notif-open]');
    if (item) {
      const id = item.dataset.notifOpen;
      const link = item.dataset.notifLink;
      try {
        await api.post(`/notifications/${id}/read`);
      } catch {
        /* still navigate */
      }
      closePanel();
      if (link) window.location.hash = link.replace(/^#/, '#');
      else refresh({ announce: false });
      return;
    }

    // Clicking outside the panel closes it.
    if (!event.target.closest('#notif-bell')) closePanel();
  });

  document.addEventListener('change', async (event) => {
    const box = event.target.closest('[data-bell-sound]');
    if (!box) return;
    const next = Boolean(box.checked);
    try {
      const saved = await api.patch('/notifications/prefs', { sound: next });
      paintSound(saved.sound);
      if (saved.sound) chime();
    } catch {
      box.checked = !next;
    }
  });

  timer = setInterval(() => refresh(), POLL_MS);
  if (timer.unref) timer.unref();

  // Coming back to the app checks at once instead of waiting for the next poll,
  // so a booking that arrived while the phone was locked shows immediately.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener('focus', () => refresh());

  refresh({ announce: false });
}

const urlBase64ToUint8Array = (value) => {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

/**
 * Ask for notification permission and register this device. Returns a reason
 * instead of pretending success when the platform cannot deliver push.
 */
export async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, reason: 'This browser does not support Web Push.' };
  }
  if (Notification.permission === 'denied') {
    return { ok: false, reason: 'Notifications are blocked in the browser settings.' };
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'Notification permission was not granted.' };

  const registration = await navigator.serviceWorker.ready;
  const { key } = await api.get('/push/public-key');
  if (!key) return { ok: false, reason: 'Push is not configured on the server.' };

  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key)
    }));
  await api.post('/push/subscribe', { subscription: subscription.toJSON() });
  return { ok: true };
}
