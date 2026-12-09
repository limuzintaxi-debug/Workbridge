/**
 * OWNER ADMIN PANEL.
 *
 * The owner is the only role that can approve, re-scope or revoke admins.
 * Admins either get global access or a regional scope (country/city), and the
 * server enforces that scope on every admin route.
 */
import { api } from '../api.js';
import { esc, toast, busy } from '../ui.js';
import { panelShell } from './common.js';

const TABS = [
  ['#/owner', 'Applications'],
  ['#/owner/admins', 'Admins'],
  ['#/owner/booking-button', 'Booking Button']
];

function shell(path, title, subtitle, body) {
  // Owner navigation is rendered once, in the authenticated header.
  return panelShell({ title, subtitle, tabs: null, path, body });
}

function scopeSelect(prefix, scope = {}) {
  const level = scope.level === 'regional' ? 'regional' : 'global';
  return `<div class="field">
      <label for="${prefix}-level">Access</label>
      <select id="${prefix}-level" name="level">
        <option value="global" ${level === 'global' ? 'selected' : ''}>Global access — entire platform</option>
        <option value="regional" ${level === 'regional' ? 'selected' : ''}>Regional access — assigned area only</option>
      </select>
    </div>
    <div class="split">
      <div class="field"><label for="${prefix}-country">Country</label><input id="${prefix}-country" name="country" value="${esc(scope.country || '')}" /></div>
      <div class="field"><label for="${prefix}-city">City / region</label><input id="${prefix}-city" name="city" value="${esc(scope.city || '')}" /></div>
    </div>`;
}

