# SuperCharting desktop

A small, locked-down Electron window onto https://supercharting.com for Windows and Linux. The app loads the live site, so every site update reaches it without a new install.

- Download: https://supercharting.com/download
- Security checklist: [SECURITY-CHECK.md](SECURITY-CHECK.md)
- Build Windows: `npm ci && npm run dist:win && npm run checksums` (files in `release/`)
- Build Linux: GitHub Actions `linux-build` on a `v*` tag (AppImage + .deb, x64 and arm64)
