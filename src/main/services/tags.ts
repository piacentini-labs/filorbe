import type { Db } from '../database/db';
import { newId, normTag } from './util';

type Owner = 'note' | 'task' | 'project';
const TABLE: Record<Owner, { t: string; col: string }> = {
  note: { t: 'note_tags', col: 'note_id' },
  task: { t: 'task_tags', col: 'task_id' },
  project: { t: 'project_tags', col: 'project_id' },
};

export function getTags(db: Db, owner: Owner, id: string): string[] {
  const { t, col } = TABLE[owner];
  return (db.prepare(`SELECT g.name FROM ${t} x JOIN tags g ON g.id = x.tag_id WHERE x.${col} = ? ORDER BY g.name_norm`).all(id) as { name: string }[]).map((r) => r.name);
}

export function setTags(db: Db, owner: Owner, id: string, names: string[]): void {
  const { t, col } = TABLE[owner];
  const seen = new Map<string, string>();
  for (const n of names) {
    const k = normTag(n);
    if (k && !seen.has(k)) seen.set(k, n.trim());
  }
  db.prepare(`DELETE FROM ${t} WHERE ${col} = ?`).run(id);
  for (const [k, name] of seen) {
    let row = db.prepare('SELECT id FROM tags WHERE name_norm = ?').get(k) as { id: string } | undefined;
    if (!row) {
      row = { id: newId() };
      db.prepare('INSERT INTO tags (id, name, name_norm) VALUES (?,?,?)').run(row.id, name, k);
    }
    db.prepare(`INSERT INTO ${t} (${col}, tag_id) VALUES (?,?)`).run(id, row.id);
  }
}
