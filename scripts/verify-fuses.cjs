const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');
const exe = process.argv[2];
const expected = { [FuseV1Options.RunAsNode]: false, [FuseV1Options.EnableCookieEncryption]: true, [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, [FuseV1Options.EnableNodeCliInspectArguments]: false, [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true, [FuseV1Options.OnlyLoadAppFromAsar]: true, [FuseV1Options.GrantFileProtocolExtraPrivileges]: false };
getCurrentFuseWire(exe).then((w) => {
  const bad = Object.entries(expected).filter(([k, v]) => (w[k] === 49) !== v);
  if (bad.length) { console.error('FUSES NON CONFORMES :', bad.map(([k]) => FuseV1Options[k]).join(', ')); process.exit(1); }
  console.log('fuses conformes');
});
