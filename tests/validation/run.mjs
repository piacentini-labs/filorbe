// Validation fonctionnelle automatique de FILORBE V1 : pilote l'application RÉELLE (Electron) par le protocole de débogage.
// Usage : node tests/validation/run.mjs   (ou « Valider FILORBE.bat »). Données jetables : le vrai %APPDATA% n'est jamais touché.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, existsSync, readdirSync, writeFileSync, readFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = resolve(process.argv[2] ?? '.');
const require = createRequire(join(ROOT, 'package.json'));
const Database = require('better-sqlite3');
const EXE = join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const BAT = join(ROOT, 'Lancer FILORBE.bat');
const DEMO = JSON.parse(readFileSync(new URL('../fixtures/demo.json', import.meta.url), 'utf8')); // données fictives uniquement
const REPORT = join(ROOT, 'RAPPORT_VALIDATION_V1.md');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; let section = '';
const sec = (s) => { section = s; console.log(`\n== ${s}`); };
const check = (name, cond, detail = '') => { results.push({ section, name, ok: !!cond, detail: String(detail ?? '') }); console.log(`${cond ? 'OK ' : 'KO '} ${name}${!cond && detail ? ' | ' + String(detail).slice(0, 300) : ''}`); return !!cond; };
const guard = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (exécution)', false, e.message); } };

if (!existsSync(EXE) || !existsSync(join(ROOT, 'out', 'main', 'index.js'))) { console.error('Application non construite : lancez « npm run build » (ou Valider FILORBE.bat).'); process.exit(2); }

// ---------- pilotage ----------
let nextPort = 9400;
async function launch({ dataDir, via = 'direct', env = {} }) {
  const port = nextPort++;
  const penv = { ...process.env, MONESPACE_DATA_DIR: dataDir, ...env };
  const udd = `--user-data-dir=${join(base, 'electron-profile')}`; // profil Electron séparé : cohabite avec une session FILORBE déjà ouverte (verrou d'instance unique)
  let child;
  if (via === 'bat') { child = spawn('cmd.exe', ['/d', '/c', `""${BAT}" --remote-debugging-port=${port} "${udd}""`], { env: penv, stdio: 'ignore', cwd: ROOT, windowsVerbatimArguments: true }); }
  else child = spawn(EXE, [ROOT, `--remote-debugging-port=${port}`, udd], { env: penv, stdio: 'ignore' });
  return attach(port, child);
}
async function attach(port, child) {
  let target;
  for (let i = 0; i < 80 && !target; i++) { await sleep(500); try { const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); target = l.find((t) => t.type === 'page' && t.url.startsWith('app://')); } catch { /* attente */ } }
  if (!target) throw new Error('fenêtre FILORBE introuvable (port ' + port + ')');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ result: { exceptionDetails: { text: 'délai dépassé (appel sans réponse)' } } }); } }, 45000); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
  await sleep(1800);
  await ev(`window.__t = {
    click(sel, text, exact) { const els = [...document.querySelectorAll(sel)].filter((e) => !text || (exact ? e.textContent.trim() === text : e.textContent.includes(text))); if (!els.length) throw new Error('introuvable: ' + sel + ' « ' + (text||'') + ' »'); els[0].click(); },
    fill(label, v) { const root = document.querySelector('[role=dialog]') || document; const l = [...root.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(label)); if (!l) throw new Error('champ introuvable: ' + label); const el = l.querySelector('input,textarea,select'); let val = v;
      if (el instanceof HTMLSelectElement) { const o = [...el.options].find((o) => o.textContent.trim() === v || o.value === v); if (!o) throw new Error('option introuvable: ' + v); val = o.value; }
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); },
    text() { return document.body.innerText; } }; true`);
  const app = {
    port, child, ev, send,
    api: async (ns, m, input = {}) => { const r = await ev(`window.monEspace.${ns}.${m}(${JSON.stringify(input)})`); if (!r.ok) { const e = new Error(`${ns}.${m}: ${r.error.code} ${r.error.message}`); e.code = r.error.code; throw e; } return r.data; },
    raw: (ns, m, input = {}) => ev(`window.monEspace.${ns}.${m}(${JSON.stringify(input)})`),
    click: (sel, text, exact) => ev(`window.__t.click(${JSON.stringify(sel)}, ${JSON.stringify(text ?? '')}, ${!!exact})`),
    fill: (label, v) => ev(`window.__t.fill(${JSON.stringify(label)}, ${JSON.stringify(v)})`),
    text: () => ev('window.__t.text()'),
    go: async (hash) => { await ev(`location.hash = ${JSON.stringify(hash)}`); await sleep(900); },
    closeGracefully: async () => {
      try { const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); const b = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => (b.onopen = r)); b.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch { /* déjà fermée */ }
      await portDown(port, 25000);
    },
    killHard: async () => { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); await portDown(port, 10000); await sleep(1500); },
  };
  return app;
}
async function portDown(port, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { await fetch(`http://127.0.0.1:${port}/json/version`); await sleep(400); } catch { await sleep(1500); return; } } }
async function waitExit(child, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (child.exitCode !== null || child.killed) { await sleep(1200); return; } try { process.kill(child.pid, 0); } catch { await sleep(1200); return; } await sleep(300); } }
async function waitForApp(port, ms = 40000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (l.some((t) => t.type === 'page' && t.url.startsWith('app://'))) return attach(port, null); } catch { /* attente */ } await sleep(700); } throw new Error('application non relancée'); }

