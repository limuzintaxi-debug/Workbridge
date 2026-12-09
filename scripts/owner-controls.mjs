#!/usr/bin/env node
/**
 * WORKBRIDGE — Owner Panel restoration check.
 *
 * Proves the two restored owner controls work end to end against the real
 * server and a throwaway data directory:
 *   1. Ride Booking ON/OFF is visible in the Owner Panel, saves, blocks new
 *      public ride requests while closed, and survives a page refresh.
 *   2. Commission Management is visible in the Owner Panel, can raise, lower and
 *      remove (0%) the percentage, and the saved value survives a refresh.
 *   3. The other Owner Panel pages still load.
 *
 * Run with: node scripts/owner-controls.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pw from '/opt/appjet/browser/node_modules/playwright/index.js';

const { chromium } = pw;
const PORT = Number(process.env.TEST_OWNER_PORT || 3218);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'wb-owner-'));
const stamp = Date.now().toString(36);
const OWNER_EMAIL = `owner${stamp}@workbridge.test`;
const OWNER_PASS = 'Owner#12345';

let child = null;
let browser = null;
let passed = 0;

function start() {
  child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      SESSION_SECRET: 'owner-controls-test-session-secret-workbridge',
      NODE_ENV: 'test',
      SETUP_TOKEN: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      EMAIL_CAPTURE_DIR: path.join(dataDir, 'outbox')
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  child.stderr.on('data', (data) => {
    const text = String(data);
    if (!text.includes('Supabase sync failed') && !text.includes('Supabase load failed')) {
      process.stderr.write(`[server] ${text}`);
    }
  });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    try {
      const res = await fetch(`${BASE}/api/meta`);
      if (res.ok) return;
    } catch {
      /* server not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('the server did not start in time');
}

async function meta() {
  return (await fetch(`${BASE}/api/meta`)).json();
}

async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    console.log(`  FAIL ${name}`);
    throw error;
  }
}

const state = (page, id) =>
  page.evaluate((elementId) => document.getElementById(elementId)?.textContent.trim() || '', id);

const waitState = (page, id, prefix) =>
  page.waitForFunction(
    ([elementId, start]) =>
      (document.getElementById(elementId)?.textContent.trim() || '').startsWith(start),
    [id, prefix],
    { timeout: 10000 }
  );

try {
  start();
  await waitForServer();
  console.log('\nWORKBRIDGE owner panel restoration check\n');

  const created = await fetch(`${BASE}/api/setup/admin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASS, full_name: 'Platform Owner' })
  });
  assert.equal(created.status, 201, await created.text());

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const nav = page.locator('#topbar');

  await step('the owner signs in through the private owner sign-in page', async () => {
    await page.goto(`${BASE}/#/owner/signin`, { waitUntil: 'networkidle' });
    await page.fill('#owner-email', OWNER_EMAIL);
    await page.fill('#owner-password', OWNER_PASS);
    await page.click('#owner-signin button[type="submit"]');
    await page.waitForSelector('h1.panel-title');
    assert.equal((await page.textContent('h1.panel-title')).trim(), 'OWNER PANEL');
  });

  await step('Ride Booking and Commission are both visible in the Owner Panel', async () => {
    for (const name of ['Applications', 'Admins', 'Booking Button', 'Ride Booking', 'Commission', 'Platform', 'Primary Admin']) {
      assert.ok(await nav.getByRole('link', { name, exact: true }).isVisible(), `${name} link is missing`);
    }
  });

  await step('the ride booking control opens from the Owner Panel', async () => {
    await nav.getByRole('link', { name: 'Ride Booking', exact: true }).click();
    await page.waitForSelector('#ride-booking-toggle');
    assert.equal(await state(page, 'ride-booking-state'), 'Open');
  });

  await step('turning ride booking OFF blocks new ride requests', async () => {
    await page.click('#ride-booking-toggle');
    await waitState(page, 'ride-booking-state', 'Closed');
    assert.equal((await meta()).ride_booking_open, false);
    const blocked = await fetch(`${BASE}/api/ride-bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ category: 'VIP', details: 'should be refused while closed' })
    });
    // The app's own gate answers a closed ride switch with 503 ride_booking_disabled.
    const blockedText = await blocked.text();
    assert.equal(blocked.status, 503, blockedText);
    assert.equal(JSON.parse(blockedText).error, 'ride_booking_disabled');
  });

  await step('ride booking OFF is still in effect after a page refresh', async () => {
    await page.goto(`${BASE}/#/owner/ride-booking`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#ride-booking-state');
    assert.equal(await state(page, 'ride-booking-state'), 'Closed');
    assert.equal((await meta()).ride_booking_open, false);
  });

  await step('turning ride booking back ON works and survives a refresh', async () => {
    await page.click('#ride-booking-toggle');
    await waitState(page, 'ride-booking-state', 'Open');
    assert.equal((await meta()).ride_booking_open, true);
    await page.goto(`${BASE}/#/owner/ride-booking`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#ride-booking-state');
    assert.equal(await state(page, 'ride-booking-state'), 'Open');
  });

  await step('commission starts at 0% and can be increased', async () => {
    await nav.getByRole('link', { name: 'Commission', exact: true }).click();
    await page.waitForSelector('#commission-form');
    assert.equal(await state(page, 'commission-state'), '0%');
    await page.fill('#rate', '2');
    await page.click('#commission-form button[type="submit"]');
    await waitState(page, 'commission-state', '2%');
    const setting = (await meta()).commission;
    assert.equal(setting.rate, 2);
    assert.equal(setting.enabled, true);
  });

  await step('the increased commission survives a page refresh', async () => {
    await page.goto(`${BASE}/#/owner/commission`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#commission-state');
    assert.ok((await state(page, 'commission-state')).startsWith('2%'));
    assert.equal(await page.inputValue('#rate'), '2');
  });

  await step('the owner can lower the commission again', async () => {
    await page.fill('#rate', '1.5');
    await page.click('#commission-form button[type="submit"]');
    await waitState(page, 'commission-state', '1.5%');
    assert.equal((await meta()).commission.rate, 1.5);
  });

  await step('the owner can set the commission back to 0% and it persists', async () => {
    await page.click('#commission-off');
    await waitState(page, 'commission-state', '0%');
    const setting = (await meta()).commission;
    assert.equal(setting.rate, 0);
    assert.equal(setting.enabled, false);
    await page.goto(`${BASE}/#/owner/commission`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#commission-state');
    assert.ok((await state(page, 'commission-state')).startsWith('0%'));
    assert.equal((await meta()).commission.rate, 0);
  });

  await step('the other Owner Panel pages still load', async () => {
    const routes = [
      ['#/owner', 'text=Pending applications'],
      ['#/owner/admins', '#new-admin'],
      ['#/owner/booking-button', '#booking-mode-card'],
      ['#/owner/platform', 'h1.panel-title']
    ];
    for (const [hash, selector] of routes) {
      await page.goto(`${BASE}/${hash}`, { waitUntil: 'networkidle' });
      try {
        await page.waitForSelector(selector, { timeout: 10000 });
      } catch {
        const body = await page.evaluate(() => document.body.innerText);
        throw new Error(`${hash} did not render ${selector} — page said: ${body.replace(/\s+/g, ' ').slice(0, 400)}`);
      }
    }
  });

  console.log(`\n${passed} owner panel checks passed\n`);
} catch (error) {
  console.error(`\nOwner panel check failed: ${error && error.message ? error.message : error}\n`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (child) child.kill('SIGTERM');
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
}
