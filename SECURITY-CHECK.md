# SECURITY-CHECK — SuperCharting desktop 1.0.0

Checked 3 Dec 2026 on Windows 11 x64. "Test" = how it was proven: `npm test` (policy unit tests, 25 cases),
`test/e2e.test.js` (17 checks in a real Electron window against the live site), or a check on the installed x64 build.

| # | Item | Result | Proof |
|---|------|--------|-------|
| 1 | `contextIsolation: true` | PASS | e2e: read back from `getLastWebPreferences()` |
| 2 | `nodeIntegration: false` (also in workers and sub-frames) | PASS | e2e: `typeof require/process/module` in the page are all `undefined` |
| 3 | `sandbox: true` | PASS | e2e: webPreferences read-back |
| 4 | `webSecurity: true`, `allowRunningInsecureContent: false` | PASS | e2e: webPreferences read-back |
| 5 | No remote module, no preload, no IPC | PASS | the shell exposes nothing to the page; `@electron/remote` not installed (`npm ls`) |
| 6 | `<webview>` disabled | PASS | `webviewTag: false` + `will-attach-webview` refused |
| 7 | Strict CSP | PASS | site pages keep the site's own CSP (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval' cdn.jsdelivr.net; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`); the shell's only local page (offline.html) gets `default-src 'none'` |
| 8 | Navigation allowlist: `https://supercharting.com` + subdomains, `*.cashfree.com` (checkout). https only, no port, no user:pass in URL | PASS | unit: 15 allow/deny cases incl. `supercharting.com.evil.com`, `evilsupercharting.com`, `:8443`, `http:`; e2e: off-site and look-alike navigation stay on the site |
| 9 | Every other link → system browser via `shell.openExternal`, with validation (http/https/mailto only, no credentials, ≤4096 chars) | PASS | e2e: example.com handed to the browser; `file:///…calc.exe` neither loaded nor opened; unit: `file:`, `smb:`, `ms-settings:`, `javascript:`, `vbscript:` refused |
| 10 | `window.open` / `target=_blank` never makes a second Electron window | PASS | e2e: 1 window after `window.open` |
| 11 | Google sign-in (`/auth/google`, `accounts.google.com`) opens in the system browser | PASS | e2e: `/auth/google` handed to the browser, app window stays on the site. See "Known limits" |
| 12 | Permissions: all denied except notifications (only for supercharting.com) | PASS | e2e: notifications `granted`; geolocation, camera, clipboard-read denied; device (USB/HID/serial) handler returns false |
| 13 | Downloads only from the site itself (or the page's own blob:/data: exports) | PASS | `will-download` guard |
| 14 | DevTools disabled in production | PASS | `devTools: false` unless unpackaged + `SC_DEV=1`; `devtools-opened` closes them |
| 15 | Debugger switches refused (`--remote-debugging-port`, `--inspect`, `--js-flags`) | PASS | installed x64: exit code 1, port 9333 stays closed |
| 16 | electron-fuses | PASS | installed x64 and ia32, `@electron/fuses read`: RunAsNode **off**, NODE_OPTIONS **off**, `--inspect` args **off**, cookie encryption **on**, asar integrity **on**, only-load-from-asar **on**, file: extra privileges **off**; `ELECTRON_RUN_AS_NODE=1 SuperCharting.exe -e …` does not run Node |
| 17 | Single instance | PASS | e2e: second launch exits 0 and focuses the first |
| 18 | Dependencies pinned | PASS | exact versions in package.json (`-E`), package-lock.json committed, `tar` override pinned to 8.1.0 |
| 19 | `npm audit` — shipped code | PASS | `npm audit --omit=dev`: **0 vulnerabilities** (only `electron-updater` and its deps ship) |
| 20 | `npm audit` — build tools | ACCEPTED | 6 moderate: `minimatch` ReDoS inside electron-builder / @electron/asar. Never shipped; only our own glob patterns reach it. The fix is a forced major bump that breaks electron-builder. Re-check on each release |
| 21 | Electron version | PASS | x64/arm64: Electron 45.6.0 (current). ia32: Electron 43.8.13 — Electron 44+ has no 32-bit Windows build; 43 is still inside Electron's three-major support window. When 46 ships, 43 leaves support: drop 32-bit or accept an unpatched runtime then |
| 22 | Updates | PASS (by design) | electron-updater only reads the newest version number from the release feed over HTTPS; the user is sent to supercharting.com/download for the file. Nothing unsigned is downloaded or run silently |
| 23 | Secrets | PASS | repo grep: no keys, tokens or passwords; the only token is the CI's own `github.token` |

## Code signing (not done, on purpose)

No Windows certificate yet (owner decision: no Apple/Microsoft spend for now). Windows SmartScreen therefore shows
**"Windows protected your PC"** on first run. Users click **More info → Run anyway**. The download page says this and
lists the SHA-256 of every file so users can check what they got (`Get-FileHash .\file.exe` in PowerShell,
`sha256sum file` on Linux). Linux packages are not signed either (normal for AppImage; .deb is installed with `apt`/`dpkg`).

## Known limits

- **Google sign-in finishes in the browser, not the app.** Google refuses sign-in inside embedded browsers, so the app hands
  it to the system browser; the session cookie then lives in the browser. Email + password sign-in works inside the app.
  A one-time hand-back (browser → `supercharting://` link → app) needs a small server-side change and is a follow-up.
- Payment pages: checkout stays inside the app while on supercharting.com / cashfree.com. If a bank's 3-D Secure page is
  reached by a top-level redirect to another domain, it opens in the system browser instead.