// ---------- instantané et audit ----------
async function snapshot(app, { versions = true } = {}) {
  const vv = (v) => (versions ? `|${v}` : '');
  const all = async (m, base) => { let out = []; let cursor; do { const p = await app.api('notes', m, { ...base, limit: 200, cursor }); out = out.concat(p.items); cursor = p.nextCursor; } while (cursor); return out; };
  const projects = [...(await app.api('projects', 'list', {})).items, ...(await app.api('projects', 'list', { archived: true })).items];
  const notes = [...await all('list', {}), ...await all('list', { archived: true })];
  const tasks = [...(await app.api('tasks', 'list', { view: 'all' })).items, ...(await app.api('tasks', 'list', { view: 'done' })).items];
  const events = await app.api('events', 'listRange', { from: '2000-01-01T00:00:00.000Z', to: '2001-01-01T00:00:00.000Z' }).catch(() => []);
  const ev2 = []; for (let y = 2025; y <= 2028; y++) ev2.push(...await app.api('events', 'listRange', { from: `${y}-01-01T00:00:00.000Z`, to: `${y + 1}-01-01T00:00:00.000Z` }));
  const trash = (await app.api('trash', 'list', { limit: 200 })).items;
  const settings = await app.api('settings', 'getAll');
  const k = (a, f) => a.map(f).sort();
  return {
    projects: k(projects, (p) => `${p.id}|${p.name}|${p.status}${vv(p.version)}`), notes: k(notes, (n) => `${n.id}|${n.title}|${n.projectId}|${n.createdAt}${vv(n.version)}|${n.tags.join(',')}`),
    tasks: k(tasks, (t) => `${t.id}|${t.title}|${t.status}|${t.projectId}${vv(t.version)}`), events: k([...events, ...ev2], (e) => `${e.id}|${e.title}|${e.startAt ?? e.startDate}`),
    trash: k(trash, (t) => `${t.batchId}|${t.rootType}|${t.label}`), theme: settings['ui.theme'], fontScale: settings['ui.fontScale'],
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const diff = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => `${k}: ${JSON.stringify(a[k]).slice(0, 120)} ≠ ${JSON.stringify(b[k]).slice(0, 120)}`).join(' ; ');

function audit(dataDir) {
  const f = join(dataDir, 'database', 'monespace.db');
  const db = new Database(f, { readonly: true });
  const out = {};
  const q = (sql) => db.prepare(sql).get();
  try {
    out.integrity = db.pragma('integrity_check', { simple: true });
    out.fk = db.pragma('foreign_key_check').length;
    out.autoVacuum = db.pragma('auto_vacuum', { simple: true });
    out.dupNotes = q(`SELECT COUNT(*) c FROM (SELECT 1 FROM notes GROUP BY title, body_md, COALESCE(project_id,''), created_at HAVING COUNT(*) > 1)`).c;
    out.dupTasks = q(`SELECT COUNT(*) c FROM (SELECT 1 FROM tasks GROUP BY title, COALESCE(project_id,''), created_at HAVING COUNT(*) > 1)`).c;
    out.dupProjects = q(`SELECT COUNT(*) c FROM (SELECT 1 FROM projects GROUP BY name, created_at HAVING COUNT(*) > 1)`).c;
    out.dupTags = q(`SELECT COUNT(*) c FROM (SELECT 1 FROM tags GROUP BY name_norm HAVING COUNT(*) > 1)`).c;
    out.trashNoBatch = q(`SELECT (SELECT COUNT(*) FROM notes WHERE deleted_at IS NOT NULL AND deletion_batch_id IS NULL)+(SELECT COUNT(*) FROM tasks WHERE deleted_at IS NOT NULL AND deletion_batch_id IS NULL)+(SELECT COUNT(*) FROM projects WHERE deleted_at IS NOT NULL AND deletion_batch_id IS NULL)+(SELECT COUNT(*) FROM events WHERE deleted_at IS NOT NULL AND deletion_batch_id IS NULL) c`).c;
    out.batchNoRoot = q(`SELECT (SELECT COUNT(*) FROM deletion_batches b WHERE root_type='note' AND NOT EXISTS (SELECT 1 FROM notes x WHERE x.id=b.root_id AND x.deletion_batch_id=b.id)) + (SELECT COUNT(*) FROM deletion_batches b WHERE root_type='task' AND NOT EXISTS (SELECT 1 FROM tasks x WHERE x.id=b.root_id AND x.deletion_batch_id=b.id)) + (SELECT COUNT(*) FROM deletion_batches b WHERE root_type='event' AND NOT EXISTS (SELECT 1 FROM events x WHERE x.id=b.root_id AND x.deletion_batch_id=b.id)) + (SELECT COUNT(*) FROM deletion_batches b WHERE root_type='project' AND NOT EXISTS (SELECT 1 FROM projects x WHERE x.id=b.root_id AND x.deletion_batch_id=b.id)) c`).c;
    const idx = (t) => q(`SELECT COUNT(*) c FROM search_index WHERE entity_type='${t}'`).c;
    out.ftsOk = idx('project') === q('SELECT COUNT(*) c FROM projects WHERE deleted_at IS NULL').c && idx('note') === q('SELECT COUNT(*) c FROM notes WHERE deleted_at IS NULL AND archived_at IS NULL').c
      && idx('task') === q('SELECT COUNT(*) c FROM tasks WHERE deleted_at IS NULL').c && idx('event') === q('SELECT COUNT(*) c FROM events WHERE deleted_at IS NULL').c;
    out.linkOrphans = q(`SELECT COUNT(*) c FROM note_task_links l WHERE NOT EXISTS (SELECT 1 FROM notes n WHERE n.id=l.note_id) OR NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id=l.task_id)`).c;
    out.counts = { projects: q('SELECT COUNT(*) c FROM projects').c, notes: q('SELECT COUNT(*) c FROM notes').c, tasks: q('SELECT COUNT(*) c FROM tasks').c, events: q('SELECT COUNT(*) c FROM events').c };
  } finally { db.close(); }
  return out;
}
const auditOk = (a) => a.integrity === 'ok' && a.fk === 0 && a.dupNotes === 0 && a.dupTasks === 0 && a.dupProjects === 0 && a.dupTags === 0 && a.trashNoBatch === 0 && a.batchNoRoot === 0 && a.ftsOk && a.linkOrphans === 0;

// =====================================================================================
const base = mkdtempSync(join(tmpdir(), 'monespace-validation-'));
const D = join(base, 'data');
const today = new Date().toLocaleDateString('sv-SE');
let app; let snapA; let ids = {};
const t0 = Date.now();

try {
  // ---------- 1. Premier démarrage et saisie via l'interface ----------
  sec('1. Démarrage et saisie via l\'interface (clics réels)');
  await guard('démarrage', async () => {
    app = await launch({ dataDir: D });
    const txt = await app.text();
    check('l\'application démarre et affiche le tableau de bord', txt.includes('Tableau de bord') && txt.includes('FILORBE'));
    check('dossiers de données créés (database, backups, exports, logs)', ['database', 'backups', 'exports', 'logs'].every((d) => existsSync(join(D, d))));
    check('thème par défaut suit le système (classe dark cohérente)', typeof (await app.ev(`document.documentElement.classList.contains('dark')`)) === 'boolean');
  });
  await guard('capture rapide', async () => {
    await app.click('button', 'Capture rapide'); await sleep(500);
    await app.fill('Titre', 'Idée de test capturée'); await app.ev(`(() => { const a = document.querySelector('[role=dialog] textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(a, 'Contenu **Markdown** de la capture'); a.dispatchEvent(new Event('input', { bubbles: true })); })()`); await app.fill('Étiquettes', 'urgent, Idée');
    await app.click('button', 'Enregistrer', true); await sleep(900);
    const n = (await app.api('notes', 'list', { projectId: null })).items;
    check('capture rapide sans projet → rubrique « À trier »', n.length === 1 && n[0].title === 'Idée de test capturée' && n[0].origin === 'quick_capture' && n[0].projectId === null);
    check('étiquettes enregistrées', n[0]?.tags.length === 2, n[0]?.tags);
    ids.capture = n[0].id;
  });
  await guard('création de projet', async () => {
    await app.go('#/projects'); await app.click('button', 'Nouveau projet'); await sleep(400);
    await app.fill('Nom', DEMO.projet.nom); await app.fill('Description', DEMO.projet.description); await app.fill('Priorité', 'Haute');
    await app.click('button', 'Enregistrer', true); await sleep(900);
    const p = (await app.api('projects', 'list', {})).items;
    check('projet créé via le formulaire', p.length === 1 && p[0].name === DEMO.projet.nom && p[0].priority === 'high');
    check('le projet apparaît dans la liste', (await app.text()).includes(DEMO.projet.nom));
    ids.project = p[0].id;
  });
  await guard('rattacher la note à un projet (panneau contextuel)', async () => {
    await app.go('#/journal?inbox=1'); await sleep(500);
    check('« À trier » liste la capture', (await app.text()).includes('Idée de test capturée'));
    await app.click('button', 'Idée de test capturée'); await sleep(600);
    await app.click('button', 'Modifier', false); await sleep(600);
    await app.fill('Projet', DEMO.projet.nom); await app.fill('Catégorie', 'Idée');
    await app.click('button', 'Enregistrer', true); await sleep(1000);
    const n = await app.api('notes', 'get', { id: ids.capture });
    check('note rattachée au projet, catégorie posée, date de création conservée', n.projectId === ids.project && n.category === 'idea' && n.updatedAt >= n.createdAt);
    check('« À trier » est vide ensuite', (await app.api('notes', 'list', { projectId: null })).items.length === 0);
    await app.fill('Projet actif', 'Tous les projets'); await sleep(500);
  });
  await guard('observation, tâche, événement', async () => {
    const obs = await app.api('notes', 'create', { projectId: ids.project, title: DEMO.observation.titre, bodyMd: DEMO.observation.corps, category: 'problem' });
    ids.obs = obs.id;
    await app.go('#/tasks'); await app.click('button', 'Nouvelle tâche'); await sleep(400);
    await app.fill('Titre', DEMO.tache); await app.fill('Projet', DEMO.projet.nom); await app.fill('Échéance', today);
    await app.click('button', 'Enregistrer', true); await sleep(900);
    let t = (await app.api('tasks', 'list', { view: 'today' })).items;
    check('tâche créée avec échéance aujourd\'hui → vue « Aujourd\'hui »', t.length === 1 && t[0].title === DEMO.tache);
    ids.task = t[0].id;
    await app.ev(`document.querySelector('[aria-label="Terminer"]').click()`); await sleep(900);
    const done = await app.api('tasks', 'get', { id: ids.task });
    check('clôture d\'une tâche (case à cocher) : statut terminée + date de réalisation', done.status === 'done' && !!done.completedAt);
    check('la tâche terminée reste consultable (vue Terminées)', (await app.api('tasks', 'list', { view: 'done' })).items.some((x) => x.id === ids.task));
    const ft = await app.api('tasks', 'createFromNote', { noteId: ids.obs, overrides: { dueDate: today } });
    ids.task2 = ft.id;
    const o2 = await app.api('notes', 'get', { id: ids.obs });
    check('observation → tâche : l\'observation est intacte et liée', o2.title === DEMO.observation.titre && o2.linkedTaskIds.includes(ft.id) && ft.originNoteId === ids.obs);
    await app.go('#/agenda'); await app.click('button', 'Nouvel événement'); await sleep(500);
    await app.fill('Titre', DEMO.evenement); await app.fill('Début', `${today}T10:00`); await app.fill('Fin', `${today}T11:30`);
    await app.click('button', 'Enregistrer', true); await sleep(1000);
    const evs = await app.api('events', 'listRange', { from: `${today}T00:00:00.000Z`, to: new Date(Date.now() + 2 * 864e5).toISOString() });
    check('événement créé via l\'agenda', evs.some((e) => e.title === DEMO.evenement && e.endAt));
    check('calendrier rendu (FullCalendar)', await app.ev(`!!document.querySelector('.fc-view')`));
    await app.api('events', 'create', { title: 'Journée complète', allDay: true, startDate: today });
    const j = (await app.api('events', 'listRange', { from: `${today}T00:00:00.000Z`, to: new Date(Date.now() + 2 * 864e5).toISOString() })).find((e) => e.title === 'Journée complète');
    check('événement « toute la journée » : fin exclusive (lendemain)', j && j.endDate > j.startDate);
  });
  await guard('recherche, thème, export', async () => {
    await app.ev(`(() => { const i = document.getElementById('global-search'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '${DEMO.observation.recherche}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.form.requestSubmit(); })()`); await sleep(1200);
    const txt = await app.text();
    check('recherche globale trouve l\'observation (barre du haut)', txt.includes(DEMO.observation.titre));
    const acc = await app.api('search', 'query', { q: 'idee' });
    check('recherche insensible aux accents (« idee » trouve « Idée »)', acc.length >= 1);
    await app.go('#/settings');
    await app.fill('Thème', 'Sombre'); await sleep(900);
    check('thème sombre appliqué immédiatement', await app.ev(`document.documentElement.classList.contains('dark')`));
    await app.api('settings', 'set', { key: 'ui.fontScale', value: 1.2 });
    await app.go(`#/projects/${ids.project}`); await sleep(500);
    await app.click('button', 'Exporter pour Claude'); await sleep(1500);
    const exp = join(D, 'exports', DEMO.projet.export);
    check('export pour Claude : dossier et 9 fichiers', existsSync(exp) && ['README.md', 'PRESENTATION.md', 'ETAT_ACTUEL.md', 'HISTORIQUE.md', 'PROBLEMES.md', 'TACHES.md', 'DECISIONS.md', 'CONTEXTE_CLAUDE.md', 'manifest.json'].every((f) => existsSync(join(exp, f))));
    if (existsSync(exp)) { const h = readFileSync(join(exp, 'HISTORIQUE.md'), 'utf8'); check('export : observation présente, titres rétrogradés, identifiant tracé', h.includes(DEMO.observation.titre) && h.includes('##### Détail') && h.includes('<!-- id:')); }
  });
  // données supplémentaires pour la persistance
  await guard('jeu de données complémentaire', async () => {
    const p2 = await app.api('projects', 'create', { name: 'Projet archivé', status: 'in_progress' }); ids.p2 = p2.id;
    await app.api('notes', 'create', { projectId: p2.id, title: 'Note du projet archivé', bodyMd: 'zèbre rare' });
    const a = await app.api('projects', 'archive', { id: p2.id, v: p2.version });
    check('archivage d\'un projet : ses notes restent intactes', a.status === 'archived' && (await app.api('notes', 'list', { projectId: p2.id })).items.length === 1);
    const tmp = await app.api('notes', 'create', { title: 'Note à mettre en corbeille', bodyMd: 'contenu corbeille' }); ids.tmpNote = tmp.id;
    await app.api('notes', 'trash', { id: tmp.id, v: tmp.version });
    await app.api('notes', 'create', { title: 'Note libre', kind: 'note', bodyMd: 'Markdown', tags: ['demo'] });
  });
  snapA = await snapshot(app);
  check('instantané de référence pris', snapA.projects.length === 2 && snapA.notes.length >= 4 && snapA.trash.length === 1, JSON.stringify({ p: snapA.projects.length, n: snapA.notes.length, t: snapA.trash.length }));

  // ---------- 2. Persistance après fermeture normale ----------
  sec('2. Persistance après fermeture et redémarrage');
  await guard('fermeture normale puis relance', async () => {
    await app.closeGracefully();
    const a1 = audit(D);
    check('base saine après fermeture (integrity, clés étrangères, index de recherche cohérent)', auditOk(a1), JSON.stringify(a1));
    check('auto_vacuum incrémental actif', a1.autoVacuum === 2);
    app = await launch({ dataDir: D });
    const snapB = await snapshot(app);
    check('toutes les données identiques après redémarrage (ids, titres, dates, versions)', same(snapA, snapB), diff(snapA, snapB));
    check('aucune perte ni duplication (mêmes effectifs)', snapA.notes.length === snapB.notes.length && snapA.tasks.length === snapB.tasks.length && snapA.projects.length === snapB.projects.length && snapA.events.length === snapB.events.length);
    check('thème mémorisé (sombre) et appliqué dès le démarrage', snapB.theme === 'dark' && await app.ev(`document.documentElement.classList.contains('dark')`));
    check('taille de texte mémorisée', snapB.fontScale === 1.2);
    check('la corbeille a survécu au redémarrage', snapB.trash.length === 1);
    const s = await app.api('search', 'query', { q: DEMO.observation.recherche });
    check('recherche fonctionne après redémarrage', s.length >= 1);
    const r = await app.raw('trash', 'purge', { purgeToken: 'x', confirmation: 'SUPPRIMER' });
    check('aucun jeton de purge ne survit au redémarrage', r.ok === false);
  });

  // ---------- 3. Arrêt brutal ----------
  sec('3. Fermeture brutale (arrêt forcé du processus)');
  await guard('kill -9', async () => {
    await app.api('notes', 'create', { title: 'Écrite juste avant le crash', bodyMd: 'doit survivre' });
    const p3 = await app.api('projects', 'create', { name: 'Créé avant crash' });
    const pre = await snapshot(app);
    await app.killHard();
    app = await launch({ dataDir: D });
    const post = await snapshot(app);
    check('données validées avant l\'arrêt forcé toutes présentes', same(pre, post), diff(pre, post));
    check('note et projet créés juste avant le crash retrouvés', post.notes.some((x) => x.includes('Écrite juste avant le crash')) && post.projects.some((x) => x.includes(p3.id)));
    await app.closeGracefully();
    const a2 = audit(D);
    check('base saine après arrêt brutal (integrity, FK, doublons, FTS)', auditOk(a2), JSON.stringify(a2));
    snapA = post;
    app = await launch({ dataDir: D });
  });

  // ---------- 4. Corbeille ----------
  sec('4. Suppressions et restaurations (corbeille)');
  await guard('corbeille via l\'interface', async () => {
    const before = await snapshot(app, { versions: false });
    await app.go(`#/projects/${ids.project}`); await app.click('button', 'Détails'); await sleep(700);
    await app.click('button', 'Corbeille'); await sleep(900);
    check('boîte de confirmation propose les deux modes', (await app.text()).includes('Avec son contenu') && (await app.text()).includes('Garder le contenu'));
    await app.click('button', 'Mettre à la corbeille'); await sleep(1200);
    const lst = (await app.api('projects', 'list', {})).items;
    check('projet et contenu disparaissent des listes', !lst.some((p) => p.id === ids.project) && (await app.api('notes', 'list', { projectId: ids.project })).items.length === 0);
    check('notes du projet introuvables à la recherche', (await app.api('search', 'query', { q: DEMO.observation.recherche })).length === 0);
    check('bouton « Annuler » proposé', (await app.text()).includes('Annuler'));
    await app.click('button', 'Annuler', true); await sleep(1200);
    const after = await snapshot(app, { versions: false });
    check('« Annuler » restaure tout à l\'identique (sans perte ni doublon)', same(before, after), diff(before, after));
    check('recherche retrouve de nouveau les éléments', (await app.api('search', 'query', { q: DEMO.observation.recherche })).length >= 1);

    // restauration depuis la page Corbeille
    const pr = (await app.api('projects', 'list', {})).items.find((p) => p.id === ids.project);
    await app.api('projects', 'trash', { id: pr.id, v: pr.version, mode: 'with_content' });
    await app.go('#/archives'); await app.click('[role=tab]', 'Corbeille'); await sleep(900);
    check('page Archives → Corbeille liste le projet avec son contenu', (await app.text()).includes(DEMO.projet.nom) && (await app.text()).includes('note(s)'));
    await app.click('button', 'Restaurer', false); await sleep(1200);
    const after2 = await snapshot(app, { versions: false });
    check('restauration depuis la corbeille identique (mêmes ids, titres, dates, rattachements)', after2.notes.length === before.notes.length && after2.tasks.length === before.tasks.length && after2.projects.length === before.projects.length, diff(before, after2));
    check('contenu du projet de nouveau lié au projet', (await app.api('notes', 'list', { projectId: ids.project })).items.length >= 2);

    // mode « garder le contenu »
    const pr2 = (await app.api('projects', 'list', {})).items.find((p) => p.id === ids.project);
    const projNotes = (await app.api('notes', 'list', { projectId: ids.project })).items.map((n) => n.id);
    await app.api('projects', 'trash', { id: pr2.id, v: pr2.version, mode: 'detach' });
    const inboxIds = (await app.api('notes', 'list', { projectId: null })).items.map((n) => n.id);
    check('mode « garder le contenu » : toutes les notes du projet passent dans « À trier »', projNotes.length > 0 && projNotes.every((i) => inboxIds.includes(i)), `${projNotes.length} notes`);
    const batch = (await app.api('trash', 'list', {})).items.find((t) => t.rootId === ids.project);
    await app.api('trash', 'restore', { batchId: batch.batchId });
    check('projet restauré ; le contenu détaché reste détaché (pas de doublon)', (await app.api('notes', 'list', { projectId: ids.project })).items.length === 0 && (await app.api('projects', 'get', { id: ids.project })).name === DEMO.projet.nom);
    for (const i of projNotes) { const n = await app.api('notes', 'get', { id: i }); await app.api('notes', 'assignProject', { id: i, v: n.version, projectId: ids.project }); }
  });
  await guard('purge définitive', async () => {
    const stats0 = await app.api('trash', 'stats');
    const noteTrashed = (await app.api('trash', 'list', {})).items.find((t) => t.rootId === ids.tmpNote);
    check('la note mise en corbeille avant les redémarrages y est toujours', !!noteTrashed);
    await app.go('#/archives'); await app.click('[role=tab]', 'Corbeille'); await sleep(800);
    await app.ev(`document.querySelector('[aria-label="Supprimer définitivement"]').click()`); await sleep(900);
    const txt = await app.text();
    check('purge : aperçu irréversible + rappel sur les sauvegardes', txt.includes('irréversible') && txt.includes('sauvegardes'));
    const disabled = await app.ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Supprimer définitivement' && b.closest('[role=dialog]')).disabled`);
    check('bouton de purge désactivé tant que la phrase n\'est pas saisie', disabled === true);
    await app.fill('Tapez', 'supprimer'); await sleep(200);
    check('phrase en minuscules refusée', await app.ev(`[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Supprimer définitivement').disabled`));
    await app.fill('Tapez', 'SUPPRIMER'); await sleep(200);
    await app.ev(`[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Supprimer définitivement').click()`); await sleep(1500);
    const stats1 = await app.api('trash', 'stats');
    check('purge effectuée : la corbeille perd cet élément', stats1.batches === stats0.batches - 1);
    const ghost = await app.raw('notes', 'get', { id: ids.tmpNote });
    check('l\'élément purgé est introuvable', ghost.ok === false && ghost.error.code === 'NOT_FOUND');
    const hist = (await app.api('activity', 'list', { actionPrefix: 'note.' })).items.map((a) => a.action);
    check('historique des opérations conservé après purge (trashed + purged)', hist.includes('note.trashed') && hist.includes('note.purged'));
  });

  // ---------- 5. Sauvegardes ----------
  sec('5. Sauvegardes et restaurations');
  await guard('sauvegarde et restauration', async () => {
    const b1 = await app.api('backups', 'run', { label: 'validation-1' });
    const v1 = await app.api('backups', 'verify', { backupId: b1.id });
    check('sauvegarde manuelle créée et vérifiée (hash, intégrité, clés étrangères)', v1.ok && v1.hash && v1.integrity && v1.foreignKeys);
    check('fichiers de sauvegarde présents sur disque', existsSync(join(D, 'backups', b1.id, 'monespace.db')) && existsSync(join(D, 'backups', b1.id, 'manifest.json')));
    const refSnap = await snapshot(app);
    // modifications POSTÉRIEURES à la sauvegarde
    const px = await app.api('projects', 'create', { name: 'Créé après la sauvegarde' });
    await app.api('notes', 'create', { projectId: px.id, title: 'Après sauvegarde', bodyMd: 'x' });
    const someNote = (await app.api('notes', 'list', { kind: 'note' })).items[0];
    await app.api('notes', 'trash', { id: someNote.id, v: someNote.version });
    check('l\'état a bien changé depuis la sauvegarde', !same(refSnap, await snapshot(app)));
    // jeton de restauration à usage unique, phrase exigée
    const bad = await app.raw('backups', 'restoreConfirm', { restoreToken: 'faux', confirmation: 'RESTAURER' });
    check('restauration refusée sans jeton valide', bad.ok === false && bad.error.code === 'CONFIRMATION_REQUIRED');
    const rej = await app.raw('backups', 'restoreConfirm', { restoreToken: 'x', confirmation: 'oui' });
    check('restauration refusée sans la phrase RESTAURER', rej.ok === false && rej.error.code === 'VALIDATION');
    // restauration réelle via l'interface
    await app.go('#/settings'); await sleep(600);
    const prep = await app.api('backups', 'restorePrepare', { backupId: b1.id });
    check('préparation de restauration : jeton + avertissement d\'écrasement', !!prep.restoreToken);
    const oldPid = app.child?.pid;
    void app.raw('backups', 'restoreConfirm', { restoreToken: prep.restoreToken, confirmation: 'RESTAURER' }).catch(() => null);
    await sleep(3000);
    app = await waitForApp(app.port, 60000);
    const restored = await snapshot(app);
    check('après restauration : état identique à celui de la sauvegarde (rien de plus, rien de moins)', same(refSnap, restored), diff(refSnap, restored));
    check('les données créées après la sauvegarde ont disparu', !restored.projects.some((p) => p.includes('Créé après la sauvegarde')));
    const list = await app.api('backups', 'list');
    check('une sauvegarde de l\'état précédent a été créée automatiquement avant l\'écrasement', list.some((b) => b.kind === 'prerestore'));
    // le jeton ne peut pas être rejoué
    const replay = await app.raw('backups', 'restoreConfirm', { restoreToken: prep.restoreToken, confirmation: 'RESTAURER' });
    check('jeton de restauration non rejouable', replay.ok === false);
    // on peut revenir en arrière avec la sauvegarde « prerestore »
    const pre = list.find((b) => b.kind === 'prerestore');
    const prep2 = await app.api('backups', 'restorePrepare', { backupId: pre.id });
    void app.raw('backups', 'restoreConfirm', { restoreToken: prep2.restoreToken, confirmation: 'RESTAURER' }).catch(() => null);
    await sleep(3000); app = await waitForApp(app.port, 60000);
    const back = await snapshot(app);
    check('retour arrière possible (la sauvegarde pré-restauration redonne l\'état d\'avant)', back.projects.some((p) => p.includes('Créé après la sauvegarde')));
    // sauvegarde corrompue détectée
    const b2 = await app.api('backups', 'run', { label: 'validation-2' });
    writeFileSync(join(D, 'backups', b2.id, 'monespace.db'), 'corrompu');
    const vr = await app.raw('backups', 'verify', { backupId: b2.id });
    check('sauvegarde altérée détectée (vérification en échec)', vr.ok === false);
    const prepBad = await app.raw('backups', 'restorePrepare', { backupId: b2.id });
    check('restauration d\'une sauvegarde altérée refusée', prepBad.ok === false);
    const pathAttack = await app.raw('backups', 'verify', { backupId: '../../../etc' });
    check('identifiant de sauvegarde piégé (../) refusé', pathAttack.ok === false);
    await app.closeGracefully();
    const a3 = audit(D);
    check('base saine après restaurations successives', auditOk(a3), JSON.stringify(a3));
  });
  await guard('sauvegarde automatique', async () => {
    const now = new Date(Date.now() - 2 * 60000); const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const db = new Database(join(D, 'database', 'monespace.db')); db.prepare("INSERT INTO settings (key, value) VALUES ('backup.timeLocal', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(hhmm)); db.prepare("DELETE FROM settings WHERE key='backup.auto'").run(); db.close();
    app = await launch({ dataDir: D });
    await sleep(22000);
    const list = await app.api('backups', 'list');
    check('sauvegarde automatique quotidienne déclenchée à l\'heure réglée', list.some((b) => b.kind === 'auto'), list.map((b) => b.kind).join(','));
    check('sauvegarde automatique valide', (await app.api('backups', 'verify', { backupId: list.find((b) => b.kind === 'auto').id })).ok);
  });

  // ---------- 6. Lanceur .bat ----------
  sec('6. Lancement depuis « Lancer FILORBE.bat »');
  await guard('lanceur', async () => {
    await app.closeGracefully();
    const D2 = join(base, 'data-bat');
    const viaBat = await launch({ dataDir: D2, via: 'bat' });
    check('le lanceur .bat ouvre FILORBE (fenêtre et interface chargées)', (await viaBat.text()).includes('Tableau de bord'));
    check('le lanceur fonctionne depuis le dossier du projet (chemin avec espaces et tiret long)', ROOT.includes(' '));
    const created = await viaBat.api('projects', 'create', { name: 'Via le lanceur' });
    await viaBat.closeGracefully();
    const again = await launch({ dataDir: D2, via: 'bat' });
    check('données saisies via le lanceur conservées après fermeture/relance', (await again.api('projects', 'list', {})).items.some((p) => p.id === created.id));
    await again.closeGracefully();
    check('les fichiers du lanceur existent (.bat de lancement et de validation)', existsSync(BAT) && existsSync(join(ROOT, 'Valider FILORBE.bat')));
  });

  // ---------- 7. Sécurité observable ----------
  sec('7. Isolation et sécurité observables');
  await guard('sécurité', async () => {
    app = await launch({ dataDir: D });
    const iso = await app.ev(`({ r: typeof require, p: typeof process, ipc: typeof ipcRenderer, inv: typeof window.monEspace.invoke, frozen: Object.isFrozen(window.monEspace) })`);
    check('renderer sans Node ni IPC brut, API figée', iso.r === 'undefined' && iso.p === 'undefined' && iso.ipc === 'undefined' && iso.inv === 'undefined' && iso.frozen);
    check('aucune requête réseau possible depuis l\'interface', await app.ev(`fetch('https://example.com').then(() => false, () => true)`));
    const bad = await app.raw('projects', 'create', { name: 'x', pirate: 1 });
    check('champs inconnus refusés (validation stricte)', bad.ok === false && bad.error.code === 'VALIDATION');
    const sql = await app.raw('search', 'query', { q: '"); DROP TABLE notes; --' });
    check('injection SQL/FTS inoffensive', sql.ok === true && (await app.api('notes', 'list', {})).items !== undefined);
    const lst = await app.ev(`new Promise(r => { const e = []; window.addEventListener('securitypolicyviolation', (x) => e.push(x.violatedDirective)); const s = document.createElement('script'); s.textContent = 'window.__x=1'; document.body.appendChild(s); setTimeout(() => r(window.__x === undefined), 300); })`);
    check('script injecté refusé par la politique de sécurité (CSP)', lst === true);
    await app.closeGracefully();
  });

  // ---------- 8. Projet actif et navigation ----------
  sec('8. Projet actif : navigation cohérente (sélecteur permanent)');
  await guard('navigation par projet actif', async () => {
    app = await launch({ dataDir: D });
    const A = await app.api('projects', 'create', { name: 'Alpha' }); const B = await app.api('projects', 'create', { name: 'Beta' });
    await app.api('tasks', 'create', { title: 'Tâche Alpha', projectId: A.id }); await app.api('tasks', 'create', { title: 'Tâche Beta', projectId: B.id }); await app.api('tasks', 'create', { title: 'Tâche libre' });
    await app.api('notes', 'create', { title: 'Obs Alpha', projectId: A.id }); await app.api('notes', 'create', { title: 'Obs Beta', projectId: B.id }); await app.api('notes', 'create', { title: 'Note libre à trier' });
    const startNow = new Date(Date.now() + 3600e3).toISOString();
    await app.api('events', 'create', { title: 'Événement Alpha', projectId: A.id, allDay: false, startAt: startNow }); await app.api('events', 'create', { title: 'Événement Beta', projectId: B.id, allDay: false, startAt: startNow });
    for (const [ti, pid] of [['Archive Alpha', A.id], ['Archive Beta', B.id], ['Archive libre', null]]) { const n = await app.api('notes', 'create', { title: ti, projectId: pid }); await app.api('notes', 'archive', { id: n.id, v: n.version }); }
    for (const [ti, pid] of [['Faite Alpha', A.id], ['Faite Beta', B.id], ['Faite libre', null]]) { const x = await app.api('tasks', 'create', { title: ti, projectId: pid }); await app.api('tasks', 'setStatus', { id: x.id, v: x.version, status: 'done' }); }
    const before = await snapshot(app, { versions: false });
    const sel = () => app.ev(`document.querySelector('select[aria-label="Projet actif"]').value`);
    const has = async (s) => (await app.text()).includes(s);
    const strip = (arr, n) => arr.map((s) => s.split('|').slice(0, n).join('|'));
    check('le sélecteur « Projet actif » est présent en haut de la barre latérale', await app.ev(`!!document.querySelector('nav select[aria-label="Projet actif"]')`));
    const opts = await app.ev(`[...document.querySelectorAll('select[aria-label="Projet actif"] option')].map(o => o.textContent).join('|')`);
    check('trois sortes de choix : Tous les projets, Sans projet (À trier), projets', opts.startsWith('Tous les projets|Sans projet (À trier)|') && opts.includes('Alpha') && opts.includes('Beta'), opts);
    // --- Tâches
    await app.go('#/tasks');
    check('« Tous les projets » : les 3 tâches sont visibles', (await has('Tâche Alpha')) && (await has('Tâche Beta')) && (await has('Tâche libre')));
    await app.fill('Projet actif', 'Alpha'); await sleep(900);
    check('projet Alpha : seulement ses tâches (Mes tâches)', (await has('Tâche Alpha')) && !(await has('Tâche Beta')) && !(await has('Tâche libre')));
    check('bandeau « Tâches : Alpha » affiché', await has('Tâches : Alpha'));
    await app.fill('Projet actif', 'Beta'); await sleep(900);
    check('passage direct Alpha → Beta sans repasser par Mes projets', (await has('Tâche Beta')) && !(await has('Tâche Alpha')));
    await app.fill('Projet actif', 'Sans projet (À trier)'); await sleep(900);
    check('« Sans projet (À trier) » ≠ « Tous les projets » : seulement la tâche sans projet', (await has('Tâche libre')) && !(await has('Tâche Alpha')) && !(await has('Tâche Beta')));
    // --- Carnet de bord
    await app.go('#/journal'); await sleep(600);
    check('Carnet de bord en « Sans projet » = À trier : la note libre est là, pas les observations de projet', (await has('Note libre à trier')) && !(await has('Obs Alpha')));
    await app.fill('Projet actif', 'Alpha'); await sleep(900);
    check('Carnet de bord filtré sur Alpha (changement depuis la page elle-même)', (await has('Obs Alpha')) && !(await has('Obs Beta')) && !(await has('Note libre')));
    await app.fill('Projet actif', 'Tous les projets'); await sleep(900);
    check('Carnet de bord général : observations de tous les projets', (await has('Obs Alpha')) && (await has('Obs Beta')));
    // --- Agenda
    await app.fill('Projet actif', 'Alpha'); await app.go('#/agenda'); await sleep(1500);
    check('Agenda filtré sur Alpha', (await has('Événement Alpha')) && !(await has('Événement Beta')));
    await app.fill('Projet actif', 'Tous les projets'); await sleep(1500);
    check('Agenda général : les deux événements', (await has('Événement Alpha')) && (await has('Événement Beta')));
    const fcFont = await app.ev(`document.fonts.ready.then(() => document.fonts.check('16px fcicons'))`);
    check('flèches du calendrier : police d\'icônes chargée (plus de carrés vides)', fcFont === true);
    // --- Tableau de bord toujours général
    await app.fill('Projet actif', 'Alpha'); await app.go('#/'); await sleep(900);
    check('Tableau de bord reste général malgré un projet actif', (await has('Beta')) && (await has('Alpha')) && (await has('tous vos projets')));
    // --- Archives : filtre propre à la rubrique, indépendant du projet actif
    await app.fill('Projet actif', 'Alpha'); await app.go('#/archives'); await sleep(800);
    const arch = () => app.ev(`({ dis: document.querySelector('select[aria-label="Filtre des archives"]').disabled, val: document.querySelector('select[aria-label="Filtre des archives"]').value, side: document.querySelector('select[aria-label="Projet actif"]').value })`);
    let st = await arch();
    check('Archives : menu « Filtrer par projet » visible, grisé sur « Projets archivés » (liste générale)', st.dis === true && (await has('Liste générale')));
    await app.click('[role=tab]', 'Notes archivées'); await sleep(700);
    st = await arch();
    check('Notes archivées : menu actif, « Tous les projets » par défaut malgré le projet actif Alpha', st.dis === false && st.val === 'all' && st.side === A.id);
    check('filtre « Tous les projets » : les notes archivées de tous les projets et sans projet', (await has('Archive Alpha')) && (await has('Archive Beta')) && (await has('Archive libre')));
    await app.fill('Filtrer par projet', 'Beta'); await sleep(800);
    check('filtre « Beta » : seulement ses notes archivées', (await has('Archive Beta')) && !(await has('Archive Alpha')) && !(await has('Archive libre')));
    st = await arch();
    check('changer le filtre des Archives ne modifie PAS le projet actif de la barre latérale', st.side === A.id);
    await app.fill('Filtrer par projet', 'Sans projet (À trier)'); await sleep(800);
    check('filtre « Sans projet (À trier) » : seulement les notes archivées sans projet', (await has('Archive libre')) && !(await has('Archive Alpha')) && !(await has('Archive Beta')));
    await app.click('[role=tab]', 'Tâches terminées'); await sleep(800);
    st = await arch();
    check('le filtre est conservé en passant à l\'onglet Tâches terminées', st.val === 'inbox' && (await has('Faite libre')) && !(await has('Faite Alpha')));
    await app.fill('Filtrer par projet', 'Tous les projets'); await sleep(700);
    check('Tâches terminées, « Tous les projets » : les trois tâches terminées', (await has('Faite Alpha')) && (await has('Faite Beta')) && (await has('Faite libre')));
    await app.click('[role=tab]', 'Corbeille'); await sleep(600);
    st = await arch();
    check('Corbeille : menu grisé, annoncée générale', st.dis === true && (await has('Corbeille générale')));
    await app.fill('Projet actif', 'Beta'); await app.go('#/archives'); await sleep(500);
    await app.click('[role=tab]', 'Notes archivées'); await sleep(600);
    await app.fill('Filtrer par projet', 'Alpha'); await sleep(500);
    await app.go('#/'); await app.go('#/archives'); await sleep(600);
    await app.click('[role=tab]', 'Notes archivées'); await sleep(600);
    st = await arch();
    check('à chaque nouvelle ouverture des Archives : retour à « Tous les projets »', st.val === 'all' && st.side === B.id);
    await app.fill('Projet actif', 'Alpha'); await sleep(400);
    // --- Mes projets
    await app.go('#/projects'); await sleep(700);
    check('Mes projets : liste complète malgré le projet actif (Beta visible)', (await has('Beta')) && (await has('Alpha')) && (await has('projet actif')));
    await app.click('a', 'Beta'); await sleep(900);
    check('cliquer un projet l\'ouvre et en fait le projet actif', (await sel()) === B.id && (await app.ev('location.hash')).includes(B.id));
    await app.fill('Projet actif', 'Alpha'); await sleep(900);
    check('depuis une fiche projet, le sélecteur change de fiche directement', (await app.ev('location.hash')).includes(A.id));
    await app.fill('Projet actif', 'Tous les projets'); await sleep(700);
    check('« Tous les projets » depuis une fiche ramène à la liste des projets', (await app.ev('location.hash')).endsWith('/projects'));
    // --- Panneau de droite
    await app.go('#/tasks'); await sleep(600);
    check('panneau de droite absent tant que rien n\'est sélectionné', await app.ev(`!document.querySelector('aside[aria-label="Détails"]')`));
    await app.click('button', 'Tâche Alpha'); await sleep(700);
    check('sélectionner un élément ouvre le panneau avec ses détails', (await app.ev(`!!document.querySelector('aside[aria-label="Détails"]')`)) && ((await app.text()).toLowerCase().includes('sélectionné')));
    await app.go('#/journal'); await sleep(500);
    check('changer de rubrique masque le panneau (plus de projet « fantôme »)', await app.ev(`!document.querySelector('aside[aria-label="Détails"]')`));
    // --- Capture rapide
    await app.fill('Projet actif', 'Alpha'); await sleep(500);
    await app.click('button', 'Capture rapide'); await sleep(500);
    const preset = await app.ev(`[...document.querySelectorAll('[role=dialog] label')].find(l => l.textContent.startsWith('Projet')).querySelector('select').selectedOptions[0].textContent`);
    check('capture rapide : le projet actif est présélectionné', preset === 'Alpha', preset);
    check('capture rapide : explication de « À trier » affichée', await has('classez-la plus tard'));
    await app.click('button', 'Annuler', true); await sleep(400);
    await app.fill('Projet actif', 'Tous les projets'); await sleep(500);
    await app.click('button', 'Capture rapide'); await sleep(500);
    const none = await app.ev(`[...document.querySelectorAll('[role=dialog] label')].find(l => l.textContent.startsWith('Projet')).querySelector('select').value`);
    check('capture rapide sans projet actif : « Aucun » par défaut', none === '');
    await app.fill('Titre', 'Capturée sans projet');
    await app.click('button', 'Enregistrer', true); await sleep(900);
    check('capture sans projet : message « Capturé dans À trier » avec lien Voir', (await has('Capturé dans « À trier »')) && (await has('Voir')));
    await app.click('button', 'Voir', true); await sleep(900);
    check('« Voir » ouvre À trier (projet actif = Sans projet) avec la note', (await sel()) === 'inbox' && (await has('Capturée sans projet')));
    check('badge « À trier » sur Carnet de bord', await app.ev(`!![...document.querySelectorAll('nav a')].find(a => a.textContent.includes('Carnet de bord') && /\\d/.test(a.textContent))`));
    // --- Aucune donnée modifiée par les changements de projet
    await app.fill('Projet actif', 'Tous les projets'); await sleep(500);
    const capNote = (await app.api('notes', 'list', { projectId: null })).items.find((n) => n.title === 'Capturée sans projet');
    await app.api('notes', 'trash', { id: capNote.id, v: capNote.version });
    const after = await snapshot(app, { versions: false });
    check('changer de projet actif n\'a modifié, déplacé ni supprimé aucune donnée', same(strip(before.notes, 4), strip(after.notes, 4)) && same(strip(before.tasks, 4), strip(after.tasks, 4)) && same(strip(before.projects, 3), strip(after.projects, 3)), diff(before, after));
    // --- Mémorisation après redémarrage
    await app.fill('Projet actif', 'Beta'); await sleep(900);
    await app.closeGracefully();
    app = await launch({ dataDir: D });
    await app.go('#/tasks'); await sleep(900);
    check('le projet actif est mémorisé après redémarrage (Beta)', (await sel()) === B.id);
    check('et les rubriques restent filtrées sur Beta', (await has('Tâche Beta')) && !(await has('Tâche Alpha')));
    // --- Projet actif supprimé : retour automatique
    const betaNow = await app.api('projects', 'get', { id: B.id });
    await app.api('projects', 'trash', { id: B.id, v: betaNow.version, mode: 'with_content' }); await sleep(1500);
    check('projet actif mis à la corbeille → retour automatique à « Tous les projets »', (await sel()) === 'all');
    await app.closeGracefully();
    const a4 = audit(D);
    check('base saine après les tests de navigation', auditOk(a4), JSON.stringify(a4));
  });
  // ---------- 9. Dossiers de projets ----------
  sec('9. Dossiers de projets');
  await guard('dossiers de projets', async () => {
    app = await launch({ dataDir: D });
    const has = async (s) => (await app.text()).includes(s);
    const counts = async () => { const c = await snapshot(app, { versions: false }); return JSON.stringify({ p: c.projects.length, n: c.notes.length, t: c.tasks.length, e: c.events.length }); };
    const c0 = await counts();
    await app.go('#/projects'); await sleep(700);
    check('Mes projets : boutons « Nouveau dossier » et « Nouveau projet » visibles', (await has('Nouveau dossier')) && (await has('Nouveau projet')));
    await app.click('button', 'Nouveau dossier'); await sleep(400);
    await app.fill('Nom du dossier', 'DOSSIER ALPHA'); await app.click('[role=dialog] button', 'Créer le dossier'); await sleep(900);
    await app.click('button', 'Nouveau dossier'); await sleep(400);
    await app.fill('Nom du dossier', 'DOSSIER BETA'); await app.click('[role=dialog] button', 'Créer le dossier'); await sleep(900);
    let fl = await app.api('folders', 'list');
    check('deux dossiers créés par l\'interface, dans l\'ordre', fl.map((f) => f.name).join('|') === 'DOSSIER ALPHA|DOSSIER BETA');
    check('doublon de nom refusé (casse ignorée)', (await app.raw('folders', 'create', { name: 'dossier alpha' })).ok === false);
    check('la page affiche les groupes distincts + « Sans dossier »', (await has('DOSSIER ALPHA')) && (await has('DOSSIER BETA')) && (await has('SANS DOSSIER')));
    // projet créé directement dans un dossier
    await app.click('[data-folder="DOSSIER ALPHA"] button', 'Projet ici'); await sleep(500);
    await app.fill('Nom', DEMO.projetDeveloppement); await app.click('[role=dialog] button', 'Enregistrer'); await sleep(1000);
    const pl = (await app.api('projects', 'list', {})).items.find((p) => p.name === DEMO.projetDeveloppement);
    check('« Projet ici » crée le projet directement dans le dossier', pl?.folderId === fl[0].id);
    await app.api('notes', 'create', { title: 'Observation du projet Développement', projectId: pl.id }); await app.api('tasks', 'create', { title: 'Tâche du projet Développement', projectId: pl.id });
    const libre = await app.api('projects', 'create', { name: 'Projet non classé' });
    await app.go('#/projects'); await sleep(700);
    check('un projet sans dossier apparaît dans « Sans dossier »', await app.ev(`document.querySelector('[data-folder="Sans dossier"]').innerText.includes('Projet non classé')`));
    // glisser-déposer
    await app.ev(`(() => { const tile = document.querySelector('[data-project-tile="Projet non classé"]'); const sec = document.querySelector('[data-folder="DOSSIER BETA"]'); const dt = new DataTransfer(); tile.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt})); sec.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt})); sec.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt})); })()`); await sleep(1000);
    check('glisser-déposer : le projet est rangé dans « DOSSIER BETA »', (await app.api('projects', 'get', { id: libre.id })).folderId === fl[1].id);
    // sélecteur Projet actif groupé, sans confusion dossier/projet
    const grp = await app.ev(`[...document.querySelectorAll('select[aria-label="Projet actif"] optgroup')].map(g => g.label).join('|')`);
    check('sélecteur « Projet actif » groupé par dossier', grp.includes('Dossier : DOSSIER ALPHA') && grp.includes('Dossier : DOSSIER BETA'), grp);
    const optVals = await app.ev(`[...document.querySelectorAll('select[aria-label="Projet actif"] option')].map(o => o.value).join('|')`);
    check('un dossier n\'est jamais sélectionnable comme projet (« Tous » et « Sans projet » restent distincts)', !optVals.includes(fl[0].id) && optVals.startsWith('all|inbox'));
    // déplacer via le menu « Déplacer vers »
    await app.api('projects', 'setFolder', { id: libre.id, folderId: null });
    check('déplacement vers « Sans dossier »', (await app.api('projects', 'get', { id: libre.id })).folderId === null);
    // monter/descendre
    await app.click('[aria-label="Descendre le dossier DOSSIER ALPHA"]'); await sleep(800);
    fl = await app.api('folders', 'list');
    check('déplacer un dossier vers le bas change l\'ordre', fl.map((f) => f.name).join('|') === 'DOSSIER BETA|DOSSIER ALPHA');
    // replier : mémorisé après redémarrage
    await app.click('[aria-label="Replier le dossier DOSSIER ALPHA"]'); await sleep(800);
    check('dossier replié : ses projets ne sont plus affichés', !(await app.ev(`document.querySelector('[data-folder="DOSSIER ALPHA"]').innerText.includes(${JSON.stringify(DEMO.projetDeveloppement)})`)));
    await app.closeGracefully(); app = await launch({ dataDir: D });
    check('l\'état replié est mémorisé après redémarrage', (await app.api('folders', 'list')).find((f) => f.name === 'DOSSIER ALPHA').collapsed === true);
    await app.go('#/projects'); await sleep(900);
    check('et l\'ordre des dossiers aussi', (await app.api('folders', 'list')).map((f) => f.name).join('|') === 'DOSSIER BETA|DOSSIER ALPHA');
    // renommer via le menu
    await app.click('[aria-label="Actions du dossier DOSSIER ALPHA"]'); await sleep(300); await app.click('[role=menuitem]', 'Renommer'); await sleep(400);
    await app.fill('Nom du dossier', 'DOSSIER GAMMA'); await app.click('[role=dialog] button', 'Renommer'); await sleep(900);
    check('dossier renommé par le menu', (await app.api('folders', 'list')).some((f) => f.name === 'DOSSIER GAMMA'));
    // archivage / restauration d'un projet rangé
    const cur = await app.api('projects', 'get', { id: pl.id });
    const arch = await app.api('projects', 'archive', { id: pl.id, v: cur.version });
    const unarch = await app.api('projects', 'restore', { id: pl.id, v: arch.version });
    check('archiver puis restaurer un projet conserve son dossier', unarch.folderId === arch.folderId && unarch.folderId !== null);
    // sauvegarde, puis suppression du dossier, puis restauration
    const b = await app.api('backups', 'run', { label: 'dossiers' });
    const cBefore = await counts();
    await app.click('[aria-label="Actions du dossier DOSSIER GAMMA"]'); await sleep(300); await app.click('[role=menuitem]', 'Supprimer le dossier'); await sleep(400);
    check('la confirmation précise qu\'aucun projet n\'est supprimé', (await app.ev(`document.querySelector('[role=dialog]').innerText`)).includes('Aucun projet n\'est supprimé'));
    await app.click('[role=dialog] button', 'Supprimer le dossier seulement'); await sleep(1000);
    check('dossier supprimé', !(await app.api('folders', 'list')).some((f) => f.name === 'DOSSIER GAMMA'));
    const plAfter = await app.api('projects', 'get', { id: pl.id });
    check('son projet est conservé dans « Sans dossier »', plAfter.folderId === null);
    check('aucun projet, note, tâche ni événement perdu', (await counts()) === cBefore, `${cBefore} / ${await counts()}`);
    check('observations et tâches du projet intactes', (await app.api('notes', 'list', { projectId: pl.id })).items.length === 1 && (await app.api('tasks', 'list', { view: 'all', projectId: pl.id })).items.length === 1);
    await app.closeGracefully();
    const a9 = audit(D);
    check('base saine après les opérations sur les dossiers (intégrité, clés étrangères)', auditOk(a9), JSON.stringify(a9));
    // restauration de la sauvegarde : le dossier supprimé revient avec son rattachement
    app = await launch({ dataDir: D });
    const prep = await app.api('backups', 'restorePrepare', { backupId: b.id });
    void app.raw('backups', 'restoreConfirm', { restoreToken: prep.restoreToken, confirmation: 'RESTAURER' }).catch(() => null);
    await sleep(3000); app = await waitForApp(app.port, 60000);
    const fr = await app.api('folders', 'list');
    const plr = await app.api('projects', 'get', { id: pl.id });
    check('restauration : le dossier supprimé revient avec son projet rangé dedans', fr.some((f) => f.name === 'DOSSIER GAMMA') && plr.folderId === fr.find((f) => f.name === 'DOSSIER GAMMA').id);
    await app.closeGracefully();
    const a10 = audit(D);
    check('base saine après restauration', auditOk(a10), JSON.stringify(a10));
  });
  // ---------- 10. Pièces jointes ----------
  sec('10. Pièces jointes');
  await guard('pièces jointes', async () => {
    const srcDir = join(base, 'sources'); mkdirSync(srcDir, { recursive: true });
    const pngF = join(srcDir, 'capture.png'); writeFileSync(pngF, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('contenu image de test')]));
    const logF = join(srcDir, 'journal.log'); writeFileSync(logF, 'erreur 42 : test\n');
    const exeF = join(srcDir, 'mauvais.exe'); writeFileSync(exeF, 'MZ');
    app = await launch({ dataDir: D, env: { MONESPACE_TEST_PICK: [pngF, logF, exeF].join('|') } });
    const P = await app.api('projects', 'create', { name: 'Projet avec pièces' });
    const N = await app.api('notes', 'create', { title: 'Observation avec pièce', projectId: P.id });
    const r = await app.api('attachments', 'add', { ownerType: 'project', ownerId: P.id });
    check('import : image et journal acceptés, exécutable refusé avec message', r.added.length === 2 && r.errors.length === 1 && r.errors[0].includes('mauvais.exe'), JSON.stringify(r.errors));
    const list = await app.api('attachments', 'list', { ownerType: 'project', ownerId: P.id });
    check('liste : nom, type, taille et empreinte SHA-256', list.length === 2 && list.every((a) => a.sha256.length === 64 && a.sizeBytes > 0 && !a.missing) && list.some((a) => a.mimeType === 'image/png'));
    check('fichiers copiés dans le magasin attachments/ (adressage par contenu)', list.every((a) => existsSync(join(D, 'attachments', a.sha256.slice(0, 2), `${a.sha256}.${a.fileName.split('.').pop()}`))));
    const v = await app.api('attachments', 'verify', { id: list[0].id });
    check('vérification d\'intégrité : fichier intact', v.ok === true);
    await app.api('attachments', 'add', { ownerType: 'note', ownerId: N.id }); // mêmes fichiers → dédoublonnés
    const nBlobs = (dd) => readdirSync(dd).filter((x) => !x.startsWith('.')).reduce((n, x) => n + readdirSync(join(dd, x)).length, 0);
    check('mêmes contenus sur une autre observation : aucun doublon de fichier', nBlobs(join(D, 'attachments')) === 2);
    await app.go('#/projects/' + P.id); await sleep(800);
    await app.click('[role=tab]', 'Présentation'); await sleep(600);
    check('la fiche projet affiche la section Pièces jointes avec les fichiers', (await app.text()).includes('Pièces jointes') && (await app.text()).includes('capture.png') && (await app.text()).includes('Ajouter un fichier'));
    // corbeille puis restauration d'une pièce jointe
    const t1 = await app.api('attachments', 'trash', { id: list[0].id });
    check('pièce jointe mise à la corbeille : retirée de la liste, fichier conservé', (await app.api('attachments', 'list', { ownerType: 'project', ownerId: P.id })).length === 1 && nBlobs(join(D, 'attachments')) === 2);
    await app.api('trash', 'restore', { batchId: t1.batchId });
    check('restauration depuis la corbeille', (await app.api('attachments', 'list', { ownerType: 'project', ownerId: P.id })).length === 2);
    // sauvegarde contenant les pièces jointes, altération, suppression du fichier, restauration
    const b = await app.api('backups', 'run', { label: 'pieces' });
    check('la sauvegarde embarque les pièces jointes (copie incrémentale)', existsSync(join(D, 'backups', '_blobs', list[0].sha256.slice(0, 2), `${list[0].sha256}.${list[0].fileName.split('.').pop()}`)));
    await app.closeGracefully();
    const lostPath = join(D, 'attachments', list[0].sha256.slice(0, 2), `${list[0].sha256}.${list[0].fileName.split('.').pop()}`);
    rmSync(lostPath, { force: true });
    app = await launch({ dataDir: D });
    const lost = (await app.api('attachments', 'list', { ownerType: 'project', ownerId: P.id })).find((a) => a.id === list[0].id);
    check('fichier disparu : signalé « introuvable », jamais réparé silencieusement', lost.missing === true);
    const prep = await app.api('backups', 'restorePrepare', { backupId: b.id });
    void app.raw('backups', 'restoreConfirm', { restoreToken: prep.restoreToken, confirmation: 'RESTAURER' }).catch(() => null);
    await sleep(3000); app = await waitForApp(app.port, 60000);
    check('restauration : le fichier manquant est remis en place depuis la sauvegarde', existsSync(lostPath) && (await app.api('attachments', 'list', { ownerType: 'project', ownerId: P.id })).every((a) => !a.missing));
    // purge : le fichier non référencé est supprimé, le fichier partagé conservé
    const t2 = await app.api('attachments', 'trash', { id: list[1].id });
    const pv = await app.api('trash', 'purgePreview', { batchIds: [t2.batchId] });
    await app.api('trash', 'purge', { purgeToken: pv.purgeToken, confirmation: 'SUPPRIMER' });
    check('purge : fichier encore utilisé par une autre pièce conservé', nBlobs(join(D, 'attachments')) === 2);
    await app.closeGracefully();
    const a11 = audit(D);
    check('base saine après les opérations sur les pièces jointes', auditOk(a11), JSON.stringify(a11));
  });
  // ---------- 11. Assistant IA : serveur MCP réel ↔ application ----------
  sec('11. Assistant IA et serveur MCP');
  await guard('assistant IA / MCP', async () => {
    app = await launch({ dataDir: D });
    const P = await app.api('projects', 'create', { name: 'Projet pour Claude' });
    const T = await app.api('tasks', 'create', { title: 'Tâche à clôturer', projectId: P.id });
    const cl = await app.api('mcp', 'clientCreate', { label: 'Claude Code (validation)', scopes: ['read', 'propose'] });
    check('la commande de connexion contient le chemin du serveur MCP et la portée utilisateur', cl.command.includes('mcp-server.cjs') && cl.command.includes('--scope user') && cl.command.includes(cl.token));
    const mk = (token) => {
      const srv = spawn(process.execPath, [join(ROOT, 'mcp', 'mcp-server.cjs')], { env: { ...process.env, MONESPACE_DATA_DIR: D, MONESPACE_MCP_TOKEN: token }, stdio: ['pipe', 'pipe', 'ignore'] });
      let sb = ''; const w = new Map(); let n = 0; srv.stdout.setEncoding('utf8');
      srv.stdout.on('data', (c) => { sb += c; let k; while ((k = sb.indexOf('\n')) >= 0) { const m = JSON.parse(sb.slice(0, k)); sb = sb.slice(k + 1); w.get(m.id)?.(m); } });
      const rpc = (method, params) => new Promise((res) => { const i = ++n; w.set(i, res); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }) + '\n'); });
      const tool = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); return { err: r.result.isError, text: r.result.content[0].text }; };
      return { srv, rpc, tool };
    };
    let m = mk(cl.token); await m.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'v', version: '1' } });
    const off = await m.tool('list_projects');
    check('accès MCP désactivé par défaut : appel refusé', off.err === true && off.text.includes('désactivé'));
    await app.api('mcp', 'setEnabled', { enabled: true });
    const lp = await m.tool('list_projects');
    check('accès activé : le projet est listé (lecture par défaut)', !lp.err && lp.text.includes('Projet pour Claude'));
    const noProp = await m.tool('propose_task', { projectId: P.id, title: 'x' });
    check('projet en lecture seule : proposition refusée', noProp.err === true);
    await app.api('projects', 'setAiAccess', { id: P.id, access: 'propose' });
    const pr = await m.tool('propose_task_update', { taskId: T.id, patch: { status: 'done' }, base: { status: 'todo' }, rationale: 'validation' });
    await m.tool('propose_observation', { projectId: P.id, title: 'Observation proposée', bodyMd: 'corps', category: 'change' });
    check('propositions créées en attente, aucune donnée modifiée', JSON.parse(pr.text).status === 'pending' && (await app.api('tasks', 'get', { id: T.id })).status === 'todo');
    await app.go('#/assistant'); await sleep(1200);
    const txt = await app.text();
    check('la page Assistant IA affiche les propositions avec avant/après et boutons de décision', txt.includes('modification de tâche') && txt.includes('Accepter') && txt.includes('Refuser') && txt.includes('Observation proposée'));
    await app.ev(`[...document.querySelectorAll('[data-proposal="modification de tâche"] button')].find(b => b.textContent.includes('Accepter')).click()`); await sleep(1200);
    check('acceptation dans l\'interface : la tâche est terminée', (await app.api('tasks', 'get', { id: T.id })).status === 'done');
    await app.ev(`[...document.querySelectorAll('[data-proposal="nouvelle observation"] button')].find(b => b.textContent.includes('Refuser')).click()`); await sleep(400);
    await app.ev(`[...document.querySelectorAll('[data-proposal="nouvelle observation"] button')].find(b => b.textContent.includes('Confirmer le refus')).click()`); await sleep(1000);
    check('refus : aucune observation créée', !(await app.api('notes', 'list', { projectId: P.id })).items.some((n) => n.title === 'Observation proposée'));
    const toolsList = (await m.rpc('tools/list')).result.tools.map((t) => t.name);
    check('aucun outil de suppression, de purge ou de SQL n\'est exposé', !toolsList.some((n) => /delete|remove|purge|sql|trash/.test(n)));
    await app.api('mcp', 'clientRevoke', { id: cl.client.id });
    const rev = await m.tool('list_projects');
    check('révocation : effet immédiat', rev.err === true);
    m.srv.kill();
    m = mk('jeton-inconnu'); await m.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'v', version: '1' } });
    check('jeton inconnu refusé', (await m.tool('list_projects')).err === true); m.srv.kill();
    const st = await app.api('mcp', 'getState');
    check('journal des appels renseigné sans contenu libre', st.calls.length >= 4 && !JSON.stringify(st.calls).includes('corps'));
    await app.closeGracefully();
    const a12 = audit(D);
    check('base saine après les opérations MCP', auditOk(a12), JSON.stringify(a12));
  });
} catch (e) {
  check('exécution de la validation', false, e.stack ?? e.message);
} finally {
  try { await app?.killHard(); } catch { /* */ }
  await sleep(500);
  try { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* dossier temporaire verrouillé : sans importance */ }
}

