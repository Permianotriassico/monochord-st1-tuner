#!/usr/bin/env node
/**
 * Build a fully self-contained single-file HTML version of MONOCHORD ST-1.
 *
 * Run after `vite build` (or use `npm run build:single`). It takes the generated
 * dist/index.html and inlines:
 *   - the JS bundle (as an inline ES module),
 *   - the CSS bundle with every font embedded as a base64 data URI,
 *   - the AudioWorklet processor source (exposed as window.__ST1_WORKLET_SOURCE__
 *     so the app can load it via a Blob URL instead of a sibling file),
 *   - the favicon and apple-touch-icon,
 * and drops the web manifest / service worker link (no external requests remain).
 *
 * Output: release/MONOCHORD-ST1/MONOCHORD-ST1.html
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const outDir = join(root, 'release', 'MONOCHORD-ST1');
const outFile = join(outDir, 'MONOCHORD-ST1.html');

const MIME = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
};

function dataUri(filePath, mime) {
  return `data:${mime};base64,${readFileSync(filePath).toString('base64')}`;
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('[build-single] dist/index.html not found. Run `npm run build` first.');
  process.exit(1);
}

let html = readFileSync(join(dist, 'index.html'), 'utf8');

const cssTag = html.match(/<link[^>]+rel="stylesheet"[^>]*>/i);
const jsTag = html.match(/<script[^>]+type="module"[^>]*src="[^"]+"[^>]*><\/script>/i);
if (!cssTag || !jsTag) {
  console.error('[build-single] Could not locate the built stylesheet or module script in dist/index.html.');
  process.exit(1);
}

const cssHref = cssTag[0].match(/href="([^"]+)"/)[1];
const jsSrc = jsTag[0].match(/src="([^"]+)"/)[1];

// ---- CSS + fonts ---------------------------------------------------------
let css = readFileSync(join(dist, cssHref.replace(/^\//, '')), 'utf8');
let fontCount = 0;
css = css.replace(/url\((['"]?)(\/assets\/[^)'"]+\.(woff2?|png|jpe?g|svg))\1\)/g, (_m, _q, href, ext) => {
  const file = join(dist, href.replace(/^\//, ''));
  if (!existsSync(file)) throw new Error(`[build-single] Missing CSS asset: ${href}`);
  fontCount += 1;
  return `url("${dataUri(file, MIME[ext])}")`;
});
const leftoverCssUrls = css.match(/url\(\s*['"]?\/[^)]*\)/g);
if (leftoverCssUrls) {
  throw new Error(`[build-single] Un-inlined absolute CSS url(): ${leftoverCssUrls.slice(0, 3).join(', ')}`);
}
css = css.replace(/<\/style/gi, '<\\/style');

// ---- JS bundle -----------------------------------------------------------
let js = readFileSync(join(dist, jsSrc.replace(/^\//, '')), 'utf8');
const assetRefs = js.match(/\/assets\/[A-Za-z0-9._-]+/g);
if (assetRefs) {
  console.warn('[build-single] Note: JS mentions asset paths (expected none):', [...new Set(assetRefs)].slice(0, 5));
}
js = js.replace(/<\/script/gi, '<\\/script');

// ---- Worklet source ------------------------------------------------------
const workletPath = existsSync(join(dist, 'pitch-processor.js'))
  ? join(dist, 'pitch-processor.js')
  : join(root, 'public', 'pitch-processor.js');
const workletSource = readFileSync(workletPath, 'utf8');
const workletLiteral = JSON.stringify(workletSource)
  .replace(/</g, '\\u003c')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');

// ---- Icons & manifest link ----------------------------------------------
const faviconPath = join(dist, 'favicon.svg');
if (existsSync(faviconPath)) {
  const uri = dataUri(faviconPath, 'image/svg+xml');
  html = html.replace(/href="\/favicon\.svg"/g, () => `href="${uri}"`);
}
const appleIconPath = join(dist, 'icons', 'apple-touch-icon.png');
if (existsSync(appleIconPath)) {
  const uri = dataUri(appleIconPath, 'image/png');
  html = html.replace(/href="\/icons\/apple-touch-icon\.png"/g, () => `href="${uri}"`);
}
html = html.replace(/\s*<link[^>]+rel="manifest"[^>]*>/i, () => '');

// ---- Inline CSS / worklet / JS -------------------------------------------
// NOTE: always pass a function as the replacement. The bundle contains many
// `$&`, `$'` and `$`` sequences that String.replace would otherwise expand as
// substitution patterns and corrupt the page.
html = html.replace(cssTag[0], () => `<style>${css}</style>`);
html = html.replace(
  '</head>',
  () =>
    `  <script>window.__ST1_SINGLE_FILE__=true;window.__ST1_WORKLET_SOURCE__=${workletLiteral};</script>\n  </head>`,
);
html = html.replace(jsTag[0], () => `<script type="module">\n${js}\n</script>`);

const banner = `<!--\n  MONOCHORD ST-1 · 单文件离线版 (standalone single-file build)\n  All CSS, JS, fonts and the AudioWorklet processor are embedded in this file.\n  It makes no network requests and runs directly from file://, a phone's Downloads\n  folder or any HTTPS static host. Microphone access requires HTTPS (or localhost);\n  the built-in Debug Tone works anywhere.\n-->`;
html = html.replace('<!doctype html>', `<!doctype html>\n${banner}`);

// ---- Sanity checks: nothing may still point at external build assets ------
const leftoverAssets = html.match(/\/assets\/[A-Za-z0-9._-]+/g);
if (leftoverAssets) {
  throw new Error(`[build-single] Output still references build assets: ${[...new Set(leftoverAssets)].slice(0, 5).join(', ')}`);
}
if (/rel="manifest"/i.test(html)) throw new Error('[build-single] Manifest link was not stripped.');
if (/<script[^>]+\bsrc=/i.test(html)) throw new Error('[build-single] Output still contains an external script tag.');
if ((html.match(/<\/html>/gi) ?? []).length !== 1) throw new Error('[build-single] Output HTML structure is corrupted.');

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, html, 'utf8');

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
console.log('[build-single] Wrote', outFile);
console.log(
  `[build-single] ${kb(statSync(outFile).size)} | inline JS ${kb(Buffer.byteLength(js))} | inline CSS ${kb(Buffer.byteLength(css))} (${fontCount} font files embedded) | worklet ${kb(Buffer.byteLength(workletSource))}`,
);
