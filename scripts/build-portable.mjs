// Version Windows prête à l'emploi : dist/FILORBE-<version>-Windows-portable.zip (à décompresser, puis ouvrir FILORBE.exe).
// Les fichiers d'Electron sont livrés SANS AUCUNE MODIFICATION (FILORBE.exe = electron.exe renommé) : Windows (Smart App Control)
// reconnaît les fichiers officiels d'Electron, alors qu'il bloque un exécutable modifié et non signé. Ne pas changer l'icône ni les fuses ici.
import { cpSync, mkdirSync, rmSync, renameSync, existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const name = `FILORBE-${pkg.version}-Windows-portable`; const dir = join('dist', name); const zip = join('dist', `${name}.zip`);
const edist = join('node_modules', 'electron', 'dist');
for (const f of ['out/main/index.js', 'THIRD-PARTY-NOTICES.md', 'LICENSE', join(edist, 'electron.exe')]) if (!existsSync(f)) { console.error(`introuvable : ${f}`); process.exit(1); }
rmSync(dir, { recursive: true, force: true }); rmSync(zip, { force: true }); mkdirSync('dist', { recursive: true });
cpSync(edist, dir, { recursive: true, filter: (s) => !s.endsWith('default_app.asar') });
renameSync(join(dir, 'electron.exe'), join(dir, 'FILORBE.exe')); renameSync(join(dir, 'LICENSE'), join(dir, 'LICENSE-ELECTRON.txt'));
if (sha(join(dir, 'FILORBE.exe')) !== sha(join(edist, 'electron.exe'))) { console.error('FILORBE.exe diffère du fichier officiel'); process.exit(1); }
const app = join(dir, 'resources', 'app'); mkdirSync(app, { recursive: true });
cpSync('out', join(app, 'out'), { recursive: true, filter: (s) => !s.endsWith('.map') }); cpSync('mcp', join(app, 'mcp'), { recursive: true });
const { name: n, version, description, author, homepage, license, main } = pkg;
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: n, version, description, author, homepage, license, main }, null, 2) + '\n');
for (const d of ['luxon', 'uuid', 'zod']) cpSync(join('node_modules', d), join(app, 'node_modules', d), { recursive: true, filter: (s) => !s.endsWith('.map') });
const sq = join('node_modules', 'better-sqlite3'); const dst = join(app, 'node_modules', 'better-sqlite3'); mkdirSync(join(dst, 'prebuilds'), { recursive: true });
cpSync(join(sq, 'lib'), join(dst, 'lib'), { recursive: true }); for (const f of ['package.json', 'LICENSE', 'prebuilds/win32-x64.node']) copyFileSync(join(sq, f), join(dst, f));
copyFileSync('LICENSE', join(dir, 'LICENSE.txt')); copyFileSync('THIRD-PARTY-NOTICES.md', join(dir, 'THIRD-PARTY-NOTICES.md')); copyFileSync('GUIDE_UTILISATEUR.md', join(dir, 'GUIDE_UTILISATEUR.md'));
writeFileSync(join(dir, 'LISEZ-MOI.txt'), `FILORBE ${version} - Windows 11, 64 bits\r\n\r\n1. Decompressez tout le dossier (clic droit sur le ZIP, puis "Extraire tout").\r\n2. Ouvrez FILORBE.exe.\r\n\r\nVos donnees restent sur votre ordinateur, dans %APPDATA%\\MonEspace.\r\nPour supprimer FILORBE, supprimez ce dossier. Vos donnees ne sont pas effacees.\r\n\r\nCode source et aide : https://github.com/piacentini-labs/filorbe\r\nLicence : GPL-3.0-only (LICENSE.txt)\r\n`);
const r = spawnSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', resolve(zip), '-C', 'dist', name], { stdio: 'inherit' });
if (r.status !== 0) { console.error('échec du ZIP'); process.exit(1); }
writeFileSync(join('dist', 'SHA256SUMS.txt'), `${sha(zip)}  ${name}.zip\n`);
console.log(`${zip}\nSHA-256 : ${sha(zip)}`);
