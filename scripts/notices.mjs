// Écrit THIRD-PARTY-NOTICES.md : composants livrés avec FILORBE (dépendances d'exécution) et texte de leurs licences.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
const items = Object.entries(lock).filter(([k, p]) => k && !p.dev && !p.optional && existsSync(k)).map(([k]) => {
  const p = JSON.parse(readFileSync(join(k, 'package.json'), 'utf8'));
  const f = readdirSync(k).find((n) => /^(licen[cs]e|copying)/i.test(n));
  return { name: p.name, version: p.version, license: typeof p.license === 'string' ? p.license : p.license?.type ?? '?', text: f ? readFileSync(join(k, f), 'utf8').replace(/\r\n/g, '\n').trim() : '' };
}).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const bad = items.filter((i) => !/^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|0BSD)$/.test(i.license));
if (bad.length) { console.error('Licence à vérifier :', bad.map((i) => `${i.name} (${i.license})`).join(', ')); process.exit(1); }
const electron = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version;
const out = ['# Third-party notices', '', 'FILORBE is distributed under GPL-3.0-only. It includes the components below, each under its own license.', '',
  `- **Electron ${electron}** (MIT) and Chromium: see \`LICENSE-ELECTRON.txt\` and \`LICENSES.chromium.html\` in the Windows download.`,
  '- **SQLite** (public domain), included in better-sqlite3.', '', '| Component | Version | License |', '|---|---|---|', ...items.map((i) => `| ${i.name} | ${i.version} | ${i.license} |`), ''];
for (const i of items) if (i.text) out.push(`## ${i.name} ${i.version}`, '', '```text', i.text, '```', '');
writeFileSync('THIRD-PARTY-NOTICES.md', out.join('\n'));
console.log(`${items.length} composants ; sans texte de licence : ${items.filter((i) => !i.text).map((i) => i.name).join(', ') || 'aucun'}`);
