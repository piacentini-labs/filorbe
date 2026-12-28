import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Settings } from 'luxon';
import { openDatabase, type Db } from '../../src/main/database/db';
import { USER } from '../../src/main/services/util';
import { setSetting } from '../../src/main/services/settings';
import { createEvent, listEventsRange } from '../../src/main/services/events';
import { getDashboard } from '../../src/main/services/dashboard';
import { computeDue } from '../../src/main/services/reminders';

// Fuseau imposé : les résultats ne dépendent pas du réglage du poste qui lance les tests.
const previousTz = process.env['TZ'];
process.env['TZ'] = 'Europe/Brussels'; Settings.resetCaches();
afterAll(() => { if (previousTz === undefined) delete process.env['TZ']; else process.env['TZ'] = previousTz; Settings.resetCaches(); });

let dir: string; let db: Db;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'monespace-dates-')); db = await openDatabase({ file: join(dir, 'm.db'), appVersion: 'test' }); setSetting(db, 'reminders.digest', true); setSetting(db, 'reminders.digestTime', '08:00'); });
afterEach(() => { try { db.close(); } catch { /* déjà fermée */ } rmSync(dir, { recursive: true, force: true }); });

/** Événement horaire saisi en heure belge (« 2026-12-24T00:30 »), enregistré en UTC comme le fait l'interface. */
const add = (title: string, local: string) => { const s = new Date(local); return createEvent(db, USER, { title, allDay: false, startAt: s.toISOString(), endAt: new Date(s.getTime() + 36e5).toISOString() }); };
const upcoming = (today: string) => getDashboard(db, today).upcoming.map((u) => u.title);
/** Texte du résumé quotidien à midi (heure belge) le jour donné ; null = aucun résumé. */
const digest = (day: string) => computeDue(db, new Date(`${day}T12:00:00`)).find((d) => d.key.startsWith('digest:'))?.body ?? null;

describe('dates locales et horodatages UTC (Europe/Brussels)', () => {
  it('le fuseau de test est bien celui de la Belgique, hiver et été', () => {
    expect(new Date('2026-12-24T00:30').toISOString()).toBe('2026-12-23T23:30:00.000Z');
    expect(new Date('2026-07-15T01:30').toISOString()).toBe('2026-07-14T23:30:00.000Z');
  });

  const cases: [string, string, string, string][] = [
    // libellé, veille, jour, heure locale
    ['hiver, minuit pile', '2026-12-23', '2026-12-24', '00:00'],
    ['hiver, 00:30', '2026-12-23', '2026-12-24', '00:30'],
    ['hiver, 01:00 (hors zone touchée)', '2026-12-23', '2026-12-24', '01:00'],
    ['hiver, 23:59', '2026-12-23', '2026-12-24', '23:59'],
    ['été, minuit pile', '2026-07-14', '2026-07-15', '00:00'],
    ['été, 00:30', '2026-07-14', '2026-07-15', '00:30'],
    ['été, 01:59', '2026-07-14', '2026-07-15', '01:59'],
    ['été, 02:00 (hors zone touchée)', '2026-07-14', '2026-07-15', '02:00'],
    ['été, 23:59', '2026-07-14', '2026-07-15', '23:59'],
    ['changement de mois', '2026-08-31', '2026-09-01', '00:30'],
    ['changement d\'année', '2026-12-31', '2027-01-01', '00:30'],
    ['passage à l\'heure d\'été (29/03/2026)', '2026-03-28', '2026-03-29', '00:30'],
    ['lendemain du passage à l\'heure d\'été', '2026-03-29', '2026-03-30', '00:30'],
    ['passage à l\'heure d\'hiver (25/10/2026)', '2026-10-24', '2026-10-25', '00:30'],
    ['lendemain du passage à l\'heure d\'hiver', '2026-10-25', '2026-10-26', '00:30'],
  ];
  it.each(cases)('%s : rattaché au bon jour', (_label, eve, day, time) => {
    const e = add('Événement', `${day}T${time}`);
    expect(upcoming(eve)).toEqual(['Événement']); // la veille : à venir
    expect(upcoming(day)).toEqual([]);            // le jour même : n'est plus « à venir »
    expect(digest(eve)).toBeNull();
    expect(digest(day)).toBe('1 événement(s)');
    expect(e.startAt).toBe(new Date(`${day}T${time}`).toISOString()); // l'horodatage enregistré reste en UTC
  });

  it('les journées de 23 h et de 25 h sont comptées en entier', () => {
    add('Printemps', '2026-03-29T23:30'); add('Automne', '2026-10-25T23:30');
    expect(digest('2026-03-29')).toBe('1 événement(s)'); expect(digest('2026-03-30')).toBeNull();
    expect(digest('2026-10-25')).toBe('1 événement(s)'); expect(digest('2026-10-26')).toBeNull();
  });

  it('les événements « toute la journée » restent des dates locales, sans décalage', () => {
    createEvent(db, USER, { title: 'Congé', allDay: true, startDate: '2026-07-15', endDate: '2026-07-16' });
    expect(upcoming('2026-07-14')).toEqual(['Congé']); expect(upcoming('2026-07-15')).toEqual([]);
    expect(digest('2026-07-14')).toBeNull(); expect(digest('2026-07-15')).toBe('1 événement(s)'); expect(digest('2026-07-16')).toBeNull();
  });

  /** Titres affichés par l'Agenda pour des jours locaux, bornes à minuit heure belge comme les envoie le calendrier (fin exclusive). */
  const shown = (from: string, to: string) => listEventsRange(db, { from: new Date(`${from}T00:00`).toISOString(), to: new Date(`${to}T00:00`).toISOString() }).map((e) => e.title);
  it.each([
    ['hiver', '2026-12-23', '2026-12-24', '2026-12-25'],
    ['été', '2026-07-14', '2026-07-15', '2026-07-16'],
    ['passage à l\'heure d\'été', '2026-03-28', '2026-03-29', '2026-03-30'],
    ['passage à l\'heure d\'hiver', '2026-10-24', '2026-10-25', '2026-10-26'],
  ])('Agenda, %s : une journée entière s\'affiche son jour, et seulement ce jour', (_label, eve, day, next) => {
    createEvent(db, USER, { title: 'Congé', allDay: true, startDate: day });
    const after = new Date(`${next}T12:00`); after.setDate(after.getDate() + 1);
    expect(shown(eve, day)).toEqual([]);
    expect(shown(day, next)).toEqual(['Congé']);
    expect(shown(next, after.toLocaleDateString('sv-SE'))).toEqual([]);
  });
  it('Agenda : le dernier jour visible du mois et les séjours de plusieurs jours sont complets', () => {
    createEvent(db, USER, { title: 'Dernier jour', allDay: true, startDate: '2026-12-06' });
    createEvent(db, USER, { title: 'Séjour', allDay: true, startDate: '2026-11-28', endDate: '2026-12-03' });
    expect(shown('2026-10-26', '2026-12-07')).toEqual(['Séjour', 'Dernier jour']);
    expect(shown('2026-12-02', '2026-12-03')).toEqual(['Séjour']); expect(shown('2026-12-03', '2026-12-04')).toEqual([]);
  });
});
