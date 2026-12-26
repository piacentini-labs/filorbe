import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DateTime } from 'luxon';
import type { Db } from '../database/db';
import { AppError } from '../errors';
import { getProject } from './projects';
import { listNotes } from './notes';
import { listTasks } from './tasks';
import { logActivity, ACTIVE_ENTITY_SQL } from './activity';
import { safeFileName } from './attachments';
import { type Ctx, isBlobPath } from './util';

export interface ExportOptions { projectId: string; scope: 'full' | 'period' | 'open_tasks'; from?: string; to?: string }

const asciiUpper = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'PROJET';
/** Les titres Markdown des notes sont rétrogradés (niveau ≥ 5) pour ne pas casser la structure du document. */
export const demote = (md: string) => md.replace(/^(#{1,6})\s/gm, (_m, h: string) => '######'.slice(0, Math.min(6, Math.max(5, h.length + 4))) + ' ');
const fmt = (iso: string) => DateTime.fromISO(iso).setZone('local').toFormat('yyyy-MM-dd HH:mm');

export function exportProject(db: Db, ctx: Ctx, exportsDir: string, o: ExportOptions): { path: string; files: string[] } {
  const p = getProject(db, o.projectId);
  if (o.scope === 'period' && (!o.from || !o.to)) throw new AppError('VALIDATION', 'Période requise.');
  let page = listNotes(db, { projectId: p.id, limit: 200 });
  let notes = page.items;
  while (page.nextCursor) { page = listNotes(db, { projectId: p.id, limit: 200, cursor: page.nextCursor }); notes = notes.concat(page.items); }
  if (o.scope === 'period') notes = notes.filter((n) => n.createdAt.slice(0, 10) >= o.from! && n.createdAt.slice(0, 10) <= o.to!);
  const openTasks = listTasks(db, { view: 'all', projectId: p.id }).items;
  const doneTasks = listTasks(db, { view: 'done', projectId: p.id }).items;
  const chrono = [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const problems = chrono.filter((n) => n.category === 'problem');
  const decisions = chrono.filter((n) => n.category === 'decision');
  const noteMd = (n: (typeof notes)[number]) => `### ${fmt(n.createdAt)} — ${n.title || '(sans titre)'}\n<!-- id: ${n.id} -->\n- Catégorie : ${n.category ?? '—'} · Statut : ${n.status === 'resolved' ? 'résolu' : 'ouvert'}${n.tags.length ? ' · Tags : ' + n.tags.join(', ') : ''}\n\n${demote(n.bodyMd)}\n`;
  const taskLine = (t: (typeof openTasks)[number]) => `- [${t.status === 'done' ? 'x' : ' '}] **${t.title}** (${t.priority}${t.dueDate ? ', échéance ' + t.dueDate : ''}${t.originNoteId ? `, issue de l'observation ${t.originNoteId}` : ''})`;
  const now = DateTime.now().toFormat('yyyy-MM-dd HH:mm');

  const files: Record<string, string> = {
    'PRESENTATION.md': `# ${p.name}\n\n- Statut : ${p.status}\n- Priorité : ${p.priority}\n- Créé le : ${fmt(p.createdAt)}\n\n## Description\n${p.description || '—'}\n\n## Notes générales\n${demote(p.notesMd) || '—'}\n`,
    'ETAT_ACTUEL.md': `# État actuel — ${p.name}\n\n- Statut : ${p.status}\n- Avancement : ${p.progress ?? '—'}${p.progress !== null ? ' %' : ''}\n\n## Tâches ouvertes\n${openTasks.map(taskLine).join('\n') || '—'}\n\n## Problèmes ouverts\n${problems.filter((n) => n.status === 'open').map((n) => `- ${n.title || '(sans titre)'} (${fmt(n.createdAt)})`).join('\n') || '—'}\n\n## Dernières observations\n${chrono.slice(-5).reverse().map((n) => `- ${fmt(n.createdAt)} — ${n.title || '(sans titre)'}`).join('\n') || '—'}\n`,
    'HISTORIQUE.md': `# Historique — ${p.name}\n\n${chrono.map(noteMd).join('\n') || '—'}\n`,
    'PROBLEMES.md': `# Problèmes — ${p.name}\n\n## Ouverts\n${problems.filter((n) => n.status === 'open').map(noteMd).join('\n') || '—'}\n\n## Résolus\n${problems.filter((n) => n.status === 'resolved').map(noteMd).join('\n') || '—'}\n`,
    'TACHES.md': `# Tâches — ${p.name}\n\n## Ouvertes\n${openTasks.map(taskLine).join('\n') || '—'}\n${o.scope === 'open_tasks' ? '' : `\n## Terminées\n${doneTasks.map(taskLine).join('\n') || '—'}\n`}`,
    'DECISIONS.md': `# Décisions — ${p.name}\n\n${decisions.map(noteMd).join('\n') || '—'}\n`,
    'CONTEXTE_CLAUDE.md': `# Contexte pour Claude — ${p.name}\n\nObjectif : ${p.description || '(à compléter)'}\nÉtat : ${p.status}, avancement ${p.progress ?? '—'}.\nProblèmes ouverts : ${problems.filter((n) => n.status === 'open').length}. Tâches ouvertes : ${openTasks.length}.\n\n## Consignes de restitution\nÀ la fin du travail, rédige : modifications réalisées, problèmes résolus, problèmes restants, tâches à créer, statut proposé du projet. L'utilisateur les reportera dans FILORBE.\n`,
  };
  files['README.md'] = `# Export FILORBE — ${p.name}\n\nGénéré le ${now} (périmètre : ${o.scope}${o.scope === 'period' ? ` ${o.from} → ${o.to}` : ''}).\n\nFichiers : ${Object.keys(files).join(', ')}, manifest.json.\nLes identifiants d'observations sont en commentaires HTML (\`<!-- id: … -->\`).\n`;

  const dir = `EXPORT_${asciiUpper(p.name)}`;
  const target = join(exportsDir, dir);
  mkdirSync(exportsDir, { recursive: true });
  if (existsSync(target) && !existsSync(join(target, 'manifest.json'))) throw new AppError('PRECONDITION', `Le dossier ${dir} existe déjà et n'a pas été produit par FILORBE : export refusé.`);
  const tmp = mkdtempSync(join(exportsDir, '.tmp-export-'));
  const manifest = { app: 'FILORBE', generatedAt: new Date().toISOString(), scope: o.scope, files: {} as Record<string, string> };
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(tmp, name), content.replace(/\r\n/g, '\n'), 'utf8');
    manifest.files[name] = createHash('sha256').update(content).digest('hex');
  }
  writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  if (existsSync(target)) {
    const arch = join(exportsDir, '_archive'); mkdirSync(arch, { recursive: true });
    renameSync(target, join(arch, `${dir}_${DateTime.now().toFormat('yyyyLLdd-HHmmss')}`));
    const old = readdirSync(arch).filter((d) => d.startsWith(dir + '_')).sort();
    for (const d of old.slice(0, Math.max(0, old.length - 3))) rmSync(join(arch, d), { recursive: true, force: true });
  }
  renameSync(tmp, target);
  logActivity(db, ctx, { action: 'export.created', entityType: 'project', entityId: p.id, projectId: p.id, summary: `Export de « ${p.name} » (${o.scope})` });
  return { path: target, files: [...Object.keys(files), 'manifest.json'] };
}

export const readManifest = (dir: string) => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));

