import type { Db } from '../database/db';
import type { CategoryDto, DashboardDto } from '@shared/dto';
import { listProjects } from './projects';
import { listTasks } from './tasks';
import { dayEndUtc, listNotes } from './notes';
import { listActivity } from './activity';
import { todayLocal } from './util';

export function listCategories(db: Db): CategoryDto[] {
  return (db.prepare('SELECT code, label, scope FROM categories WHERE archived_at IS NULL ORDER BY scope, position').all() as any[]).map((r) => ({ code: r.code, label: r.label, scope: r.scope }));
}

export function getDashboard(db: Db, today = todayLocal()): DashboardDto {
  const active = listProjects(db, { status: ['idea', 'to_start', 'in_progress', 'on_hold', 'struggling'] }).items;
  const tasksToday = listTasks(db, { view: 'today' }, today).items.slice(0, 10);
  const overdue = listTasks(db, { view: 'overdue' }, today).items.slice(0, 10);
  const noDate = listTasks(db, { view: 'no_due' }, today).items.slice(0, 10);
  const upTasks = db.prepare(`SELECT id, title, due_date FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','in_progress','waiting') AND due_date > ? ORDER BY due_date LIMIT 10`).all(today) as any[];
  const upEvents = db.prepare(`SELECT id, title, COALESCE(start_at, start_date) AS w FROM events WHERE deleted_at IS NULL AND status <> 'cancelled' AND ((all_day = 1 AND start_date > ?) OR (all_day = 0 AND start_at >= ?)) ORDER BY w LIMIT 10`).all(today, dayEndUtc(today)) as any[];
  const upcoming = [
    ...upTasks.map((t) => ({ kind: 'task' as const, id: t.id, title: t.title, when: t.due_date })),
    ...upEvents.map((e) => ({ kind: 'event' as const, id: e.id, title: e.title, when: e.w })),
  ].sort((a, b) => a.when.localeCompare(b.when)).slice(0, 10);
  const inbox = (db.prepare('SELECT COUNT(*) c FROM notes WHERE project_id IS NULL AND archived_at IS NULL AND deleted_at IS NULL').get() as { c: number }).c;
  const trash = (db.prepare('SELECT COUNT(*) c FROM deletion_batches').get() as { c: number }).c;
  return {
    activeProjects: active, strugglingProjects: active.filter((p) => p.status === 'struggling'), tasksToday, tasksOverdue: overdue, tasksNoDate: noDate, upcoming,
    latestObservations: listNotes(db, { kind: 'observation', limit: 10 }).items, recentActivity: listActivity(db, { limit: 15 }).items, inboxCount: inbox, trashCount: trash,
  };
}
