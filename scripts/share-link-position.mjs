#!/usr/bin/env node
/**
 * WORKBRIDGE — Share link position check.
 *
 * Proves the ONE requested change: the existing Share link button was moved from
 * the page body to the top, beside the WORKER PANEL / BUSINESS PANEL heading.
 *
 * Asserts, against the real server and a throwaway data directory:
 *   1. Worker Panel: exactly one Share link, inside .panel-head-row .panel-tools,
 *      on the same row as the panel heading, and none left in the page body.
 *   2. Business Panel: the same, beside the BUSINESS PANEL heading.
 *   3. Sub-pages of both panels keep the single button in the header.
 *   4. The button keeps its label, classes and share target (unchanged design
 *      and link), so the existing share handler still applies.
 *   5. Other panels/pages are untouched: Owner keeps its button where it was and
 *      the Mall page does not gain a second one.
 *
 * Run with: node scripts/share-link-position.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pw from '/opt/appjet/browser/node_modules/playwright/index.js';

const { chromium } = pw;
const PORT = Number(process.env.TEST_SHARE_PORT || 3219);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = await mkdtemp(path.join(os.tmpdir(), 'wb-share-'));
const stamp = Date.now().toString(36);

const WORKER = { email: `sharew${stamp}@workbridge.test`, password: 'Worker#12345' };
const BUSINESS = { email: `shareb${stamp}@workbridge.test`, password: 'Business#12345' };
const OWNER = { email: `shareo${stamp}@workbridge.test`, password: 'Owner#12345' };

let child = null;
let browser = null;
let passed = 0;

function start() {
  child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      SESSION_SECRET: 'share-link-test-session-secret-workbridge',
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
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('the server did not start in time');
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

async function seed() {
  const owner = await fetch(`${BASE}/api/setup/admin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...OWNER, full_name: 'Share Owner' })
  });
  assert.equal(owner.status, 201, `owner setup failed: ${await owner.text()}`);

  const worker = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      role: 'worker',
      ...WORKER,
      full_name: 'Share Worker',
      phone: '+971500000011',
      category: 'Electrician',
      aqama: '784-1990-1234567-1',
      city: 'Dubai',
      experience_years: 4,
      skills: 'wiring',
      bio: 'Share link check worker'
    })
  });
  assert.equal(worker.status, 201, `worker register failed: ${await worker.text()}`);

  const business = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      role: 'business',
      ...BUSINESS,
      full_name: 'Share Business Owner',
      phone: '+971500000012',
      company_name: 'Share Build LLC',
      country: 'United Arab Emirates',
      address: 'Share Street 1'
    })
  });
  assert.equal(business.status, 201, `business register failed: ${await business.text()}`);
}

async function signIn(signinPath, account, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(`${BASE}/${signinPath}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('input[name=email]', { timeout: 20000 });
  await page.fill('input[name=email]', account.email);
  await page.fill('input[name=password]', account.password);
  await page.locator('form').first().locator('button[type=submit]').click();
  await page.waitForSelector('.panel-head-row', { timeout: 20000 });
  return page;
}

async function shareFacts(page) {
  return page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-share-url]')];
    const button = all[0];
    const title = document.querySelector('h1.panel-title');
    const headRow = document.querySelector('.panel-head-row');
    const container = document.querySelector('.container');
    const box = (el) => (el ? el.getBoundingClientRect() : null);
    const b = box(button);
    const t = box(title);
    const h = box(headRow);
    const c = box(container);
    return {
      total: all.length,
      inHeaderTools: document.querySelectorAll('.panel-head-row .panel-tools [data-share-url]').length,
      inPageBody: document.querySelectorAll('.section-head [data-share-url]').length,
      text: button ? button.textContent.trim() : null,
      className: button ? button.getAttribute('class') : null,
      target: button ? button.getAttribute('data-share-url') : null,
      panel: button ? button.getAttribute('data-share-panel') : null,
      heading: title ? title.textContent.trim() : null,
      sameRowAsHeading: !!(b && t) && Math.abs(b.top + b.height / 2 - (t.top + t.height / 2)) < 30,
      insideHeadingBlock: !!(b && h) && b.top >= h.top - 2 && b.bottom <= h.bottom + 2,
      abovePageContent: !!(b && c) && b.top < c.top
    };
  });
}

async function expectMovedToHeading(page, headingWord, target, { sameRow = false } = {}) {
  const facts = await shareFacts(page);
  assert.equal(facts.total, 1, `expected exactly one Share link, found ${facts.total}`);
  assert.equal(facts.inHeaderTools, 1, 'the Share link must sit in the header tools beside the panel heading');
  assert.equal(facts.inPageBody, 0, 'the Share link must no longer be rendered in the page body');
  assert.equal(facts.text, 'Share link', 'the button label must not change');
  assert.equal(facts.className, 'btn btn-ghost btn-sm', 'the button design/classes must not change');
  assert.equal(facts.target, target, 'the sharing link must not change');
  assert.ok(facts.heading && facts.heading.toUpperCase().includes(headingWord), `expected the ${headingWord} heading, saw "${facts.heading}"`);
  assert.ok(facts.insideHeadingBlock, 'the Share link must sit inside the panel heading block');
  assert.ok(facts.abovePageContent, 'the Share link must be at the top, above the page content');
  if (sameRow) assert.ok(facts.sameRowAsHeading, 'the Share link must sit on the same row as the panel heading');
}

try {
  console.log('\nWORKBRIDGE share link position check\n');
  start();
  await waitForServer();
  await seed();
  browser = await chromium.launch();

  await step('Worker Panel (desktop): Share link sits on the heading row beside WORKER PANEL', async () => {
    const page = await signIn('#/worker/signin', WORKER, { width: 1280, height: 900 });
    await expectMovedToHeading(page, 'WORKER', '#/worker/signin', { sameRow: true });
    await page.context().close();
  });

  await step('Business Panel (desktop): Share link sits on the heading row beside BUSINESS PANEL', async () => {
    const page = await signIn('#/business/signin', BUSINESS, { width: 1280, height: 900 });
    await expectMovedToHeading(page, 'BUSINESS', '#/business/signin', { sameRow: true });
    await page.context().close();
  });

  await step('Worker Panel: Share link sits beside the WORKER PANEL heading', async () => {
    const page = await signIn('#/worker/signin', WORKER);
    await expectMovedToHeading(page, 'WORKER', '#/worker/signin');
    await page.context().close();
  });

  await step('Worker Panel sub-pages keep the single button in the header', async () => {
    const page = await signIn('#/worker/signin', WORKER);
    await page.goto(`${BASE}/#/worker/jobs`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.panel-head-row .panel-tools [data-share-url]', { timeout: 20000 });
    await page.waitForTimeout(600);
    await expectMovedToHeading(page, 'WORKER', '#/worker/signin');
    await page.context().close();
  });

  await step('Business Panel: Share link sits beside the BUSINESS PANEL heading', async () => {
    const page = await signIn('#/business/signin', BUSINESS);
    await expectMovedToHeading(page, 'BUSINESS', '#/business/signin');
    await page.context().close();
  });

  await step('Business Panel sub-pages keep the single button in the header', async () => {
    const page = await signIn('#/business/signin', BUSINESS);
    await page.goto(`${BASE}/#/business/invoices`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.panel-head-row .panel-tools [data-share-url]', { timeout: 20000 });
    await page.waitForTimeout(600);
    await expectMovedToHeading(page, 'BUSINESS', '#/business/signin');
    await page.context().close();
  });

  await step('Mall page does not gain a second Share link', async () => {
    const page = await signIn('#/worker/signin', WORKER);
    await page.goto(`${BASE}/#/mall?tab=shops`, { waitUntil: 'networkidle' });
    // The worker dashboard also mentions "WORKBRIDGE MALL", so wait for the mall
    // route itself: the hash must be the mall route and its own heading rendered.
    await page.waitForFunction(
      () => {
        const heading = document.querySelector('.section-head h1, h1.panel-title');
        return location.hash.startsWith('#/mall') && !!heading && heading.textContent.toUpperCase().includes('MALL');
      },
      null,
      { timeout: 20000 }
    );
    const facts = await shareFacts(page);
    assert.equal(facts.total, 1, `expected exactly one Share link on the mall page, found ${facts.total}`);
    assert.equal(facts.inHeaderTools, 0, 'the mall page must not show a new header Share link');
    await page.context().close();
  });

  await step('Other panels are unchanged: Owner keeps its Share link where it was', async () => {
    const page = await signIn('#/owner/signin', OWNER);
    const facts = await shareFacts(page);
    assert.equal(facts.total, 1, `expected exactly one Share link in the Owner Panel, found ${facts.total}`);
    assert.equal(facts.inPageBody, 1, 'the Owner Panel share control must stay where it was');
    assert.equal(facts.inHeaderTools, 0, 'the Owner Panel header must not change');
    await page.context().close();
  });

  console.log(`\n${passed} share link position checks passed\n`);
} catch (error) {
  console.error(`\nShare link check failed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (child) child.kill('SIGTERM');
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
}