// ---------- exports groupés (V1.1) ----------
export interface BundleOptions { format: 'json' | 'markdown'; projectIds?: string[]; withFiles?: boolean }
const stampNow = () => DateTime.now().toFormat('yyyyLLdd-HHmmss');

function allNotes(db: Db, projectId: string | null) {
  let page = listNotes(db, { projectId, limit: 200 }); let items = page.items;
  while (page.nextCursor) { page = listNotes(db, { projectId, limit: 200, cursor: page.nextCursor }); items = items.concat(page.items); }
  return items;
}

/**
 * Export de plusieurs projets (ou de tous) : JSON structuré portable (+ copies des pièces jointes) ou dossiers Markdown pour Claude.
 * Écriture dans un dossier temporaire puis renommage atomique ; jamais d'écrasement ; la corbeille n'est jamais exportée.
 */
export function exportBundle(db: Db, ctx: Ctx, exportsDir: string, attachmentsRoot: string, o: BundleOptions): { path: string; files: string[]; projects: number } {
  const ids = o.projectIds?.length ? o.projectIds : (db.prepare("SELECT id FROM projects WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE").all() as { id: string }[]).map((r) => r.id);
  if (!ids.length) throw new AppError('PRECONDITION', 'Aucun projet à exporter.');
  mkdirSync(exportsDir, { recursive: true });
  const name = `EXPORT_${o.format === 'json' ? 'JSON' : 'MARKDOWN'}_${stampNow()}`;
  const target = join(exportsDir, name);
  const tmp = mkdtempSync(join(exportsDir, '.tmp-bundle-'));
  const files: string[] = [];
  try {
    if (o.format === 'markdown') {
      for (const id of ids) { const r = exportProject(db, ctx, tmp, { projectId: id, scope: 'full' }); files.push(...r.files.map((f) => `${r.path.split(/[\/]/).pop()}/${f}`)); }
    } else {
      const folders = db.prepare('SELECT id, name, sort_order FROM folders ORDER BY sort_order').all();
      const att = (col: string, id: string) => db.prepare(`SELECT id, file_name, mime_type, size_bytes, sha256, stored_path FROM attachments WHERE ${col} = ? AND deleted_at IS NULL`).all(id) as { id: string; file_name: string; mime_type: string; size_bytes: number; sha256: string; stored_path: string }[];
      const copied = new Set<string>();
      const withDoc = (rows: ReturnType<typeof att>) => rows.map((a) => {
        const rel = `DOCUMENTS/${a.sha256.slice(0, 12)}_${safeFileName(a.file_name)}`;
        if (o.withFiles && isBlobPath(a.stored_path) && existsSync(join(attachmentsRoot, a.stored_path))) { if (!copied.has(rel)) { mkdirSync(join(tmp, 'DOCUMENTS'), { recursive: true }); copyFileSync(join(attachmentsRoot, a.stored_path), join(tmp, rel)); copied.add(rel); } }
        return { id: a.id, fileName: a.file_name, mimeType: a.mime_type, sizeBytes: a.size_bytes, sha256: a.sha256, file: o.withFiles && copied.has(rel) ? rel : null };
      });
      const projects = ids.map((id) => {
        const p = getProject(db, id);
        const events = db.prepare('SELECT id, title, description_md, location, all_day, start_at, end_at, start_date, end_date FROM events WHERE project_id = ? AND deleted_at IS NULL ORDER BY start_at').all(id);
        const history = db.prepare(`SELECT occurred_at, action, summary FROM activity_log WHERE project_id = ? AND action NOT LIKE '%trashed' AND action NOT LIKE '%purged' AND ${ACTIVE_ENTITY_SQL} ORDER BY occurred_at`).all(id);
        return {
          project: p, attachments: withDoc(att('project_id', id)),
          notes: allNotes(db, id).map((n) => ({ ...n, attachments: withDoc(att('note_id', n.id)) })),
          tasks: [...listTasks(db, { view: 'all', projectId: id }).items, ...listTasks(db, { view: 'done', projectId: id }).items].map((t) => ({ ...t, attachments: withDoc(att('task_id', t.id)) })),
          events, history,
        };
      });
      const inbox = { notes: allNotes(db, null), tasks: listTasks(db, { view: 'all', projectId: null }).items };
      const json = JSON.stringify({ format: 'monespace-export', formatVersion: 1, app: 'FILORBE', generatedAt: new Date().toISOString(), folders, projects, inbox }, null, 2);
      writeFileSync(join(tmp, 'export.json'), json, 'utf8'); files.push('export.json');
      writeFileSync(join(tmp, 'README.md'), `# Export FILORBE (JSON)\n\nGénéré le ${DateTime.now().toFormat('yyyy-MM-dd HH:mm')} — ${projects.length} projet(s).\n\n- export.json : toutes les données (dossiers, projets, observations, tâches, événements, historique, références de pièces jointes).\n- DOCUMENTS/ : copies des pièces jointes${o.withFiles ? '' : ' (non incluses dans cet export)'}.\n- manifest.json : empreintes SHA-256 pour vérifier que rien n'a été altéré.\n\nLa corbeille n'est jamais exportée.\n`, 'utf8'); files.push('README.md');
      if (copied.size) files.push(...[...copied]);
    }
    const manifest: Record<string, unknown> = { app: 'FILORBE', generatedAt: new Date().toISOString(), format: o.format, projects: ids.length, files: {} as Record<string, string> };
    for (const f of files) { const fp = join(tmp, f); if (existsSync(fp)) (manifest.files as Record<string, string>)[f] = createHash('sha256').update(readFileSync(fp)).digest('hex'); }
    writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8'); files.push('manifest.json');
    if (existsSync(target)) throw new AppError('CONFLICT', 'Un export du même instant existe déjà : réessayez dans une seconde.');
    renameSync(tmp, target);
  } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
  logActivity(db, ctx, { action: 'export.created', entityType: 'system', summary: `Export ${o.format === 'json' ? 'JSON' : 'Markdown'} de ${ids.length} projet(s)` });
  return { path: target, files, projects: ids.length };
}
