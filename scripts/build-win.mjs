// Chaîne de distribution : pack (+ fuses) -> [signature via sign.cjs] -> installeur -> vérifications -> SHA-256.
import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' && cmd === 'npx' }); if (r.status !== 0) { console.error(`échec : ${cmd} ${args.join(' ')}`); process.exit(r.status ?? 1); } };
const mode = process.env.SIGNING_MODE || 'none';
const args = ['electron-builder', '--win', '--x64'];
if (mode !== 'none') {
  if (!existsSync('electron-builder.signing.yml')) { console.error('SIGNING_MODE≠none : electron-builder.signing.yml (non versionné) est requis.'); process.exit(1); }
  args.push('--config', 'electron-builder.yml', '--config', 'electron-builder.signing.yml');
}
run('npx', args);
const exe = 'dist/win-unpacked/MON ESPACE.exe';
run('node', ['scripts/verify-fuses.cjs', exe]);
const setup = readdirSync('dist').find((f) => /Setup.*\.exe$/.test(f));
if (!setup) { console.error('installeur introuvable'); process.exit(1); }
run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/verify-signature.ps1', '-Path', join('dist', setup)]);
const sha = createHash('sha256').update(readFileSync(join('dist', setup))).digest('hex');
writeFileSync(join('dist', setup + '.sha256'), `${sha}  ${setup}\n`);
console.log(`\nInstalleur : dist/${setup}\nSHA-256 : ${sha}`);
