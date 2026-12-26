import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, readSync, openSync, closeSync, writeFileSync } from 'node:fs';
import { basename, extname, join, sep } from 'node:path';
import type { Db } from '../database/db';
import type { AttachmentDto } from '@shared/dto';
import { AppError, notFound } from '../errors';
import { logActivity } from './activity';
import { type Ctx, isBlobPath, newId } from './util';

export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024; // D12 : 100 Mo
export type OwnerType = 'project' | 'note' | 'task' | 'event';
const OWNER_COL: Record<OwnerType, string> = { project: 'project_id', note: 'note_id', task: 'task_id', event: 'event_id' };
const OWNER_TABLE: Record<OwnerType, string> = { project: 'projects', note: 'notes', task: 'tasks', event: 'events' };

/** Liste blanche (D12) : extension → type MIME. Aucun exécutable, script, raccourci ni SVG (contenu actif). */
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  pdf: 'application/pdf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', rtf: 'application/rtf',
  txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', xml: 'application/xml', yaml: 'text/plain', yml: 'text/plain', ini: 'text/plain',
  zip: 'application/zip', '7z': 'application/x-7z-compressed',
};
/** Types qui ne sont JAMAIS ouverts automatiquement : on les montre dans l'Explorateur. */
const NEVER_OPEN = new Set(['zip', '7z']);
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export const allowedExtensions = (): string[] => Object.keys(TYPES);

function signatureOk(ext: string, file: string): boolean {
  const need: Record<string, number[][]> = {
    png: [[0x89, 0x50, 0x4e, 0x47]], jpg: [[0xff, 0xd8, 0xff]], jpeg: [[0xff, 0xd8, 0xff]], gif: [[0x47, 0x49, 0x46, 0x38]], bmp: [[0x42, 0x4d]],
    pdf: [[0x25, 0x50, 0x44, 0x46]], docx: [[0x50, 0x4b]], xlsx: [[0x50, 0x4b]], pptx: [[0x50, 0x4b]], odt: [[0x50, 0x4b]], ods: [[0x50, 0x4b]], zip: [[0x50, 0x4b]], '7z': [[0x37, 0x7a, 0xbc, 0xaf]],
    webp: [[0x52, 0x49, 0x46, 0x46]],
  };
  const sigs = need[ext]; if (!sigs) return true; // types texte / anciens formats Office : pas de signature stricte
  const fd = openSync(file, 'r'); const buf = Buffer.alloc(8);
  try { readSync(fd, buf, 0, 8, 0); } finally { closeSync(fd); }
  return sigs.some((s) => s.every((b, i) => buf[i] === b));
}

