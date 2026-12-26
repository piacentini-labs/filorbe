import DEMO from '../fixtures/demo.json'; import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { setSetting } from '../../src/main/services/settings';
import { createTask, setTaskStatus } from '../../src/main/services/tasks';
import { createEvent } from '../../src/main/services/events';
import { computeDue, markNotified } from '../../src/main/services/reminders';

let dir: string; let db: Db;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'monespace-rem-')); db = await openDatabase({ file: join(dir, 'm.db'), appVersion: 'test' }); setSetting(db, 'reminders.digest', false); });
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });
const NOW = new Date(2026, 10, 13, 10, 0, 0); // 13/11/2026 10:00 (heure locale)

describe('rappels', () => {
  it('signale une échéance proche une seule fois, jamais une tâche lointaine ou terminée', () => {
    const near = createTask(db, USER, { title: DEMO.tache, dueDate: '2026-11-13', dueTime: '10:20' });
    createTask(db, USER, { title: 'Plus tard', dueDate: '2026-11-13', dueTime: '17:00' });
    const done = createTask(db, USER, { title: 'Déjà faite', dueDate: '2026-11-13', dueTime: '10:10' }); setTaskStatus(db, USER, done.id, done.version, 'done');
    createTask(db, USER, { title: 'Sans heure', dueDate: '2026-11-13' });
    const due = computeDue(db, NOW);
    expect(due.map((d) => d.body)).toEqual([`${DEMO.tache} — à 10:20`]); expect(due[0]!.title).toBe('Échéance proche');
    markNotified(db, due[0]!.key);
    expect(computeDue(db, NOW)).toEqual([]);
    expect(near.id).toBeTruthy();
  });
  it('signale une tâche en retard (moins de 24 h) et ignore les anciennes', () => {
    createTask(db, USER, { title: 'Oubliée', dueDate: '2026-11-13', dueTime: '08:00' });
    createTask(db, USER, { title: 'Très ancienne', dueDate: '2026-11-01', dueTime: '08:00' });
    const due = computeDue(db, NOW); expect(due).toHaveLength(1); expect(due[0]!.title).toBe('Tâche en retard');
  });
  it('événements qui commencent bientôt', () => {
    createEvent(db, USER, { title: 'Réunion', allDay: false, startAt: new Date(2026, 10, 13, 10, 15).toISOString(), endAt: new Date(2026, 10, 13, 11, 0).toISOString() });
    createEvent(db, USER, { title: 'Demain', allDay: false, startAt: new Date(2026, 10, 14, 10, 15).toISOString(), endAt: new Date(2026, 10, 14, 11, 0).toISOString() });
    expect(computeDue(db, NOW).map((d) => d.title)).toEqual(['Événement bientôt']);
  });
  it('délai personnalisable et interrupteur général', () => {
    createTask(db, USER, { title: 'T', dueDate: '2026-11-13', dueTime: '11:30' });
    expect(computeDue(db, NOW)).toHaveLength(0);
    setSetting(db, 'reminders.leadMinutes', 120); expect(computeDue(db, NOW)).toHaveLength(1);
    setSetting(db, 'reminders.enabled', false); expect(computeDue(db, NOW)).toHaveLength(0);
  });
  it('résumé quotidien : une fois par jour, après l\'heure choisie, seulement s\'il y a quelque chose', () => {
    setSetting(db, 'reminders.digest', true); setSetting(db, 'reminders.digestTime', '09:00');
    expect(computeDue(db, NOW)).toHaveLength(0);
    createTask(db, USER, { title: 'A', dueDate: '2026-11-12' }); createTask(db, USER, { title: 'B', dueDate: '2026-11-13' });
    const d = computeDue(db, NOW); expect(d).toHaveLength(1); expect(d[0]!.body).toBe("1 tâche(s) en retard · 1 à faire aujourd'hui");
    markNotified(db, d[0]!.key); expect(computeDue(db, NOW)).toHaveLength(0);
    expect(computeDue(db, new Date(2026, 10, 13, 8, 0))).toHaveLength(0); // avant l'heure (autre jour logique déjà notifié ici)
  });
});
