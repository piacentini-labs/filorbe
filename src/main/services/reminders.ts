import type { Db } from '../database/db';
import { getSetting } from './settings';
import { dayEndUtc, dayStartUtc } from './notes';

export interface DueNotification { key: string; title: string; body: string; route: string }

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Calcule les notifications à émettre MAINTENANT (fonction pure vis-à-vis de l'horloge : `now` est fourni).
 * Chaque clé n'est émise qu'une fois (table reminder_log). Ne modifie aucune donnée métier.
 */
export function computeDue(db: Db, now: Date = new Date()): DueNotification[] {
  if (getSetting(db, 'reminders.enabled') !== true) return [];
  const lead = Number(getSetting(db, 'reminders.leadMinutes')) || 30;
  const out: DueNotification[] = []; const seen = (k: string) => !!db.prepare('SELECT 1 FROM reminder_log WHERE key = ?').get(k);
  const today = todayLocalMinus(now, 0);
  const soonLimit = new Date(now.getTime() + lead * 60_000);

  // 1) tâches avec échéance horaire proche (ou dépassée de moins de 24 h)
  const rows = db.prepare(`SELECT id, title, due_date, due_time FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','in_progress','waiting') AND due_time IS NOT NULL AND due_date IS NOT NULL AND due_date >= ?`).all(todayLocalMinus(now, 1)) as { id: string; title: string; due_date: string; due_time: string }[];
  for (const t of rows) {
    const due = new Date(`${t.due_date}T${t.due_time}:00`);
    if (due <= soonLimit && due.getTime() > now.getTime() - 864e5) {
      const k = `task:${t.id}:${t.due_date}T${t.due_time}`;
      if (!seen(k)) out.push({ key: k, title: due <= now ? 'Tâche en retard' : 'Échéance proche', body: `${t.title} — ${due <= now ? 'était prévue à' : 'à'} ${t.due_time}`, route: '/tasks' });
    }
  }
  // 2) événements horaires qui commencent bientôt
  const ev = db.prepare(`SELECT id, title, start_at FROM events WHERE deleted_at IS NULL AND all_day = 0 AND start_at > ? AND start_at <= ?`).all(now.toISOString(), soonLimit.toISOString()) as { id: string; title: string; start_at: string }[];
  for (const e of ev) {
    const k = `event:${e.id}:${e.start_at}`;
    if (!seen(k)) out.push({ key: k, title: 'Événement bientôt', body: `${e.title} — à ${hhmm(new Date(e.start_at))}`, route: '/agenda' });
  }
  // 3) résumé quotidien à l'heure choisie (une fois par jour)
  if (getSetting(db, 'reminders.digest') === true && hhmm(now) >= String(getSetting(db, 'reminders.digestTime'))) {
    const k = `digest:${today}`;
    if (!seen(k)) {
      const n = (sql: string, ...p: unknown[]) => (db.prepare(sql).get(...p) as { c: number }).c;
      const open = "deleted_at IS NULL AND status IN ('todo','in_progress','waiting')";
      const overdue = n(`SELECT COUNT(*) c FROM tasks WHERE ${open} AND due_date < ?`, today);
      const dueToday = n(`SELECT COUNT(*) c FROM tasks WHERE ${open} AND due_date = ?`, today);
      const events = n(`SELECT COUNT(*) c FROM events WHERE deleted_at IS NULL AND ((all_day = 1 AND start_date <= ? AND end_date > ?) OR (all_day = 0 AND start_at >= ? AND start_at < ?))`, today, today, dayStartUtc(today), dayEndUtc(today));
      if (overdue + dueToday + events > 0) out.push({ key: k, title: 'MON ESPACE — votre journée', body: [overdue && `${overdue} tâche(s) en retard`, dueToday && `${dueToday} à faire aujourd'hui`, events && `${events} événement(s)`].filter(Boolean).join(' · '), route: '/' });
    }
  }
  return out;
}

function todayLocalMinus(now: Date, days: number): string {
  const d = new Date(now.getTime() - days * 864e5);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function markNotified(db: Db, key: string): void {
  db.prepare('INSERT OR IGNORE INTO reminder_log (key) VALUES (?)').run(key);
  db.prepare("DELETE FROM reminder_log WHERE notified_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-60 days')").run();
}