export function safeFileName(name: string): string {
  let n = basename(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim();
  if (!n || RESERVED.test(n)) n = '_' + n;
  return n.slice(0, 200) || 'fichier';
}

/**
 * Reporte la marque « fichier venu d'Internet » de Windows (flux Zone.Identifier) sur la copie : sans elle, Office ouvrirait
 * un document téléchargé sans son mode protégé. Seul le numéro de zone est repris, jamais l'adresse d'origine.
 */
function keepWebMark(src: string, dest: string): void {
  try {
    const zone = /^ZoneId=([34])\s*$/m.exec(readFileSync(`${src}:Zone.Identifier`, 'utf8'))?.[1];
    if (zone) writeFileSync(`${dest}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=${zone}\r\n`);
  } catch { /* aucune marque, ou système de fichiers sans flux alternatifs */ }
}

const toDto = (r: any, root: string): AttachmentDto => ({
  id: r.id, ownerType: r.project_id ? 'project' : r.note_id ? 'note' : r.task_id ? 'task' : 'event', ownerId: r.project_id ?? r.note_id ?? r.task_id ?? r.event_id,
  fileName: r.file_name, mimeType: r.mime_type, sizeBytes: r.size_bytes, sha256: r.sha256, addedAt: r.added_at, missing: r.missing_at !== null || !existsSync(join(root, r.stored_path)),
});

export class AttachmentService {
  constructor(private db: Db, readonly root: string, private protectedDirs: string[] = []) { mkdirSync(join(root, '.tmp'), { recursive: true }); }

  list(ownerType: OwnerType, ownerId: string): AttachmentDto[] {
    const rows = this.db.prepare(`SELECT * FROM attachments WHERE ${OWNER_COL[ownerType]} = ? AND deleted_at IS NULL ORDER BY added_at`).all(ownerId);
    return rows.map((r) => toDto(r, this.root));
  }

  private blobPath(storedPath: string): string {
    if (!isBlobPath(storedPath)) throw new AppError('FORBIDDEN', 'Chemin de pièce jointe invalide.');
    const full = join(this.root, storedPath);
    if (!(full + sep).startsWith(this.root + sep)) throw new AppError('FORBIDDEN', 'Chemin de pièce jointe invalide.');
    return full;
  }

  /** Copie en flux (plafond 100 Mo, SHA-256), vérifie le type, stocke par contenu (dédoublonnage), puis enregistre la ligne. */
  async add(ctx: Ctx, owner: { type: OwnerType; id: string }, srcPath: string): Promise<AttachmentDto> {
    const own = this.db.prepare(`SELECT deleted_at FROM ${OWNER_TABLE[owner.type]} WHERE id = ?`).get(owner.id) as { deleted_at: string | null } | undefined;
    if (!own) throw notFound('Élément');
    if (own.deleted_at) throw new AppError('IN_TRASH', "L'élément est dans la corbeille.");
    let real: string;
    try { real = realpathSync(srcPath); } catch { throw new AppError('NOT_FOUND', 'Fichier introuvable.'); }
    for (const d of this.protectedDirs) { let rd = d; try { rd = realpathSync(d); } catch { /* absent */ } if ((real + sep).toLowerCase().startsWith((rd + sep).toLowerCase())) throw new AppError('FORBIDDEN', "Ce fichier appartient aux données internes de l'application : import refusé."); }
    const st = statSync(real);
    if (!st.isFile()) throw new AppError('VALIDATION', 'Ce n\'est pas un fichier.');
    if (st.size > MAX_ATTACHMENT_BYTES) throw new AppError('VALIDATION', 'Fichier trop volumineux (maximum 100 Mo).');
    const name = safeFileName(real);
    const ext = extname(name).slice(1).toLowerCase();
    if (!TYPES[ext]) throw new AppError('VALIDATION', `Type de fichier non autorisé (« .${ext || '?'} »). Formats acceptés : ${allowedExtensions().join(', ')}.`);
    if (!signatureOk(ext, real)) throw new AppError('VALIDATION', 'Le contenu du fichier ne correspond pas à son extension : import refusé.');
    const tmp = join(this.root, '.tmp', newId());
    const hash = createHash('sha256'); let size = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        const rs = createReadStream(real); const ws = createWriteStream(tmp, { flags: 'wx' });
        rs.on('data', (c: string | Buffer) => { const b = typeof c === 'string' ? Buffer.from(c) : c; size += b.length; if (size > MAX_ATTACHMENT_BYTES) { rs.destroy(new AppError('VALIDATION', 'Fichier trop volumineux (maximum 100 Mo).')); return; } hash.update(b); });
        rs.on('error', reject); ws.on('error', reject); ws.on('finish', resolve); rs.pipe(ws);
      });
      const sha = hash.digest('hex');
      const stored = `${sha.slice(0, 2)}/${sha}.${ext}`; const dest = this.blobPath(stored);
      if (existsSync(dest) && statSync(dest).size === size) rmSync(tmp, { force: true }); // même contenu déjà stocké : réutilisé
      else { mkdirSync(join(this.root, sha.slice(0, 2)), { recursive: true }); renameSync(tmp, dest); }
      keepWebMark(real, dest);
      const id = newId(); const col = OWNER_COL[owner.type];
      this.db.transaction(() => {
        this.db.prepare(`INSERT INTO attachments (id, ${col}, file_name, stored_path, mime_type, size_bytes, sha256) VALUES (?,?,?,?,?,?,?)`).run(id, owner.id, name, stored, TYPES[ext], size, sha);
        logActivity(this.db, ctx, { action: 'attachment.added', entityType: 'attachment', entityId: id, projectId: owner.type === 'project' ? owner.id : (this.db.prepare(`SELECT project_id p FROM ${OWNER_TABLE[owner.type]} WHERE id = ?`).get(owner.id) as { p: string | null } | undefined)?.p ?? null, summary: `Pièce jointe « ${name} » ajoutée` });
      })();
      return toDto(this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id), this.root);
    } catch (e) { rmSync(tmp, { force: true }); throw e; }
  }

  /** Chemin du fichier à ouvrir (jamais fourni par le renderer) ; `openable=false` pour les archives (montrées, pas ouvertes). */
  resolveForOpen(id: string): { path: string; openable: boolean } {
    const r = this.db.prepare('SELECT * FROM attachments WHERE id = ? AND deleted_at IS NULL').get(id) as any;
    if (!r) throw notFound('Pièce jointe');
    const p = this.blobPath(r.stored_path);
    if (!existsSync(p)) { this.db.prepare('UPDATE attachments SET missing_at = ? WHERE id = ?').run(new Date().toISOString(), id); throw new AppError('NOT_FOUND', 'Le fichier est introuvable dans le magasin de pièces jointes.'); }
    return { path: p, openable: !NEVER_OPEN.has(extname(r.stored_path).slice(1).toLowerCase()) };
  }

  /** Recalcule l'empreinte et compare à la base. */
  async verify(id: string): Promise<{ ok: boolean; missing: boolean }> {
    const r = this.db.prepare('SELECT * FROM attachments WHERE id = ? AND deleted_at IS NULL').get(id) as any;
    if (!r) throw notFound('Pièce jointe');
    const p = this.blobPath(r.stored_path);
    if (!existsSync(p)) { this.db.prepare('UPDATE attachments SET missing_at = ? WHERE id = ?').run(new Date().toISOString(), id); return { ok: false, missing: true }; }
    const h = createHash('sha256');
    await new Promise<void>((res, rej) => createReadStream(p).on('data', (c) => h.update(c)).on('end', () => res()).on('error', rej));
    const ok = h.digest('hex') === r.sha256;
    this.db.prepare('UPDATE attachments SET missing_at = ? WHERE id = ?').run(ok ? null : new Date().toISOString(), id);
    return { ok, missing: false };
  }

  /** Supprime les blobs que plus aucune ligne (corbeille comprise) ne référence. */
  removeBlobs(paths: string[]): void {
    for (const p of paths) { if (this.db.prepare('SELECT 1 FROM attachments WHERE stored_path = ? LIMIT 1').get(p)) continue; try { rmSync(this.blobPath(p), { force: true }); } catch { /* tolérant */ } }
  }

  /** Blobs présents sur disque mais non référencés (info seulement). */
  orphanCount(): number {
    let n = 0;
    for (const d of existsSync(this.root) ? readdirSync(this.root) : []) {
      if (d.startsWith('.')) continue;
      const dd = join(this.root, d); if (!statSync(dd).isDirectory()) continue;
      for (const f of readdirSync(dd)) if (!this.db.prepare('SELECT 1 FROM attachments WHERE stored_path = ? LIMIT 1').get(`${d}/${f}`)) n++;
    }
    return n;
  }
}
