'use strict';
// electron-builder afterPack hook: flips Electron fuses in the packaged binary (cannot be changed at run time).
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

module.exports = async (ctx) => {
  // the main binary: SuperCharting.exe on Windows, the app's lowercase name on Linux
  const fs = require('fs');
  const pick = ctx.electronPlatformName === 'win32'
    ? (f) => /\.exe$/i.test(f) && !/^(elevate|Uninstall)/i.test(f)
    : (f) => /^(supercharting|SuperCharting)(-desktop)?$/.test(f);
  const name = fs.readdirSync(ctx.appOutDir).find(pick);
  if (!name) throw new Error('fuses: main binary not found in ' + ctx.appOutDir);
  const exe = path.join(ctx.appOutDir, name);
  await flipFuses(exe, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: ctx.electronPlatformName === 'darwin',
    [FuseV1Options.RunAsNode]: false,                              // no ELECTRON_RUN_AS_NODE
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,   // NODE_OPTIONS ignored
    [FuseV1Options.EnableNodeCliInspectArguments]: false,          // --inspect ignored
    [FuseV1Options.EnableCookieEncryption]: true,                  // cookies encrypted with the OS key store
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  });
};
