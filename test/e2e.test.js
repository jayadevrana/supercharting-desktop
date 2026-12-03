'use strict';
// End-to-end checks of src/main.js in a real Electron window against the live site (no sign-in).
const { _electron } = require('playwright-core');
const assert = require('assert');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, cond, info = '') => { results.push([cond ? 'PASS' : 'FAIL', name, info]); };

(async () => {
  const app = await _electron.launch({ args: [path.join(__dirname, '..')], env: { ...process.env, SC_DEV: '' } });
  // record what the shell hands to the system browser instead of really opening it
  await app.evaluate(({ shell }) => { global.__ext = []; shell.openExternal = async (u) => { global.__ext.push(u); }; });
  const ext = () => app.evaluate(() => global.__ext.slice());
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  ok('loads the live site', win.url().startsWith('https://supercharting.com/'), win.url());
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]; const p = w.webContents.getLastWebPreferences();
    return { contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, sandbox: p.sandbox, webSecurity: p.webSecurity, webviewTag: p.webviewTag };
  });
  ok('webPreferences locked', prefs.contextIsolation && !prefs.nodeIntegration && prefs.sandbox && prefs.webSecurity && !prefs.webviewTag, JSON.stringify(prefs));
  const nodeLeak = await win.evaluate(() => [typeof require, typeof process, typeof module].join(','));
  ok('no Node in the page', nodeLeak === 'undefined,undefined,undefined', nodeLeak);

  // chart renders
  await win.goto('https://supercharting.com/chart/');
  await win.waitForSelector('canvas', { timeout: 45000 }).catch(() => {});
  await sleep(8000);
  const canv = await win.evaluate(() => [...document.querySelectorAll('canvas')].filter((c) => c.width > 200 && c.height > 100).length);
  ok('chart canvases drawn', canv > 0, canv + ' canvases');
  await win.screenshot({ path: path.join(__dirname, 'shots', 'e2e-chart.png') });

  // blocked navigation: off-site location change stays on the site, goes to the browser
  const before = win.url();
  await win.evaluate(() => { location.href = 'https://example.com/'; });
  await sleep(2500);
  ok('off-site navigation blocked', win.url().startsWith('https://supercharting.com/'), win.url());
  ok('off-site link sent to system browser', (await ext()).includes('https://example.com/'));
  // look-alike host
  await win.evaluate(() => { location.href = 'https://supercharting.com.evil.example/'; }).catch(() => {});
  await sleep(1500);
  ok('look-alike host blocked', win.url().startsWith('https://supercharting.com/'), win.url());
  // file: and custom schemes never reach the OS
  await win.evaluate(() => { location.href = 'file:///C:/Windows/System32/calc.exe'; }).catch(() => {});
  await sleep(1000);
  ok('file: URL blocked and not opened', win.url().startsWith('https://supercharting.com/') && !(await ext()).some((u) => u.startsWith('file:')));
  // window.open: no new Electron window
  await win.evaluate(() => window.open('https://example.org/popup'));
  await sleep(1500);
  const wins = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  ok('window.open makes no new window', wins === 1, wins + ' windows');
  ok('window.open goes to system browser', (await ext()).includes('https://example.org/popup'));

  // Google sign-in leaves the app
  await win.goto(before).catch(() => {});
  await win.evaluate(() => { location.href = '/auth/google'; });
  await sleep(2500);
  ok('Google sign-in opens in system browser', (await ext()).some((u) => /\/auth\/google/.test(u)), JSON.stringify(await ext()));
  ok('app window stays on site after sign-in click', win.url().startsWith('https://supercharting.com/'), win.url());

  // Google hand-back: the browser URL carries only a challenge; a supercharting:// link brings back a code, and the app
  // POSTs code + verifier (whose SHA-256 is the challenge) to the site in its own window
  const { spawnSync } = require('child_process');
  const crypto = require('crypto');
  const start = (await ext()).find((u) => /\/auth\/google/.test(u)) || '';
  const challenge = new URL(start, 'https://x').searchParams.get('desktop') || '';
  ok('sign-in URL carries a 43-char challenge', /^https:\/\/supercharting\.com\/auth\/google\?desktop=[A-Za-z0-9_-]{43}(&|$)/.test(start), start);
  await app.evaluate(({ dialog }) => { global.__dlg = []; dialog.showMessageBox = async (_w, o) => { global.__dlg.push(o.message); return { response: 0 }; }; });
  const CODE = 'c'.repeat(43);
  const posted = win.waitForRequest((r) => r.url() === 'https://supercharting.com/auth/desktop', { timeout: 20000 }).catch(() => null);
  spawnSync(require('electron'), [path.join(__dirname, '..'), 'supercharting://auth?code=' + CODE], { timeout: 20000 });
  const req = await posted;
  const form = new URLSearchParams(req ? req.postData() || '' : '');
  const verifier = form.get('verifier') || '';
  ok('hand-back link makes the app POST to /auth/desktop', !!req && req.method() === 'POST', req ? req.method() : 'no request');
  ok('POST carries the code from the link', form.get('code') === CODE, form.get('code'));
  ok('verifier matches the challenge', !!verifier && crypto.createHash('sha256').update(verifier).digest('base64url') === challenge);
  ok('verifier never left the app before', !start.includes(verifier));
  await sleep(1500);
  // the same link again (no sign-in pending now), and a malformed one: no POST, a "start again" note at most
  const again = win.waitForRequest((r) => r.url().includes('/auth/desktop'), { timeout: 6000 }).catch(() => null);
  spawnSync(require('electron'), [path.join(__dirname, '..'), 'supercharting://auth?code=' + CODE], { timeout: 20000 });
  spawnSync(require('electron'), [path.join(__dirname, '..'), 'supercharting://evil?code=' + CODE], { timeout: 20000 });
  ok('unrequested link does not sign in', !(await again));
  const dlg = await app.evaluate(() => global.__dlg.slice());
  ok('unrequested link shows "start again"', dlg.length === 1 && /start Google sign-in/.test(dlg[0]), JSON.stringify(dlg));
  await win.goto(before).catch(() => {});

  // permissions
  const perms = await win.evaluate(async () => {
    const n = await Notification.requestPermission();
    const geo = await new Promise((r) => navigator.geolocation.getCurrentPosition(() => r('granted'), (e) => r('denied:' + e.code), { timeout: 4000 }));
    let cam; try { await navigator.mediaDevices.getUserMedia({ video: true }); cam = 'granted'; } catch (e) { cam = 'denied:' + e.name; }
    let clip; try { await navigator.clipboard.readText(); clip = 'granted'; } catch (e) { clip = 'denied:' + e.name; }
    return { n, geo, cam, clip };
  });
  ok('notifications allowed', perms.n === 'granted', perms.n);
  ok('geolocation denied', perms.geo.startsWith('denied'), perms.geo);
  ok('camera denied', perms.cam.startsWith('denied'), perms.cam);
  ok('clipboard read denied', perms.clip.startsWith('denied'), perms.clip);

  // a second launch hands focus to the first and exits
  const t = Date.now();
  const r2 = spawnSync(require('electron'), [path.join(__dirname, '..')], { timeout: 20000 });
  ok('single instance: second launch exits', r2.status === 0 && Date.now() - t < 20000, 'status ' + r2.status);

  await app.close();
  for (const [s, n, i] of results) console.log(s, '-', n, i ? '(' + i + ')' : '');
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(failed ? failed + ' FAILED' : 'all ' + results.length + ' passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
