import { z } from 'zod';
import type { Db } from '../database/db';
import { AppError } from '../errors';

const defs = {
  'ui.theme': { schema: z.enum(['system', 'light', 'dark']), def: 'system' },
  'ui.fontScale': { schema: z.number().min(0.8).max(1.5), def: 1 },
  'ui.sidebarWidth': { schema: z.number().int().min(180).max(420), def: 260 },
  'ui.contextPanelOpen': { schema: z.boolean(), def: true },
  'ui.scope': { schema: z.string().max(40), def: 'all' }, // projet actif : 'all' | 'inbox' | identifiant de projet
  'ui.looseCollapsed': { schema: z.boolean(), def: false }, // « Sans dossier » replié dans Mes projets
  'mcp.enabled': { schema: z.boolean(), def: false }, // accès MCP : désactivé par défaut (D11)
  'mcp.exposeInbox': { schema: z.boolean(), def: false }, // notes/tâches sans projet visibles pour Claude
  'mcp.allowInboxProposals': { schema: z.boolean(), def: true },
  'reminders.enabled': { schema: z.boolean(), def: true },
  'reminders.leadMinutes': { schema: z.number().int().min(0).max(1440), def: 30 },
  'reminders.digest': { schema: z.boolean(), def: true },
  'reminders.digestTime': { schema: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), def: '09:00' },
  'app.autoStart': { schema: z.boolean(), def: false }, // démarrage avec Windows : facultatif, désactivé par défaut
  'backup.auto': { schema: z.boolean(), def: true },
  'backup.timeLocal': { schema: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), def: '12:30' },
} as const;

export function getAllSettings(db: Db): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(defs)) out[k] = d.def;
  for (const r of db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]) {
    const d = (defs as any)[r.key];
    if (!d) continue;
    const parsed = d.schema.safeParse(JSON.parse(r.value));
    if (parsed.success) out[r.key] = parsed.data;
  }
  return out;
}

export function getSetting(db: Db, key: string): unknown {
  const d = (defs as any)[key]; if (!d) throw new AppError('VALIDATION', 'Réglage inconnu.');
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!r) return d.def;
  const p = d.schema.safeParse(JSON.parse(r.value)); return p.success ? p.data : d.def;
}

export function setSetting(db: Db, key: string, value: unknown): void {
  const d = (defs as any)[key];
  if (!d) throw new AppError('VALIDATION', 'Réglage inconnu.', { key: ['inconnu'] });
  const parsed = d.schema.safeParse(value);
  if (!parsed.success) throw new AppError('VALIDATION', 'Valeur invalide.', { value: [parsed.error.issues[0]?.message ?? 'invalide'] });
  db.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES (?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
  ).run(key, JSON.stringify(parsed.data));
}
