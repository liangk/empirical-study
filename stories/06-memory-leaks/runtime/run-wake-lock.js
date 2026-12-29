#!/usr/bin/env node
/**
 * BigBlueButton's wake-lock/service.js on its own in Chromium: how many listeners
 * are added, and wake locks asked for, as the user keeps returning to the tab.
 *
 * Usage: KEEP=<trees kept by scan-repo.js> node run-wake-lock.js
 * Env:   CHROMIUM  path of a Chromium to use instead of playwright's own
 *
 * The file is the project's own; its imports and navigator.wakeLock are stand-ins,
 * and a return to the tab is a dispatched visibilitychange event.
 * Writes ../results/runtime-wake-lock.json.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const FILE = '242/bigbluebutton-html5/imports/ui/components/wake-lock/service.js';
(async () => {
  const src = fs.readFileSync(path.join(process.env.KEEP, FILE), 'utf8')
    .replace(/^import .*$/gm, '').replace(/export default \{[\s\S]*$/, 'window.wakeLock = wakeLock;')
    .replace('class WakeLock', 'var WakeLock = class').replace('const wakeLock', 'var wakeLock');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e.message); process.exitCode = 1; });
  await page.evaluate(async (code) => {
    window.added = 0; window.requests = 0;
    const add = document.addEventListener.bind(document);
    document.addEventListener = (...a) => { window.added++; add(...a); };
    window.meetingClientSettings = { public: { app: { wakeLock: { enabled: true } } } };
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.requests++; return new EventTarget(); } }, configurable: true });
    (0, eval)(`var deviceInfo = { isMobile: true }, logger = { warn() {} };${code}`);
    await window.wakeLock.request();
  }, src);
  const rows = [];
  for (let returns = 0; returns <= 8; returns++) {
    if (returns) await page.evaluate(async () => { document.dispatchEvent(new Event('visibilitychange')); await new Promise((r) => setTimeout(r, 30)); });
    rows.push({ returns, ...(await page.evaluate(() => ({ listenersAdded: window.added, wakeLockRequests: window.requests }))) });
  }
  console.table(rows);
  fs.writeFileSync(path.join(__dirname, '..', 'results', 'runtime-wake-lock.json'), JSON.stringify({ chromium: browser.version(), file: FILE.slice(4), rows }, null, 2) + '\n');
  await browser.close();
})();
