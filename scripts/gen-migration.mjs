// Génère src/main/database/migrations/0001_init.sql à partir de docs/DATABASE.md (§3.1–3.10, 3.13, 3.14).
import { readFileSync, writeFileSync } from 'node:fs';
const doc = readFileSync('docs/DATABASE.md', 'utf8').split('\r\n').join('\n');
const sec = (a, b) => doc.slice(doc.indexOf(a), doc.indexOf(b));
const blocks = (t) => [...t.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
const core = sec('### 3.1 Éléments transverses', '### 3.11 Propositions IA');
const fts = sec('### 3.13 Recherche plein texte', '### 3.14 Corbeille');
const trash = sec('### 3.14 Corbeille', '## 4. Diagramme');
let out = ['-- 0001_init : généré depuis docs/DATABASE.md v1.1 (cœur : §3.1–3.10, §3.13, §3.14). Ne pas modifier à la main.'];
let deferred = '';
for (const b of [...blocks(core), ...blocks(fts), ...blocks(trash)]) {
  let s = b;
  const i = s.indexOf('-- Modèle de trigger répété');
  if (i >= 0) { deferred = s.slice(i); s = s.slice(0, i); }
  out.push(s.trim());
}
// deletion_batches doit exister avant ses références ; SQLite l'accepte (FK résolues à l'usage), mais on place la table en tête.
const tb = out.findIndex((x) => x.includes('CREATE TABLE deletion_batches'));
const [batch] = out.splice(tb, 1);
out.splice(1, 0, batch);
out.push(deferred.trim());
for (const t of ['categories', 'notes', 'tasks', 'events', 'tags']) {
  out.push(`CREATE TRIGGER trg_${t}_touch AFTER UPDATE ON ${t} WHEN NEW.version = OLD.version BEGIN UPDATE ${t} SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;`);
  out.push(`CREATE TRIGGER trg_${t}_created_immutable BEFORE UPDATE OF created_at ON ${t} WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;`);
}
for (const t of ['tasks', 'events']) {
  out.push(`CREATE TRIGGER trg_${t}_parent_not_trashed BEFORE UPDATE OF deleted_at, project_id ON ${t} WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL BEGIN SELECT RAISE(ABORT,'parent project is in trash'); END;`);
  out.push(`CREATE TRIGGER trg_${t}_parent_not_trashed_ins BEFORE INSERT ON ${t} WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL BEGIN SELECT RAISE(ABORT,'parent project is in trash'); END;`);
}
// catégories système (§5.2) et paramètres par défaut
const cats = [['progress','Avancement'],['problem','Problème rencontré'],['decision','Décision prise'],['idea','Idée'],['test','Test effectué'],['result','Résultat obtenu'],['important_info','Information importante'],['change','Modification réalisée'],['other','Autre']];
cats.forEach(([c, l], i) => out.push(`INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-0000000001${String(i).padStart(2,'0')}', 'note', '${c}', '${l.replace(/'/g, "''")}', ${i}, 1);`));
writeFileSync('src/main/database/migrations/0001_init.sql', out.join('\n\n') + '\n');
console.log('0001_init.sql généré');