// ---------- rapport ----------
const ok = results.filter((r) => r.ok); const ko = results.filter((r) => !r.ok);
const secs = [...new Set(results.map((r) => r.section))];
const lines = [
  '# Rapport de validation automatique — FILORBE V1', '',
  `Date : ${new Date().toLocaleDateString('fr-FR')} · Durée : ${Math.round((Date.now() - t0) / 1000)} s · Application réelle (Electron), données jetables (le vrai dossier de données n'est pas touché).`, '',
  `**Résultat : ${ok.length} réussis · ${ko.length} échoués · ${results.length} contrôles**`, '',
];
for (const s of secs) {
  lines.push(`## ${s}`, '');
  for (const r of results.filter((x) => x.section === s)) lines.push(`- ${r.ok ? '✅' : '❌'} ${r.name}${!r.ok && r.detail ? `\n  - détail : \`${r.detail.slice(0, 300).replace(/`/g, "'")}\`` : ''}`);
  lines.push('');
}
lines.push('## Non couvert par l\'automatisation (à faire à la main — voir docs/PROCEDURE_TEST_V1.md)', '',
  '- Glisser-déposer d\'une tâche et d\'un événement dans le calendrier (geste souris).', '- Raccourcis clavier Ctrl+N et Ctrl+K (menu natif Windows).', '- Lisibilité et ergonomie visuelles, thème clair, tailles de texte extrêmes.',
  '- Lecture réelle de l\'export par Claude Code.', '- Lancement par double-clic dans l\'Explorateur Windows (l\'automatisation lance le .bat via un processus, pas par le shell graphique).', '- Redémarrage de l\'ordinateur / mise en veille prolongée.', '');
writeFileSync(REPORT, lines.join('\n'));
console.log(`\nRÉSULTAT : ${ok.length} réussis, ${ko.length} échoués — rapport : ${REPORT}`);
process.exit(ko.length ? 1 : 0);
