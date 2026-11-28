#!/usr/bin/env node
/**
 * Build the official WORKBRIDGE circular badge and every raster it feeds.
 *
 * The approved artwork (the navy W with the orange/gold handshake) is kept
 * untouched in public/assets/mark.png. This script only COMPOSES it: the mark
 * is scaled slightly smaller and raised so the handshake sits in the middle
 * section of the badge, then it is centred inside a clean black ring with the
 * WORKBRIDGE wordmark below it.
 *
 * One geometry definition is used for:
 *   - public/assets/logo-badge.svg (vector source, references mark.png)
 *   - public/assets/logo.svg / icon.svg (same badge, so every <img> agrees)
 *   - logo.png, favicon-32, apple-touch-152/167/180, icon-192/512,
 *     icon-maskable-512 and the iOS splash screens
 *
 * Chromium renders the SVGs so the wordmark is typeset by the same engine the
 * customer's phone uses; ImageMagick only resizes the finished rasters.
 *
 * Run after replacing public/assets/mark.png:
 *
 *     node scripts/build-badge-icons.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const ASSETS = path.join(ROOT, 'public', 'assets');
const MARK = path.join(ASSETS, 'mark.png');
const PLAYWRIGHT = '/opt/appjet/browser/node_modules/playwright/index.js';

if (!fs.existsSync(MARK)) {
  throw new Error('public/assets/mark.png (the approved artwork) is missing');
}

const markBuffer = fs.readFileSync(MARK);
if (!markBuffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
  throw new Error('public/assets/mark.png is not a valid PNG');
}
const markHref = `data:image/png;base64,${markBuffer.toString('base64')}`;

// Badge geometry in a 512x512 box.
const BADGE = {
  size: 512,
  outerR: 252,
  innerR: 240,
  ink: '#0a0a0a',
  // Soft cream field: the navy W and the gold handshake read clearly against it,
  // and the black ring still frames the badge on white or on a dark icon.
  paper: '#FFF8E1',
  navy: '#001A4D',
  // The mark is 3:2. 372 wide (slightly smaller than the previous 392) balances
  // the W against the wordmark, x=70 centres it exactly, and y=96 lifts the
  // handshake into the middle section of the W rather than the lower half.
  markW: 372,
  markH: 248,
  markX: 70,
  markY: 96,
  wordY: 434,
  wordSize: 42,
  wordSpacing: 1.4
};

function badgeSvg(href = 'mark.png') {
  const b = BADGE;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${b.size} ${b.size}" width="${b.size}" height="${b.size}" role="img" aria-label="WORKBRIDGE logo: navy W with an orange handshake inside a black circle">
  <title>WORKBRIDGE</title>
  <circle cx="256" cy="256" r="${b.outerR}" fill="${b.ink}" />
  <circle cx="256" cy="256" r="${b.innerR}" fill="${b.paper}" />
  <image href="${href}" x="${b.markX}" y="${b.markY}" width="${b.markW}" height="${b.markH}" preserveAspectRatio="xMidYMid meet" />
  <text x="256" y="${b.wordY}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${b.wordSize}" font-weight="700" letter-spacing="${b.wordSpacing}" fill="${b.navy}">WORKBRIDGE</text>
</svg>
`;
}

// Vector sources served to browsers (relative reference, no inlined bytes).
fs.writeFileSync(path.join(ASSETS, 'logo-badge.svg'), badgeSvg('mark.png'));
fs.writeFileSync(path.join(ASSETS, 'logo.svg'), badgeSvg('mark.png'));
fs.writeFileSync(path.join(ASSETS, 'icon.svg'), badgeSvg('mark.png'));
console.log('wrote public/assets/logo-badge.svg, logo.svg, icon.svg');

/** A full-bleed page so a screenshot at NxN is exactly the NxN icon. */
function pageHtml({ size, scale = 1, background = null }) {
  const inner = size * scale;
  const offset = (size - inner) / 2;
  const bg = background ? `<rect width="${size}" height="${size}" fill="${background}" />` : '';
  const svg = badgeSvg(markHref).replace(
    '<svg ',
    `<svg style="position:absolute;left:${offset}px;top:${offset}px" `
  );
  return `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;overflow:hidden">
${bg}${svg}</body></html>`;
}

const SQUARE_ICONS = [
  { file: 'favicon-32.png', size: 32 },
  { file: 'apple-touch-icon-152.png', size: 152 },
  { file: 'apple-touch-icon-167.png', size: 167 },
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'logo.png', size: 1024 },
  // Maskable icons are cropped to a circle/squircle by Android, so the badge
  // keeps the 80% safe zone and the black ring blends into the black canvas.
  { file: 'icon-maskable-512.png', size: 512, scale: 0.8, background: '#0a0a0a' }
];

const playwright = await import(PLAYWRIGHT);
const chromium = playwright.chromium || (playwright.default && playwright.default.chromium);
if (!chromium) {
  throw new Error(`Playwright did not expose chromium from ${PLAYWRIGHT}`);
}
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });

for (const icon of SQUARE_ICONS) {
  const size = icon.size;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(pageHtml({ size, scale: icon.scale || 1, background: icon.background || null }), {
    waitUntil: 'load'
  });
  await page.screenshot({ path: path.join(ASSETS, icon.file), clip: { x: 0, y: 0, width: size, height: size } });
  const written = fs.readFileSync(path.join(ASSETS, icon.file));
  if (!written.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    throw new Error(`${icon.file} was not written as a valid PNG`);
  }
  console.log(`wrote public/assets/${icon.file} (${size}x${size})`);
}

// iOS start-up images: the same badge, centred on the brand's white canvas.
const splashes = fs.readdirSync(ASSETS).filter((name) => /^splash-\d+x\d+\.png$/.test(name));
for (const name of splashes) {
  const [, w, h] = name.match(/^splash-(\d+)x(\d+)\.png$/).map(Number);
  const badge = Math.round(Math.min(w, h) * 0.28);
  execFileSync('convert', [
    path.join(ASSETS, 'logo.png'),
    '-resize', `${badge}x${badge}`,
    '-background', 'white',
    '-gravity', 'center',
    '-extent', `${w}x${h}`,
    '-strip',
    path.join(ASSETS, name)
  ]);
  console.log(`wrote public/assets/${name} (${w}x${h})`);
}

await browser.close();
console.log(`\n${SQUARE_ICONS.length} icons and ${splashes.length} splash images generated from public/assets/mark.png`);