async function applications(ctx) {
  const { admins } = await api.get('/admin-applications');
  const pending = admins.filter((a) => a.status === 'pending');
  const others = admins.filter((a) => a.status !== 'pending');

  const pendingCards = pending.length
    ? pending
        .map(
          (admin) => `<form class="card" data-approve="${esc(admin.id)}" style="margin-bottom:12px">
            <div class="section-head"><div>
              <h3 style="margin:0">${esc(admin.full_name)}</h3>
              <p class="muted" style="margin:4px 0 0">${esc(admin.email)}${admin.phone ? ` · ${esc(admin.phone)}` : ''}</p>
              <p class="muted" style="margin:2px 0 0">${esc(admin.country || '—')}${admin.city ? ` · ${esc(admin.city)}` : ''} · requested ${esc(
                (admin.application && admin.application.requested_scope) || 'regional'
              )} access</p>
            </div></div>
            ${admin.application && admin.application.note ? `<p class="muted">“${esc(admin.application.note)}”</p>` : ''}
            ${scopeSelect(`scope-${admin.id}`, admin.scope)}
            <div class="btn-row">
              <button type="submit" class="btn btn-navy btn-sm">Approve admin</button>
              <button type="button" class="btn btn-ghost btn-sm" data-reject="${esc(admin.id)}">Reject</button>
            </div>
          </form>`
        )
        .join('')
    : `<div class="empty">No admin applications waiting for review.</div>`;

  return {
    title: 'Owner Admin',
    html: shell(
      '#/owner',
      'Owner Admin',
      'Review admin applications and decide who may manage the platform.',
      `<div class="card" style="margin-bottom:14px">
        <h3 style="margin-top:0">Signed in as owner</h3>
        <p class="muted" style="margin:0">${esc(ctx.user.full_name)} · ${esc(ctx.user.email)} — full control of the platform, admins and permissions.</p>
      </div>
      <h2 style="font-size:1.05rem">Pending applications (${pending.length})</h2>
      ${pendingCards}
      <h2 style="font-size:1.05rem;margin-top:18px">All admins</h2>
      ${
        others.length
          ? others
              .map(
                (admin) => `<div class="card" style="margin-bottom:8px">
                  <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
                    <div>
                      <strong>${esc(admin.full_name)}</strong>
                      <p class="muted" style="margin:2px 0 0">${esc(admin.email)} · ${esc(admin.scope.label)}</p>
                    </div>
                    <span class="pill">${esc(admin.status)}</span>
                  </div>
                </div>`
              )
              .join('')
          : `<div class="empty">No approved admins yet.</div>`
      }`
    ),
    mount() {
      for (const form of document.querySelectorAll('[data-approve]')) {
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('button[type="submit"]');
          busy(button, true, 'Approving…');
          try {
            await api.post(`/admin-applications/${form.dataset.approve}/approve`, {
              scope: {
                level: form.level.value,
                country: form.country.value.trim(),
                city: form.city.value.trim()
              }
            });
            toast('Admin approved.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }
      for (const button of document.querySelectorAll('[data-reject]')) {
        button.addEventListener('click', async () => {
          busy(button, true, 'Rejecting…');
          try {
            await api.post(`/admin-applications/${button.dataset.reject}/reject`, {});
            toast('Application rejected.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }
    }
  };
}

async function adminsView(ctx) {
  const { admins } = await api.get('/admin-applications');
  return {
    title: 'Admins',
    html: shell(
      '#/owner/admins',
      'Admins',
      'Change access or revoke it at any time. Permissions are enforced by the server.',
      `<form id="new-admin" class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Create an admin directly</h3>
        <div class="split">
          <div class="field"><label for="admin-name">Full name</label><input id="admin-name" name="full_name" required /></div>
          <div class="field"><label for="admin-email">Email</label><input id="admin-email" name="email" type="email" required /></div>
        </div>
        <div class="split">
          <div class="field"><label for="admin-password">Temporary password</label><input id="admin-password" name="password" type="password" minlength="8" required /></div>
          <div class="field"><label for="admin-phone">Phone (optional)</label><input id="admin-phone" name="phone" /></div>
        </div>
        ${scopeSelect('new-admin', { level: 'global' })}
        <button type="submit" class="btn btn-navy">Create admin</button>
      </form>
      ${admins
        .map(
          (admin) => `<form class="card" data-admin="${esc(admin.id)}" style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <div>
                <strong>${esc(admin.full_name)}</strong>
                <p class="muted" style="margin:2px 0 0">${esc(admin.email)} · ${esc(admin.scope.label)}</p>
              </div>
              <span class="pill">${esc(admin.status)}</span>
            </div>
            ${scopeSelect(`admin-${admin.id}`, admin.scope)}
            <div class="btn-row">
              <button type="submit" class="btn btn-navy btn-sm">Save access</button>
              ${
                admin.status === 'active'
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-status="suspended" data-id="${esc(admin.id)}">Suspend</button>`
                  : `<button type="button" class="btn btn-ghost btn-sm" data-status="active" data-id="${esc(admin.id)}">Reactivate</button>`
              }
            </div>
          </form>`
        )
        .join('')}`
    ),
    mount() {
      const createForm = document.getElementById('new-admin');
      if (createForm) {
        createForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = createForm.querySelector('button[type="submit"]');
          busy(button, true, 'Creating…');
          try {
            await api.post('/owner/admins', {
              full_name: createForm.full_name.value.trim(),
              email: createForm.email.value.trim(),
              password: createForm.password.value,
              phone: createForm.phone.value.trim(),
              scope: {
                level: createForm.level.value,
                country: createForm.country.value.trim(),
                city: createForm.city.value.trim()
              }
            });
            toast('Admin created.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }

      for (const form of document.querySelectorAll('[data-admin]')) {
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('button[type="submit"]');
          busy(button, true, 'Saving…');
          try {
            await api.patch(`/owner/admins/${form.dataset.admin}`, {
              scope: {
                level: form.level.value,
                country: form.country.value.trim(),
                city: form.city.value.trim()
              }
            });
            toast('Access updated.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }

      for (const button of document.querySelectorAll('[data-status]')) {
        button.addEventListener('click', async () => {
          busy(button, true, 'Saving…');
          try {
            await api.patch(`/owner/admins/${button.dataset.id}`, { status: button.dataset.status });
            toast('Admin updated.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }
    }
  };
}

/**
 * "Booking Button Settings" — the platform-wide booking switch, plus the only
 * place an old booking can be deleted. The owner and an authorised admin may
 * switch the mode (the control is always available and never disables itself);
 * viewing and deleting historical bookings stays owner-only on the server.
 */
export async function bookingButtonView(ctx) {
  const [modeResult, archive] = await Promise.all([
    api.get('/owner/booking-mode'),
    api.get('/owner/bookings/archive')
  ]);
  const mode = modeResult.mode === 'special_services' ? 'special_services' : 'book_car';
  const rows = Array.isArray(archive.bookings) ? archive.bookings : [];
  const audit = Array.isArray(archive.audit) ? archive.audit : [];

  // The owner's separate ride booking switch. It is independent of the two
  // booking button modes: closing it stops new public Book Your Car requests
  // and new driver distribution while Book a Car (business bookings) and every
  // stored record stay exactly as they are.
  const rideOpen = Boolean(ctx && ctx.meta && ctx.meta.ride_booking_open);
  const rideLocked = mode === 'special_services';
  const rideCard = `<div class="card" id="ride-booking-card" style="margin-bottom:16px">
    <h3 style="margin-top:0">Ride Booking</h3>
    <p class="muted" style="margin:0 0 12px">Close ride booking to stop new Book Your Car requests and new driver distribution. Stored bookings, offers and history are always kept — nothing is deleted.</p>
    <p style="margin:0 0 12px">Ride booking is: <strong id="ride-booking-state">${
      rideOpen ? 'Open' : 'Closed'
    }</strong></p>
    ${
      rideLocked
        ? '<p class="muted" style="margin:0">Special Feature is active, so ride booking is closed. Switch to Book a Car to open it again.</p>'
        : `<button type="button" class="btn ${
            rideOpen ? 'btn-ghost' : 'btn-navy'
          }" id="ride-booking-toggle">${
            rideOpen ? 'Close ride booking' : 'Open ride booking'
          }</button>`
    }
  </div>`;

  // One permanent control: tapping it switches the platform between the two
  // states and saves immediately. It is never hidden or disabled by its own
  // setting, so the owner can always switch back.
  const settingsCard = `<div class="card" id="booking-mode-card" style="margin-bottom:16px">
    <h3 style="margin-top:0">Booking Button Settings</h3>
    <p class="muted" style="margin:0 0 12px">Two options only. Tap the button to switch; the change is saved in the database and applies to the Business and Worker panels at once. Stored bookings are never deleted by it.</p>
    <p style="margin:0 0 12px">Current state: <strong id="booking-mode-state">${
      mode === 'special_services' ? 'Special Feature' : 'Book a Car'
    }</strong></p>
    <button type="button" class="btn btn-navy" id="booking-mode-toggle">${
      mode === 'special_services' ? 'Switch to Book a Car' : 'Switch to Special Feature'
    }</button>
  </div>`;

  const statusOptions = [
    ['created', 'Created'],
    ['offers', 'Offers received'],
    ['selected', 'Driver selected'],
    ['confirmed', 'Confirmed'],
    ['pickup', 'Pickup'],
    ['dropoff', 'Drop-off'],
    ['complete_order', 'Order completed'],
    ['paid', 'Payment received'],
    ['completed', 'Completed'],
    ['cancelled', 'Cancelled']
  ]
    .map(([value, label]) => `<option value="${value}">${label}</option>`)
    .join('');

  const rowsHtml = rows.length
    ? rows
        .map(
          (booking) => `<div class="card" style="margin-bottom:8px">
            <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <div>
                <input type="checkbox" data-pick="${esc(booking.id)}" aria-label="Select booking" style="margin-right:6px" /><strong>${esc(booking.reference)}</strong>
                <p class="muted" style="margin:2px 0 0">${esc(booking.date || '—')} · ${esc(booking.status || '—')}${
                  booking.business ? ` · ${esc(booking.business)}` : ''
                }${booking.driver ? ` · ${esc(booking.driver)}` : ''}${
                  booking.vehicle ? ` · ${esc(booking.vehicle)}` : ''
                }</p>
              </div>
              <div style="text-align:right">
                ${booking.price != null ? `<div><b>${esc(String(booking.price))}</b> ${esc(booking.currency || '')}</div>` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-edit="${esc(booking.id)}">Edit</button>
                <button type="button" class="btn btn-ghost btn-sm" data-delete="${esc(booking.id)}" data-ref="${esc(
                  booking.reference
                )}">Delete</button>
              </div>
            </div>
            <form data-edit-form="${esc(booking.id)}" style="display:none;margin-top:10px">
              <div class="form-row two">
                <div class="field"><label>Pickup</label><input name="pickup" maxlength="200" /></div>
                <div class="field"><label>Destination</label><input name="destination" maxlength="200" /></div>
              </div>
              <div class="form-row two">
                <div class="field"><label>Date</label><input name="date" type="date" /></div>
                <div class="field"><label>Time</label><input name="time" type="time" /></div>
              </div>
              <div class="form-row two">
                <div class="field"><label>Status</label><select name="status">${statusOptions}</select></div>
                <div class="field"><label>Agreed price</label><input name="agreed_price" type="number" min="0" step="0.01" /></div>
              </div>
              <div class="form-row two">
                <div class="field"><label>Vehicle</label><input name="vehicle_name" maxlength="120" /></div>
                <div class="field"><label>Driver</label><input name="driver_name" maxlength="160" /></div>
              </div>
              <button class="btn btn-navy btn-sm" type="submit">Save changes</button>
            </form>
          </div>`
        )
        .join('')
    : '<div class="empty">No bookings stored.</div>';

  const auditHtml = audit.length
    ? audit
        .slice(0, 20)
        .map(
          (entry) =>
            `<p class="muted" style="margin:2px 0">${esc(entry.at || '')} — deleted ${esc(
              entry.reference || entry.booking_id || ''
            )} (${esc(entry.status || '—')})</p>`
        )
        .join('')
    : '<p class="muted" style="margin:0">No deletions recorded.</p>';

  return {
    title: 'Booking Button Settings',
    html: shell(
      '#/owner/booking-button',
      'Booking Button Settings',
      'Choose whether the booking button reads Book a Car or Special Feature.',
      `${settingsCard}
      ${rideCard}
      <div class="card">
        <h3 style="margin-top:0">Old bookings (${rows.length})</h3>
        <p class="muted" style="margin:0 0 10px">Only the owner can edit or delete a historical booking, and every change asks for confirmation first. This works whether ride booking is open or closed.</p>
        <div class="btn-row" style="margin-bottom:10px"><button type="button" class="btn btn-danger btn-sm" id="bulk-delete">Delete selected</button></div>
        ${rowsHtml}
      </div>
      <div class="card" style="margin-top:16px">
        <h3 style="margin-top:0">Deletion log</h3>
        ${auditHtml}
      </div>`
    ),
    mount() {
      const toggle = document.getElementById('booking-mode-toggle');
      if (toggle) {
        toggle.addEventListener('click', async () => {
          const next = mode === 'special_services' ? 'book_car' : 'special_services';
          busy(toggle, true, 'Saving…');
          try {
            const result = await api.patch('/owner/booking-mode', { mode: next });
            // Keep the shared metadata in step so the panels update at once
            // instead of after a full reload.
            if (ctx.meta) ctx.meta.booking_mode = result.mode;
            toast(result.message || 'Setting saved.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(toggle, false);
          }
        });
      }

      const rideToggle = document.getElementById('ride-booking-toggle');
      if (rideToggle) {
        rideToggle.addEventListener('click', async () => {
          const next = !rideOpen;
          busy(rideToggle, true, 'Saving…');
          try {
            const result = await api.patch('/ride-booking/settings', { enabled: next });
            if (ctx.meta) ctx.meta.ride_booking_open = result.enabled === true;
            toast(result.message || 'Setting saved.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(rideToggle, false);
          }
        });
      }

      for (const button of document.querySelectorAll('[data-delete]')) {
        button.addEventListener('click', async () => {
          const reference = button.dataset.ref || button.dataset.delete;
          if (!window.confirm(`Permanently delete booking ${reference}? This cannot be undone.`)) return;
          busy(button, true, 'Deleting…');
          try {
            await api.del(`/owner/bookings/${button.dataset.delete}`);
            toast('Booking deleted.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }

      const readForm = (form) => {
        const values = {};
        for (const input of form.querySelectorAll('input,select')) {
          if (!input.name) continue;
          values[input.name] = input.value;
        }
        return values;
      };

      for (const button of document.querySelectorAll('[data-edit]')) {
        button.addEventListener('click', async () => {
          const form = document.querySelector(`[data-edit-form="${button.dataset.edit}"]`);
          if (!form) return;
          if (form.style.display !== 'none') {
            form.style.display = 'none';
            return;
          }
          busy(button, true, 'Loading…');
          try {
            const { booking } = await api.get(`/owner/bookings/${button.dataset.edit}`);
            for (const input of form.querySelectorAll('input,select')) {
              if (!input.name) continue;
              const value = booking[input.name];
              input.value = value === undefined || value === null ? '' : String(value);
            }
            form.style.display = 'block';
          } catch (error) {
            toast(error.message, 'error');
          } finally {
            busy(button, false);
          }
        });
      }

      for (const form of document.querySelectorAll('[data-edit-form]')) {
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = form.querySelector('button[type="submit"]');
          busy(button, true, 'Saving…');
          try {
            await api.patch(`/owner/bookings/${form.dataset.editForm}`, readForm(form));
            toast('Booking updated.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(button, false);
          }
        });
      }

      const bulk = document.getElementById('bulk-delete');
      if (bulk) {
        bulk.addEventListener('click', async () => {
          const ids = [...document.querySelectorAll('[data-pick]')]
            .filter((box) => box.checked)
            .map((box) => box.dataset.pick);
          if (!ids.length) {
            toast('Select at least one booking.', 'error');
            return;
          }
          if (!window.confirm(`Permanently delete ${ids.length} booking${ids.length === 1 ? '' : 's'}? This cannot be undone.`)) return;
          busy(bulk, true, 'Deleting…');
          try {
            await api.post('/owner/bookings/delete-bulk', { ids });
            toast('Bookings deleted.', 'ok');
            await ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            busy(bulk, false);
          }
        });
      }
    }
  };
}

export function view(ctx) {
  const section = ctx.parts[1];
  if (section === 'admins') return adminsView(ctx);
  if (section === 'booking-button') return bookingButtonView(ctx);
  return applications(ctx);
}

/** Public application page, linked from the sign-in screens. */
export function applyView() {
  return {
    title: 'Apply for admin access',
    html: `<div class="container" style="max-width:640px">
      <div class="section-head"><div>
        <h1>Apply for admin access</h1>
        <p class="muted" style="margin:0">Anyone, from any country, may apply. The platform owner reviews every application and decides whether access is global or limited to one region.</p>
      </div></div>
      <form id="apply-form" class="card">
        <div class="field"><label for="apply-name">Full name</label><input id="apply-name" name="full_name" required /></div>
        <div class="field"><label for="apply-email">Email</label><input id="apply-email" name="email" type="email" required /></div>
        <div class="field"><label for="apply-password">Password (8+ characters)</label><input id="apply-password" name="password" type="password" minlength="8" required /></div>
        <div class="split">
          <div class="field"><label for="apply-country">Country</label><input id="apply-country" name="country" required /></div>
          <div class="field"><label for="apply-city">City / region</label><input id="apply-city" name="city" /></div>
        </div>
        <div class="field"><label for="apply-phone">Phone (optional)</label><input id="apply-phone" name="phone" /></div>
        <div class="field"><label for="apply-scope">Access you are applying for</label>
          <select id="apply-scope" name="requested_scope">
            <option value="regional">Regional — my country or city</option>
            <option value="global">Global — entire platform</option>
          </select>
        </div>
        <div class="field"><label for="apply-note">Why should you be an admin? (optional)</label><textarea id="apply-note" name="note" rows="3"></textarea></div>
        <button type="submit" class="btn btn-navy">Send application</button>
        <p class="muted" style="margin:10px 0 0">You can sign in only after the owner approves your application.</p>
      </form>
    </div>`,
    mount() {
      const form = document.getElementById('apply-form');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        busy(button, true, 'Sending…');
        try {
          const result = await api.post('/admin-applications', {
            full_name: form.full_name.value.trim(),
            email: form.email.value.trim(),
            password: form.password.value,
            country: form.country.value.trim(),
            city: form.city.value.trim(),
            phone: form.phone.value.trim(),
            requested_scope: form.requested_scope.value,
            note: form.note.value.trim()
          });
          form.innerHTML = `<div class="notice notice-ok">${esc(result.message)}</div><p><a class="btn btn-navy btn-sm" href="#/">Back to home</a></p>`;
        } catch (error) {
          toast(error.message, 'error');
          busy(button, false);
        }
      });
    }
  };
}

/**
 * Owner: the platform-wide Ride Booking ON/OFF switch.
 *
 * This reuses the existing settings endpoints (GET/PATCH /ride-booking/settings)
 * that already back the switch on the Booking Button page — the rule engine, the
 * stored bookings and the history are untouched. The switch is always rendered,
 * so the owner can turn ride booking back on at any time.
 */
export async function rideBookingView(ctx) {
  const settings = await api.get('/ride-booking/settings');
  const open = settings.enabled === true;
  return {
    title: 'Ride Booking',
    html: shell(
      '#/owner/ride-booking',
      'Ride Booking',
      'Turn new ride booking requests on or off for the whole platform.',
      `<div class="card" id="ride-booking-card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Ride Booking</h3>
        <p class="muted" style="margin:0 0 12px">Closing ride booking stops new Book Your Car requests and new driver distribution. Stored bookings, offers and history are always kept — nothing is deleted.</p>
        <p style="margin:0 0 12px">Ride booking is: <strong id="ride-booking-state">${
          open ? 'Open' : 'Closed'
        }</strong></p>
        <button type="button" class="btn ${
          open ? 'btn-ghost' : 'btn-navy'
        }" id="ride-booking-toggle">${open ? 'Close ride booking' : 'Open ride booking'}</button>
      </div>`
    ),
    mount() {
      const toggle = document.getElementById('ride-booking-toggle');
      if (!toggle) return;
      toggle.addEventListener('click', async () => {
        busy(toggle, true, 'Saving…');
        try {
          const result = await api.patch('/ride-booking/settings', { enabled: !open });
          if (ctx.meta) ctx.meta.ride_booking_open = result.enabled === true;
          toast(result.message || 'Setting saved.', 'ok');
          await ctx.refresh();
        } catch (error) {
          toast(error.message, 'error');
          busy(toggle, false);
        }
      });
    }
  };
}

/**
 * Owner: Commission Management.
 *
 * Reuses the existing commission engine and ledger endpoints (the owner is
 * allowed on every admin route). The percentage can be raised, lowered, removed
 * or set to 0%; past entries keep the rate they were recorded with, so the
 * separate commission ledger and all existing records stay intact.
 */
export async function commissionView(ctx) {
  const [{ commission }, ledger] = await Promise.all([
    api.get('/admin/settings/commission'),
    api.get('/admin/commissions')
  ]);
  const summary = ledger.summary || { count: 0 };
  const payers = ['business', 'worker', 'both'];
  return {
    title: 'Commission',
    html: shell(
      '#/owner/commission',
      'Commission Management',
      'Set, change or remove the platform commission. New agreements and invoices use the current percentage.',
      `<div class="card" style="margin-bottom:16px">
        <p style="margin:0 0 12px">Current: <strong id="commission-state">${commission.rate}%</strong>${
          Number(commission.rate) > 0 ? ` paid by ${esc(commission.payer)}` : ' — no commission charged'
        }</p>
        <form id="commission-form">
          <div class="split">
            <div class="field"><label for="rate">Commission %</label><input id="rate" name="rate" type="number" min="0" max="20" step="0.5" value="${
              commission.rate
            }" required /></div>
            <div class="field"><label for="payer">Paid by</label><select id="payer" name="payer">${payers
              .map((payer) => `<option value="${payer}" ${commission.payer === payer ? 'selected' : ''}>${payer}</option>`)
              .join('')}</select></div>
          </div>
          <p class="sig-hint">Enter 0% to remove commission. The percentage applies to every new agreement and invoice; documents already saved keep the rate they were recorded with.</p>
          <div class="btn-row">
            <button class="btn btn-navy" type="submit">Save commission</button>
            <button class="btn btn-ghost" type="button" id="commission-off">Set to 0%</button>
          </div>
        </form>
        <p class="sig-hint" style="margin-top:10px">${
          summary.count
            ? `${summary.count} recorded document${summary.count === 1 ? '' : 's'} in the commission record.`
            : 'No commission recorded yet.'
        }</p>
      </div>`
    ),
    mount() {
      const form = document.getElementById('commission-form');
      if (!form) return;
      const save = async (rate) => {
        const button = form.querySelector('button[type="submit"]');
        busy(button, true, 'Saving…');
        try {
          const res = await api.put('/admin/settings/commission', {
            rate: Number(rate),
            payer: form.elements.payer.value
          });
          if (ctx.setCommission && res.commission) ctx.setCommission(res.commission);
          toast('Commission saved', 'ok');
          await ctx.refresh();
        } catch (error) {
          toast(error.message, 'error');
          busy(button, false);
        }
      };
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        save(form.elements.rate.value);
      });
      document.getElementById('commission-off').addEventListener('click', () => save(0));
    }
  };
}
