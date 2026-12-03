'use strict';
// Which URLs may load inside the app window, and which go to the system browser.
// Pure functions, no Electron imports, so test/policy.test.js can check them with plain node.

const APP_ORIGIN = 'https://supercharting.com';

// Hosts the app window may navigate to. Everything else opens in the system browser.
// supercharting.com and its subdomains, plus the payment gateway pages checkout redirects through.
const IN_APP_HOSTS = [/^(?:[a-z0-9-]+\.)*supercharting\.com$/, /^(?:[a-z0-9-]+\.)*cashfree\.com$/];

// Hosts that must never load inside the app even though a site page links them:
// Google blocks sign-in inside embedded browsers, so sign-in goes to the system browser.
const ALWAYS_EXTERNAL = [/^accounts\.google\.com$/, /^(?:[a-z0-9-]+\.)*googleusercontent\.com$/];

function parse(u) {
  try { return new URL(u); } catch { return null; }
}

function isInApp(u) {
  const p = parse(u);
  if (!p || p.protocol !== 'https:' || p.username || p.password || p.port) return false;
  const h = p.hostname.toLowerCase();
  if (ALWAYS_EXTERNAL.some((r) => r.test(h))) return false;
  return IN_APP_HOSTS.some((r) => r.test(h));
}

// The site starts Google sign-in at /auth/google: that path also leaves the app.
function isSignIn(u) {
  const p = parse(u);
  return !!p && isInApp(u) && /^\/auth\/google(\/|$)/.test(p.pathname);
}

// Only plain web links and mail links may be handed to the operating system. No file:, smb:, custom schemes,
// no credentials in the URL, length capped.
function isSafeExternal(u) {
  if (typeof u !== 'string' || u.length > 4096) return false;
  const p = parse(u);
  if (!p) return false;
  if (p.protocol === 'mailto:') return true;
  if (p.protocol !== 'https:' && p.protocol !== 'http:') return false;
  return !p.username && !p.password && !!p.hostname;
}

// Google sign-in hand-back. The browser finishes Google sign-in, then opens supercharting://auth?code=<43 chars>.
// Returns the code, or null for anything else (other hosts, paths, extra junk).
function handbackCode(u) {
  const p = parse(u);
  if (!p || p.protocol !== 'supercharting:' || p.hostname !== 'auth' || p.username || p.password || p.port) return null;
  if (p.pathname && p.pathname !== '/') return null;
  const code = p.searchParams.get('code') || '';
  return /^[A-Za-z0-9_-]{43}$/.test(code) && [...p.searchParams.keys()].length === 1 ? code : null;
}

// The browser URL that starts Google sign-in for the app: the site's own /auth/google plus the app's challenge.
// Keeps the page's ?next= (a site path only).
function googleStartUrl(signInUrl, challenge) {
  const p = parse(signInUrl);
  const next = p && p.searchParams.get('next');
  const q = new URLSearchParams({ desktop: challenge });
  if (next && next.startsWith('/') && !next.startsWith('//')) q.set('next', next);
  return APP_ORIGIN + '/auth/google?' + q.toString();
}

module.exports = { APP_ORIGIN, isInApp, isSignIn, isSafeExternal, handbackCode, googleStartUrl };
