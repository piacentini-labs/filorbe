import { v7 as uuidv7 } from 'uuid';
import { DateTime } from 'luxon';
import type { Db } from '../database/db';

export const newId = (): string => uuidv7();
export const nowIso = (): string => new Date().toISOString();
export const todayLocal = (zone?: string): string => DateTime.now().setZone(zone ?? 'local').toISODate()!;
export function weekBounds(today: string): { start: string; end: string } {
  const d = DateTime.fromISO(today);
  return { start: d.startOf('week').toISODate()!, end: d.endOf('week').toISODate()! };
}
export const systemZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Normalisation de clé d'étiquette : minuscule, sans accents. */
export const normTag = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export interface Ctx { actor: 'user' | 'ai' | 'sync' | 'system'; requestId?: string }
export const USER: Ctx = { actor: 'user' };

export type Notifier = (e: { entity: 'project' | 'note' | 'task' | 'event' | 'trash' | 'settings' | 'backup'; op: 'create' | 'update' | 'trash' | 'restore' | 'purge' | 'bulk' }) => void;

export interface Services { db: Db; notify: Notifier }

/** Chemin d'un fichier du magasin de pièces jointes : `ab/<sha256>.ext`, et rien d'autre (une base restaurée peut avoir été fabriquée). */
export const isBlobPath = (p: unknown): p is string => typeof p === 'string' && /^[0-9a-f]{2}\/[0-9a-f]{64}\.[a-z0-9]{1,5}$/.test(p);

/** Curseur de pagination à clé (created_at, id). */
export const encodeCursor = (a: string, b: string): string => Buffer.from(JSON.stringify([a, b])).toString('base64url');
export function decodeCursor(c?: string): [string, string] | null {
  if (!c) return null;
  try { const v = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')); return Array.isArray(v) && v.length === 2 ? [String(v[0]), String(v[1])] : null; } catch { return null; }
}
export const clampLimit = (n?: number, d = 50): number => Math.min(Math.max(n ?? d, 1), 200);
