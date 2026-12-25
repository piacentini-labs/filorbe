# FILORBE – Personal Workspace · Modèle de données SQLite

| | |
|---|---|
| **Version du document** | 1.1 – corbeille (D07), Google différé (D10), `task.update` (voir `ARCHITECTURE.md` §19) |
| **Date** | 12 novembre 2026 |
| **Moteur** | SQLite ≥ 3.45 via `better-sqlite3` 13.1.1 (FTS5, tables `STRICT`, colonnes générées, `json_valid`) — D03 |
| **Statut** | Schéma cible proposé. **Aucune base n'a été créée.** Livraison en trois migrations : `0001_init` (cœur : §3.1–3.10, §3.13 et §3.14 — corbeille —, phase 1), `0002_mcp` (§3.11, phase 5), `0003_sync` (§3.12, phase 6 — **facultative** : une base créée avant n'a aucune table Google, D10) — voir `ROADMAP.md` A4. Le schéma final est celui décrit ici. |
| **Documents liés** | `ARCHITECTURE.md` (§6.3, §11, D07, H1–H13) · `SECURITY.md` §5 · `MCP_ARCHITECTURE.md` §6 |

Le cahier des charges (§19) liste 12 entités et laisse à l'architecte « le schéma SQL définitif, les cardinalités, les clés étrangères et les stratégies de suppression ». Ce document les fournit. Les tables ajoutées au-delà de §19 sont marquées ➕ et justifiées dans `ARCHITECTURE.md` §15 (C1, C2, C14).

---

## 1. Conventions et réglages de connexion

### 1.1 PRAGMA appliqués à l'ouverture (chaque connexion)

```sql
PRAGMA foreign_keys     = ON;       -- jamais désactivé hors migration de reconstruction de table
PRAGMA journal_mode     = WAL;
PRAGMA synchronous      = NORMAL;   -- durable face à un plantage applicatif ; une coupure de courant peut perdre
                                    -- les dernières transactions mais ne corrompt pas la base (WAL)
PRAGMA busy_timeout     = 5000;
PRAGMA temp_store       = MEMORY;
PRAGMA journal_size_limit = 67108864;   -- 64 Mo
PRAGMA wal_autocheckpoint = 1000;
PRAGMA secure_delete      = FAST;   -- le contenu supprimé/purgé est écrasé dans les pages libérées (SECURITY.md §5)

-- UNE SEULE FOIS, à la création de la base, AVANT la première table (impossible à changer ensuite sans VACUUM) :
PRAGMA auto_vacuum        = INCREMENTAL;   -- l'espace libéré par une purge est rendu par PRAGMA incremental_vacuum(N)
```

`auto_vacuum = INCREMENTAL` est décidé maintenant parce que la corbeille rend la **purge** normale : sans lui, une purge libère des pages internes mais le fichier ne rétrécit jamais. Après une purge, `TrashService` appelle `incremental_vacuum` par tranches (ne bloque pas l'interface). Un `VACUUM` complet reste disponible comme action de maintenance manuelle (Paramètres → Maintenance).

### 1.2 Conventions de colonnes

| Convention | Règle |
|---|---|
| Tables | `STRICT` (types vérifiés par SQLite : `TEXT`, `INTEGER`, `REAL`, `BLOB`). |
| Clés primaires | `id TEXT PRIMARY KEY CHECK (length(id) = 36)` : **UUID v7** généré par l'application. |
| Booléens | `INTEGER NOT NULL CHECK (x IN (0,1))`. |
| Énumérations | `TEXT` + `CHECK (… IN (…))` (codes anglais stables, libellés français dans `shared/`). |
| JSON | `TEXT CHECK (json_valid(col))`. |
| Instants | `TEXT` ISO-8601 UTC avec millisecondes et `Z` (§2). |
| Colonnes communes | `created_at`, `updated_at` (instants), `version INTEGER NOT NULL DEFAULT 1` sur toutes les entités métier modifiables. |
| `updated_at` / `version` | Mis à jour **par trigger** (§3.1) ; `created_at` est **immuable** (trigger). |
| Concurrence optimiste | `UPDATE … WHERE id = ? AND version = ?` ; si `changes() = 0` → erreur `CONFLICT`. |
| Suppression logique (D07) | `deleted_at TEXT` + `deletion_batch_id` sur `projects`, `notes`, `tasks`, `events`, `attachments` (`CHECK ((deleted_at IS NULL) = (deletion_batch_id IS NULL))`). **Tout `SELECT`, `UPDATE` et `DELETE` des repositories sur ces tables contient `deleted_at IS NULL`** ; seul `TrashService` (et le contrôle d'intégrité) lit ou modifie des lignes en corbeille. Contrôlé par un test d'analyse statique (R25). |
| SQL dynamique | **Interdit**, sauf identifiant de tri choisi dans une liste blanche. Tout est paramétré. |

---

## 2. Temps, fuseaux et identifiants

| Donnée | Représentation | Exemple |
|---|---|---|
| Instant (création, modification, début d'événement horodaté) | UTC ISO-8601, ms, `Z` | `2026-11-12T19:20:08.123Z` |
| Date calendaire locale (échéance de tâche, jour entier) | `YYYY-MM-DD` | `2026-11-15` |
| Heure locale facultative d'une échéance | `HH:MM` | `17:30` |
| Fuseau d'un événement | nom IANA | `Europe/Paris` |
| Fin d'un événement « journée entière » | date **exclusive** | 12→13 nov = un seul jour (`end_date='2026-11-13'`) |

- Les échéances de tâches ne sont **pas** des instants : « le 15 » reste le 15 quel que soit le fuseau ou l'heure d'été.
- `shared/` fournit `toIso(now)`, `parseLocalDate`, `isOverdue(task, todayLocal)`. Les requêtes reçoivent `:today` (date locale du jour) en paramètre.
- La semaine commence le lundi (ISO 8601).
- UUID v7 : triables chronologiquement, donc tri par `id` ≈ tri par création (utile pour la pagination à clé).

---

## 3. Schéma (migration `0001_init.sql`)

### 3.1 Éléments transverses

```sql
CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  checksum    TEXT NOT NULL,                 -- SHA-256 du fichier SQL appliqué
  applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  app_version TEXT NOT NULL
) STRICT;

CREATE TABLE settings (                      -- clé/valeur typée côté application (Zod)
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL CHECK (json_valid(value)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

-- Modèle de trigger répété pour CHAQUE table métier <T> (exemple : projects)
CREATE TRIGGER trg_projects_touch AFTER UPDATE ON projects
WHEN NEW.version = OLD.version
BEGIN
  UPDATE projects
     SET version = OLD.version + 1,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
   WHERE id = NEW.id;
END;

CREATE TRIGGER trg_projects_created_immutable BEFORE UPDATE OF created_at ON projects
WHEN NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'created_at is immutable'); END;
```

(Les triggers `_touch` et `_created_immutable` existent pour : `categories`, `projects`, `notes`, `tasks`, `events`, `tags`, `ai_proposals`, `sync_accounts`, `sync_calendars`, `sync_mappings`. Le générateur de migration les produit à partir de ce modèle pour chaque table listée ; un test d'intégration vérifie leur présence dans `sqlite_master`.)

> **Validation de la version 1.0 (12/11/2026)** : le DDL de ce chapitre a été **exécuté** (SQLite 3.53.4 via `node:sqlite`, base en mémoire, clés étrangères actives) : 30 tables, 69 index, 23 triggers créés sans erreur ; une quarantaine de cas limites vérifiés (CHECK de dates, d'énumérations, de chemins relatifs, de propriétaire unique des pièces jointes, `RESTRICT`/`SET NULL`, unicité de l'« origine » d'une tâche, `activity_log` en ajout seul, FTS5 avec accents et préfixes, `bm25`, `snippet`). **Réserve** : l'essai n'a pas encore été rejoué sur `better-sqlite3` 13 (version de SQLite embarquée à confirmer) — c'est l'objet du spike **SP1**.
>
> **Validation de la version 1.1 (12/11/2026)** : le DDL de ce chapitre (extrait **directement du document**, dont la corbeille §3.14) a été rejoué sur SQLite via `node:sqlite` (Node 24.21.0, aucune dépendance installée) : **31 tables** (26 logiques + 5 tables internes FTS5), **77 index** (43 explicites + 34 automatiques), **31 triggers** créés sans erreur ; **28 vérifications** passées — contraintes de lot (`deleted_at` ⇔ `deletion_batch_id`, acteur `ai` interdit), **garde-fous parent/propriétaire en corbeille** (insertion et restauration), restauration « vers À trier », **restauration d'un lot dans l'ordre parent → enfants**, **blocage `RESTRICT`** de la purge d'un projet puis succès après détachement des orphelins en corbeille, `CASCADE` de la purge d'une note, opération `task.update` (cible obligatoire), plans d'exécution (index partiels de la corbeille et des vues utilisés, pas de tri temporaire), `secure_delete = FAST`, **`auto_vacuum = INCREMENTAL`** (fichier de 8,3 Mo → 0,5 Mo après purge et `incremental_vacuum`), `foreign_key_check` vide, `integrity_check` ok. **Réserve inchangée** : essai à rejouer sur `better-sqlite3` 13 (spike SP1).

### 3.2 Catégories ➕ (§19 : `categories`)

```sql
CREATE TABLE categories (
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  scope       TEXT NOT NULL CHECK (scope IN ('project','note')),
  code        TEXT NOT NULL CHECK (code GLOB '[a-z0-9_]*' AND length(code) <= 40),
  label       TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  color       TEXT CHECK (color IS NULL OR color GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]'),
  icon        TEXT,
  position    INTEGER NOT NULL DEFAULT 0,
  is_system   INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version     INTEGER NOT NULL DEFAULT 1,
  UNIQUE (scope, code)
) STRICT;

-- Les catégories système ne peuvent être ni supprimées ni renommées (code) ; seul le libellé/la couleur est modifiable.
CREATE TRIGGER trg_categories_system_nodelete BEFORE DELETE ON categories
WHEN OLD.is_system = 1 BEGIN SELECT RAISE(ABORT, 'system category cannot be deleted'); END;
```

### 3.3 Projets (§4)

```sql
CREATE TABLE projects (
  id              TEXT PRIMARY KEY CHECK (length(id) = 36),
  name            TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  description     TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  category_id     TEXT REFERENCES categories(id) ON DELETE SET NULL,
  priority        TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  priority_rank   INTEGER GENERATED ALWAYS AS
                    (CASE priority WHEN 'low' THEN 0 WHEN 'normal' THEN 1 WHEN 'high' THEN 2 ELSE 3 END) VIRTUAL,
  status          TEXT NOT NULL DEFAULT 'to_start'
                    CHECK (status IN ('idea','to_start','in_progress','on_hold','struggling','done','archived')),
  previous_status TEXT CHECK (previous_status IS NULL OR
                    previous_status IN ('idea','to_start','in_progress','on_hold','struggling','done')),
  color           TEXT CHECK (color IS NULL OR color GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]'),
  icon            TEXT,
  notes_md        TEXT NOT NULL DEFAULT '',                    -- « Notes générales » (§4.1)
  progress_override INTEGER CHECK (progress_override IS NULL OR progress_override BETWEEN 0 AND 100),
  ai_access       TEXT NOT NULL DEFAULT 'read' CHECK (ai_access IN ('none','read','propose')),
  completed_at    TEXT,
  archived_at     TEXT,
  deleted_at        TEXT,                                                     -- corbeille (D07)
  deletion_batch_id TEXT REFERENCES deletion_batches(id) ON DELETE RESTRICT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version         INTEGER NOT NULL DEFAULT 1,
  CHECK ((status = 'archived') = (archived_at IS NOT NULL)),
  CHECK ((status = 'done') = (completed_at IS NOT NULL) OR status = 'archived'),
  CHECK ((deleted_at IS NULL) = (deletion_batch_id IS NULL))
) STRICT;

CREATE INDEX idx_projects_status        ON projects (status, priority_rank DESC, name COLLATE NOCASE) WHERE deleted_at IS NULL;
CREATE INDEX idx_projects_active        ON projects (updated_at DESC) WHERE status NOT IN ('archived','done') AND deleted_at IS NULL;
CREATE INDEX idx_projects_category      ON projects (category_id);
CREATE INDEX idx_projects_trash         ON projects (deletion_batch_id) WHERE deletion_batch_id IS NOT NULL;

-- La catégorie d'un projet doit être de portée 'project'
CREATE TRIGGER trg_projects_category_scope BEFORE INSERT ON projects
WHEN NEW.category_id IS NOT NULL AND (SELECT scope FROM categories WHERE id = NEW.category_id) <> 'project'
BEGIN SELECT RAISE(ABORT, 'category scope mismatch'); END;
```

- **Corbeille ≠ archivage** : un projet en corbeille garde son `status` ; il disparaît de *Mes projets* **et** d'*Archives* (il apparaît dans *Archives → Corbeille*).
- **Archivage** : `status='archived'`, `archived_at` renseigné, `previous_status` = statut d'origine. **Restauration** : `status = previous_status`, `archived_at = NULL` (H6). L'archivage ne touche **jamais** aux notes, tâches, événements ni à l'historique (§4.4).
- **État d'avancement** (H4) : calculé à la lecture (`done / (total − cancelled)` sur `tasks`), `progress_override` prioritaire s'il est défini.
- **`ai_access`** : plafonne ce que le MCP peut faire sur ce projet (§5 de `MCP_ARCHITECTURE.md`).

### 3.4 Notes et observations (§5, §6) — H1, H2, H3

```sql
CREATE TABLE notes (
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  project_id  TEXT REFERENCES projects(id) ON DELETE RESTRICT,     -- NULL = « À trier »
  kind        TEXT NOT NULL DEFAULT 'observation' CHECK (kind IN ('observation','note')),
  title       TEXT NOT NULL DEFAULT '' CHECK (length(title) <= 300),
  body_md     TEXT NOT NULL DEFAULT '' CHECK (length(body_md) <= 1000000),
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_at TEXT,
  archived_at TEXT,
  deleted_at        TEXT,                                                    -- corbeille (D07)
  deletion_batch_id TEXT REFERENCES deletion_batches(id) ON DELETE RESTRICT,
  origin      TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','quick_capture','ai','import')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),   -- immuable (§5.3)
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version     INTEGER NOT NULL DEFAULT 1,
  CHECK (length(title) > 0 OR length(body_md) > 0),
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK ((deleted_at IS NULL) = (deletion_batch_id IS NULL))
) STRICT;

CREATE INDEX idx_notes_project_chrono ON notes (project_id, created_at DESC, id DESC) WHERE archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_notes_inbox          ON notes (created_at DESC, id DESC) WHERE project_id IS NULL AND archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_notes_chrono         ON notes (created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_notes_category       ON notes (category_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_notes_open_problems  ON notes (project_id, created_at DESC) WHERE status = 'open' AND deleted_at IS NULL;
CREATE INDEX idx_notes_trash          ON notes (deletion_batch_id) WHERE deletion_batch_id IS NOT NULL;

-- Garde-fou (D07) : on ne peut pas rendre actif un enfant dont le projet est en corbeille (restauration ou déplacement)
CREATE TRIGGER trg_notes_parent_not_trashed BEFORE UPDATE OF deleted_at, project_id ON notes
WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL
 AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'parent project is in trash'); END;
CREATE TRIGGER trg_notes_parent_not_trashed_ins BEFORE INSERT ON notes
WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL
 AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'parent project is in trash'); END;
-- Mêmes deux triggers pour tasks et events (parent : projects), générés à partir de ce modèle.

-- ➕ Révisions de contenu (« modifications importantes retrouvables », §5.3)
CREATE TABLE note_revisions (
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  note_id     TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  revision    INTEGER NOT NULL CHECK (revision >= 1),
  title       TEXT NOT NULL,
  body_md     TEXT NOT NULL,
  category_id TEXT,                           -- sans FK : instantané historique
  edited_at   TEXT NOT NULL,
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('user','ai','sync','system')),
  UNIQUE (note_id, revision)
) STRICT;
```

- Une révision est écrite **à chaque modification de `title` ou `body_md`** (valeur *avant* modification). Politique de conservation : 50 dernières révisions par note.
- `kind='note'` : notes libres de la fiche projet (onglet « Notes ») ; `kind='observation'` : carnet de bord (H1). Le carnet de bord global = toutes les observations, tri chronologique.
- La catégorie doit être de portée `note` (trigger analogue à `trg_projects_category_scope`).
- Une note en corbeille **conserve** ses révisions, tags, liens et pièces jointes (partis avec elle dans le même lot) ; tout est supprimé physiquement seulement à la purge (§5).

### 3.5 Tâches (§7)

```sql
CREATE TABLE tasks (
  id            TEXT PRIMARY KEY CHECK (length(id) = 36),
  project_id    TEXT REFERENCES projects(id) ON DELETE RESTRICT,
  title         TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  description_md TEXT NOT NULL DEFAULT '' CHECK (length(description_md) <= 200000),
  priority      TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  priority_rank INTEGER GENERATED ALWAYS AS
                  (CASE priority WHEN 'low' THEN 0 WHEN 'normal' THEN 1 WHEN 'high' THEN 2 ELSE 3 END) VIRTUAL,
  status        TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','waiting','done','cancelled')),
  start_date    TEXT CHECK (start_date IS NULL OR start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  due_date      TEXT CHECK (due_date   IS NULL OR due_date   GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  due_time      TEXT CHECK (due_time   IS NULL OR due_time   GLOB '[0-2][0-9]:[0-5][0-9]'),
  completed_at  TEXT,
  origin        TEXT NOT NULL DEFAULT 'manual'
                  CHECK (origin IN ('manual','observation','quick_capture','event','ai','import')),
  deleted_at        TEXT,                                                    -- corbeille (D07)
  deletion_batch_id TEXT REFERENCES deletion_batches(id) ON DELETE RESTRICT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version       INTEGER NOT NULL DEFAULT 1,
  CHECK (due_time IS NULL OR due_date IS NOT NULL),
  CHECK (start_date IS NULL OR due_date IS NULL OR start_date <= due_date),
  CHECK ((status = 'done') = (completed_at IS NOT NULL)),
  CHECK ((deleted_at IS NULL) = (deletion_batch_id IS NULL))
) STRICT;

CREATE INDEX idx_tasks_project_status ON tasks (project_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_open_due       ON tasks (due_date, priority_rank DESC)
                                         WHERE due_date IS NOT NULL AND status IN ('todo','in_progress','waiting') AND deleted_at IS NULL;
CREATE INDEX idx_tasks_open_nodate    ON tasks (priority_rank DESC, created_at DESC)
                                         WHERE due_date IS NULL AND status IN ('todo','in_progress','waiting') AND deleted_at IS NULL;
CREATE INDEX idx_tasks_waiting        ON tasks (updated_at DESC) WHERE status = 'waiting' AND deleted_at IS NULL;
CREATE INDEX idx_tasks_done           ON tasks (completed_at DESC) WHERE status = 'done' AND deleted_at IS NULL;
CREATE INDEX idx_tasks_trash          ON tasks (deletion_batch_id) WHERE deletion_batch_id IS NOT NULL;

-- ➕ Liens observation ↔ tâche (§5.3 « associer une observation à une tâche », §7.5)
CREATE TABLE note_task_links (
  note_id    TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  relation   TEXT NOT NULL DEFAULT 'related' CHECK (relation IN ('origin','related')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (note_id, task_id)
) STRICT;
CREATE UNIQUE INDEX ux_task_single_origin ON note_task_links (task_id) WHERE relation = 'origin';
CREATE INDEX idx_note_task_by_task ON note_task_links (task_id);
```

- **Transformer une observation en tâche** (§7.5) : insert `tasks(origin='observation')` + `note_task_links(relation='origin')`. La note n'est **jamais** modifiée ni supprimée.
- **Vues de tâches** (§7.4) : toutes les requêtes sont données en §6.2.
- Une tâche terminée reste consultable (pas de suppression à la clôture, `completed_at` renseigné).
- **Tâche en corbeille** : ses événements planifiés **restent** (`events.task_id` conservé) mais l'interface la traite comme absente ; ses rappels deviennent inertes ; ses liens `note_task_links` sont ignorés tant qu'elle est en corbeille et réapparaissent à la restauration.

### 3.6 Événements (§8)

```sql
CREATE TABLE events (
  id            TEXT PRIMARY KEY CHECK (length(id) = 36),
  title         TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  description_md TEXT NOT NULL DEFAULT '' CHECK (length(description_md) <= 200000),
  location      TEXT CHECK (location IS NULL OR length(location) <= 500),
  all_day       INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0,1)),
  start_at      TEXT,                           -- UTC, si all_day = 0
  end_at        TEXT,
  start_date    TEXT CHECK (start_date IS NULL OR start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  end_date      TEXT CHECK (end_date   IS NULL OR end_date   GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  timezone      TEXT NOT NULL DEFAULT 'UTC',    -- IANA, rempli par l'application avec le fuseau système
  project_id    TEXT REFERENCES projects(id) ON DELETE RESTRICT,
  task_id       TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  origin        TEXT NOT NULL DEFAULT 'local' CHECK (origin IN ('local','google','task','ai','import')),
  status        TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','tentative','cancelled')),
  is_read_only  INTEGER NOT NULL DEFAULT 0 CHECK (is_read_only IN (0,1)),   -- événements Google non modifiables (§9.2) ; inerte sans Google
  deleted_at        TEXT,                                                    -- corbeille (D07)
  deletion_batch_id TEXT REFERENCES deletion_batches(id) ON DELETE RESTRICT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version       INTEGER NOT NULL DEFAULT 1,
  CHECK (
    (all_day = 0 AND start_at IS NOT NULL AND end_at IS NOT NULL AND start_date IS NULL AND end_date IS NULL AND end_at >= start_at)
    OR
    (all_day = 1 AND start_date IS NOT NULL AND end_date IS NOT NULL AND start_at IS NULL AND end_at IS NULL AND end_date > start_date)
  ),
  CHECK ((deleted_at IS NULL) = (deletion_batch_id IS NULL))
) STRICT;

CREATE INDEX idx_events_timed   ON events (start_at, end_at)     WHERE all_day = 0 AND deleted_at IS NULL;
CREATE INDEX idx_events_allday  ON events (start_date, end_date) WHERE all_day = 1 AND deleted_at IS NULL;
CREATE INDEX idx_events_project ON events (project_id, start_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_events_task    ON events (task_id) WHERE task_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_events_trash   ON events (deletion_batch_id) WHERE deletion_batch_id IS NOT NULL;
```

- L'« identifiant Google éventuel » (§8.2) **n'est pas dupliqué** ici : il vit dans `sync_mappings.remote_event_id` et sera exposé par jointure (`externalId`) **à partir de la phase 6** ; avant, la colonne n'existe pas dans le DTO. Cela évite deux sources de vérité.
- Un événement `is_read_only = 1` est refusé par `CalendarService.update/delete` et n'est jamais poussé vers Google.
- Un même `task_id` peut avoir plusieurs événements (plages de travail).

### 3.7 Rappels ➕ (§21 phase 3 « Rappels »)

```sql
CREATE TABLE reminders (
  id         TEXT PRIMARY KEY CHECK (length(id) = 36),
  task_id    TEXT REFERENCES tasks(id)  ON DELETE CASCADE,
  event_id   TEXT REFERENCES events(id) ON DELETE CASCADE,
  remind_at  TEXT NOT NULL,                      -- instant UTC calculé
  offset_minutes INTEGER,                        -- relatif à l'échéance/début ; NULL si absolu
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','fired','dismissed','snoozed')),
  fired_at   TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((task_id IS NOT NULL) + (event_id IS NOT NULL) = 1)
) STRICT;
CREATE INDEX idx_reminders_due ON reminders (remind_at) WHERE status IN ('pending','snoozed');
```

### 3.8 Pièces jointes (§13)

```sql
CREATE TABLE attachments (
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  project_id  TEXT REFERENCES projects(id) ON DELETE CASCADE,
  note_id     TEXT REFERENCES notes(id)    ON DELETE CASCADE,
  task_id     TEXT REFERENCES tasks(id)    ON DELETE CASCADE,
  event_id    TEXT REFERENCES events(id)   ON DELETE CASCADE,
  file_name   TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),     -- nom d'affichage assaini
  stored_path TEXT NOT NULL CHECK (
                stored_path NOT LIKE '%..%' AND stored_path NOT LIKE '/%' AND
                stored_path NOT LIKE '%\%'  AND stored_path NOT GLOB '[A-Za-z]:*'),  -- relatif, séparateur « / »
  mime_type   TEXT NOT NULL,                                                  -- déterminé par signature (file-type) ou liste blanche
  size_bytes  INTEGER NOT NULL CHECK (size_bytes >= 0),
  sha256      TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),   -- OBLIGATOIRE (C14)
  added_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  missing_at  TEXT,                                                           -- fichier introuvable détecté
  deleted_at        TEXT,                                                     -- corbeille (D07)
  deletion_batch_id TEXT REFERENCES deletion_batches(id) ON DELETE RESTRICT,
  CHECK ((project_id IS NOT NULL) + (note_id IS NOT NULL) + (task_id IS NOT NULL) + (event_id IS NOT NULL) = 1),
  CHECK ((deleted_at IS NULL) = (deletion_batch_id IS NULL))
) STRICT;
CREATE INDEX idx_att_project ON attachments (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX idx_att_note    ON attachments (note_id)    WHERE note_id    IS NOT NULL;
CREATE INDEX idx_att_task    ON attachments (task_id)    WHERE task_id    IS NOT NULL;
CREATE INDEX idx_att_event   ON attachments (event_id)   WHERE event_id   IS NOT NULL;
CREATE INDEX idx_att_blob    ON attachments (stored_path);                -- le blob reste référencé tant que la ligne existe, corbeille comprise
CREATE INDEX idx_att_trash   ON attachments (deletion_batch_id) WHERE deletion_batch_id IS NOT NULL;

-- Garde-fou (D07) : pas de pièce jointe active sous un propriétaire en corbeille (ajout ou restauration)
CREATE TRIGGER trg_att_owner_not_trashed BEFORE UPDATE OF deleted_at ON attachments
WHEN NEW.deleted_at IS NULL AND (
     (NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL) OR
     (NEW.note_id    IS NOT NULL AND (SELECT deleted_at FROM notes    WHERE id = NEW.note_id)    IS NOT NULL) OR
     (NEW.task_id    IS NOT NULL AND (SELECT deleted_at FROM tasks    WHERE id = NEW.task_id)    IS NOT NULL) OR
     (NEW.event_id   IS NOT NULL AND (SELECT deleted_at FROM events   WHERE id = NEW.event_id)   IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'owner is in trash'); END;
CREATE TRIGGER trg_att_owner_not_trashed_ins BEFORE INSERT ON attachments
WHEN NEW.deleted_at IS NULL AND (
     (NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL) OR
     (NEW.note_id    IS NOT NULL AND (SELECT deleted_at FROM notes    WHERE id = NEW.note_id)    IS NOT NULL) OR
     (NEW.task_id    IS NOT NULL AND (SELECT deleted_at FROM tasks    WHERE id = NEW.task_id)    IS NOT NULL) OR
     (NEW.event_id   IS NOT NULL AND (SELECT deleted_at FROM events   WHERE id = NEW.event_id)   IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'owner is in trash'); END;
```

- **Stockage** : `attachments/<sha256[0:2]>/<sha256>.<ext>` (adressage par contenu, *dédoublonnage* automatique). `stored_path` est **toujours relatif** à `attachments/`, jamais fourni par le renderer.
- Un blob n'est supprimé du disque que lorsque plus **aucune ligne** (corbeille comprise) ne le référence : par le **GC** en général, **immédiatement après une purge** (§5).
- « Documents associés » d'un projet (§4.3) = `attachments.project_id`.

### 3.9 Étiquettes (§5.1, §6.1, §12)

```sql
CREATE TABLE tags (
  id         TEXT PRIMARY KEY CHECK (length(id) = 36),
  name       TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 50),
  name_norm  TEXT NOT NULL UNIQUE,                 -- minuscule, sans accents, trim ; clé d'unicité
  color      TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version    INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE note_tags    (note_id    TEXT NOT NULL REFERENCES notes(id)    ON DELETE CASCADE,
                           tag_id     TEXT NOT NULL REFERENCES tags(id)     ON DELETE CASCADE,
                           PRIMARY KEY (note_id, tag_id)) STRICT;
CREATE TABLE task_tags    (task_id    TEXT NOT NULL REFERENCES tasks(id)    ON DELETE CASCADE,
                           tag_id     TEXT NOT NULL REFERENCES tags(id)     ON DELETE CASCADE,
                           PRIMARY KEY (task_id, tag_id)) STRICT;
CREATE TABLE project_tags (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                           tag_id     TEXT NOT NULL REFERENCES tags(id)     ON DELETE CASCADE,
                           PRIMARY KEY (project_id, tag_id)) STRICT;
CREATE INDEX idx_note_tags_tag    ON note_tags (tag_id);
CREATE INDEX idx_task_tags_tag    ON task_tags (tag_id);
CREATE INDEX idx_project_tags_tag ON project_tags (tag_id);
```

Trois tables de jonction plutôt qu'une table polymorphique : **l'intégrité référentielle est garantie par SQLite** (pas de lignes orphelines). Les événements n'ont pas de tags en v1.

### 3.10 Journal d'activité (§5.3, §19 `activity_log`)

```sql
CREATE TABLE activity_log (
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('user','ai','sync','system')),
  actor_id    TEXT,                                   -- id de client MCP, de compte de sync…
  action      TEXT NOT NULL,                          -- ex. 'project.created', 'note.updated', 'proposal.applied'
  entity_type TEXT NOT NULL CHECK (entity_type IN
                ('project','note','task','event','attachment','proposal','backup','sync','setting','mcp_client','system')),
  entity_id   TEXT,
  project_id  TEXT,                                   -- dénormalisé, SANS clé étrangère : survit à la suppression du projet
  summary     TEXT NOT NULL,                          -- phrase lisible en français
  changes     TEXT CHECK (changes IS NULL OR json_valid(changes)),   -- {"before":{…},"after":{…}} (champs courts), ou métadonnées d'une opération de corbeille — jamais de contenu volumineux
  request_id  TEXT
) STRICT;
CREATE INDEX idx_activity_time    ON activity_log (occurred_at DESC);
CREATE INDEX idx_activity_project ON activity_log (project_id, occurred_at DESC);
CREATE INDEX idx_activity_entity  ON activity_log (entity_type, entity_id, occurred_at DESC);

CREATE TRIGGER trg_activity_no_update BEFORE UPDATE ON activity_log
BEGIN SELECT RAISE(ABORT, 'activity_log is append-only'); END;
```

- **Append-only** : toute modification est interdite par trigger. Seule la tâche de rétention (service `ActivityService`, désactivée par défaut) peut effectuer des `DELETE`.
- **Historique des opérations de corbeille (D07)** : chaque opération écrit une ligne — `<entité>.trashed` (`changes` : mode, décomptes, et pour le mode `detach` la liste des identifiants détachés, plafonnée à 500), `<entité>.restored` (stratégie), `<entité>.purged` (libellé, décomptes, octets libérés), `trash.emptied` (entité `system`). Ces lignes **survivent à la purge** : on sait *qu'un élément a existé, quand et qui l'a supprimé*.
- **Aucun contenu volumineux dans `changes`** : `body_md`, `description_md` et `notes_md` n'y sont **jamais** copiés (un marqueur `"bodyMd":"changed"` et, pour les notes, le numéro de révision). Le contenu historique d'une note vit dans `note_revisions`, supprimé avec elle à la purge. Ainsi une purge **supprime réellement le contenu** tout en gardant l'historique des opérations (H13). Les `summary` ne contiennent que des titres courts.

### 3.11 Propositions IA (§10.3) et clients MCP

```sql
-- ➕ Clients autorisés à utiliser le pont MCP (jetons stockés HACHÉS, jamais en clair)
CREATE TABLE mcp_clients (
  id           TEXT PRIMARY KEY CHECK (length(id) = 36),
  label        TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 100),     -- ex. « Claude Code – portable »
  token_hash   TEXT NOT NULL UNIQUE,                                      -- SHA-256 d'un jeton de 256 bits aléatoires
  scopes       TEXT NOT NULL DEFAULT '["read"]'
                 CHECK (json_valid(scopes) AND json_type(scopes) = 'array'),   -- sous-ensemble de ["read","propose"]
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at TEXT,
  expires_at   TEXT,
  revoked_at   TEXT
) STRICT;

CREATE TABLE ai_proposals (
  id               TEXT PRIMARY KEY CHECK (length(id) = 36),
  client_id        TEXT REFERENCES mcp_clients(id) ON DELETE SET NULL,
  origin           TEXT NOT NULL CHECK (length(origin) BETWEEN 1 AND 100),    -- libellé fourni par le client (affiché)
  idempotency_key  TEXT CHECK (idempotency_key IS NULL OR length(idempotency_key) <= 100),
  operation        TEXT NOT NULL CHECK (operation IN
                     ('note.create','task.create','task.update','project.update','event.create','event.update','event.move')),
  target_type      TEXT CHECK (target_type IS NULL OR target_type IN ('project','note','task','event')),
  target_id        TEXT,                       -- élément concerné (NULL pour une création)
  project_id       TEXT REFERENCES projects(id) ON DELETE SET NULL,
  target_version   INTEGER,                    -- version de la cible lue par Claude : détecte les changements concurrents
  payload          TEXT NOT NULL CHECK (json_valid(payload)),                 -- contenu proposé, IMMUABLE (sauf expurgation à la purge de l'élément appliqué : `{"purged":true}`, D07)
  edited_payload   TEXT CHECK (edited_payload IS NULL OR json_valid(edited_payload)),   -- version retouchée par l'utilisateur
  rationale        TEXT CHECK (rationale IS NULL OR length(rationale) <= 2000),
  status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','accepted','rejected','cancelled','applied','error')),
  decided_at       TEXT,
  applied_at       TEXT,
  applied_entity_type TEXT,
  applied_entity_id   TEXT,
  error_code       TEXT,
  error_message    TEXT,
  expires_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version          INTEGER NOT NULL DEFAULT 1,
  UNIQUE (client_id, idempotency_key),
  CHECK (operation IN ('note.create','task.create','event.create') OR target_id IS NOT NULL)
) STRICT;
CREATE INDEX idx_proposals_status ON ai_proposals (status, created_at DESC);
CREATE INDEX idx_proposals_project ON ai_proposals (project_id, status);

-- ➕ Audit de chaque appel d'outil MCP (rétention 90 jours)
CREATE TABLE mcp_call_log (
  id            TEXT PRIMARY KEY CHECK (length(id) = 36),
  client_id     TEXT REFERENCES mcp_clients(id) ON DELETE SET NULL,
  client_label  TEXT NOT NULL,
  tool          TEXT NOT NULL,
  params_digest TEXT NOT NULL,             -- SHA-256 des paramètres (jamais le contenu des notes)
  params_summary TEXT,                     -- identifiants et filtres, tronqués, sans contenu libre
  result        TEXT NOT NULL CHECK (result IN ('ok','denied','invalid','error','rate_limited')),
  error_code    TEXT,
  duration_ms   INTEGER,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
CREATE INDEX idx_mcp_calls_time ON mcp_call_log (created_at DESC);
```

Statuts de proposition (§10.3) et transitions autorisées :

```
pending ──accepter──▶ accepted ──appliquer──▶ applied
   │                      └──échec──▶ error ──réessayer──▶ accepted
   ├──refuser──▶ rejected
   └──annuler (client, utilisateur, expiration)──▶ cancelled
```

**Cible en corbeille ou purgée** : une proposition `pending` dont la cible part en corbeille reste `pending` mais `staleTarget=true` et son acceptation est refusée (`IN_TRASH`) tant que la cible n'est pas restaurée ; à la **purge** de la cible, la proposition passe `cancelled` (`error_code='TARGET_PURGED'`) et les propositions déjà appliquées liées à l'élément voient leur `payload`/`edited_payload` expurgés.

`accepted` est un état intermédiaire bref (acceptation enregistrée, application en cours ou à relancer) ; dans le cas nominal le passage `pending → accepted → applied` se fait dans **une seule transaction** (`MCP_ARCHITECTURE.md` §6).

### 3.12 Synchronisation Google (§9, §19 `sync_accounts`, `sync_mappings`) — **facultatif, migration `0003_sync` (phase 6)**

> D10 : ces tables **n'existent pas** tant que l'intégration Google n'est pas livrée ; aucun autre module n'y accède (`ARCHITECTURE.md` §6.4). L'application est complète sans elles.

```sql
CREATE TABLE sync_accounts (
  id              TEXT PRIMARY KEY CHECK (length(id) = 36),
  provider        TEXT NOT NULL DEFAULT 'google' CHECK (provider IN ('google')),
  account_email   TEXT NOT NULL,
  scopes          TEXT NOT NULL CHECK (json_valid(scopes)),
  secret_ref      TEXT NOT NULL,           -- NOM de l'entrée dans le coffre de secrets (jamais le jeton lui-même)
  status          TEXT NOT NULL DEFAULT 'connected'
                    CHECK (status IN ('connected','auth_required','revoked','disabled')),
  auto_sync       INTEGER NOT NULL DEFAULT 0 CHECK (auto_sync IN (0,1)),
  auto_sync_interval_min INTEGER NOT NULL DEFAULT 30 CHECK (auto_sync_interval_min BETWEEN 5 AND 1440),
  last_success_at TEXT,
  last_error      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version         INTEGER NOT NULL DEFAULT 1,
  UNIQUE (provider, account_email)
) STRICT;

CREATE TABLE sync_calendars (               -- ➕ v1 : uniquement le calendrier principal, schéma prêt pour plus
  id                 TEXT PRIMARY KEY CHECK (length(id) = 36),
  account_id         TEXT NOT NULL REFERENCES sync_accounts(id) ON DELETE CASCADE,
  remote_calendar_id TEXT NOT NULL,
  name               TEXT NOT NULL,
  access_role        TEXT NOT NULL CHECK (access_role IN ('freeBusyReader','reader','writer','owner')),
  direction          TEXT NOT NULL DEFAULT 'both' CHECK (direction IN ('import','export','both')),
  enabled            INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sync_token         TEXT,                  -- jeton de synchronisation incrémentale Google (opaque)
  last_sync_at       TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version            INTEGER NOT NULL DEFAULT 1,
  UNIQUE (account_id, remote_calendar_id)
) STRICT;

CREATE TABLE sync_mappings (
  id                 TEXT PRIMARY KEY CHECK (length(id) = 36),
  calendar_id        TEXT NOT NULL REFERENCES sync_calendars(id) ON DELETE CASCADE,
  local_event_id     TEXT UNIQUE REFERENCES events(id) ON DELETE SET NULL,   -- NULL = pierre tombale (suppression locale à propager)
  remote_event_id    TEXT NOT NULL,
  remote_etag        TEXT,
  remote_updated_at  TEXT,
  local_hash_synced  TEXT,                  -- empreinte de l'état local au dernier échange réussi
  remote_hash_synced TEXT,                  -- empreinte de l'état distant au dernier échange réussi
  state              TEXT NOT NULL DEFAULT 'synced'
                       CHECK (state IN ('synced','local_changed','remote_changed','conflict','local_deleted','remote_deleted')),
  last_synced_at     TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version            INTEGER NOT NULL DEFAULT 1,
  UNIQUE (calendar_id, remote_event_id)
) STRICT;
CREATE INDEX idx_sync_map_state ON sync_mappings (state) WHERE state <> 'synced';

CREATE TABLE sync_runs (                    -- ➕ « historique des synchronisations » (§9.1)
  id            TEXT PRIMARY KEY CHECK (length(id) = 36),
  account_id    TEXT NOT NULL REFERENCES sync_accounts(id) ON DELETE CASCADE,
  trigger_kind  TEXT NOT NULL CHECK (trigger_kind IN ('manual','auto','startup')),   -- « trigger » est un mot réservé SQLite
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  status        TEXT NOT NULL CHECK (status IN ('running','ok','partial','error','cancelled')),
  pulled        INTEGER NOT NULL DEFAULT 0,
  pushed        INTEGER NOT NULL DEFAULT 0,
  conflicts     INTEGER NOT NULL DEFAULT 0,
  skipped       INTEGER NOT NULL DEFAULT 0,
  error_code    TEXT,
  error_message TEXT
) STRICT;
CREATE INDEX idx_sync_runs_time ON sync_runs (account_id, started_at DESC);

CREATE TABLE sync_conflicts (               -- ➕ « présenter les deux versions » (§9.2)
  id              TEXT PRIMARY KEY CHECK (length(id) = 36),
  mapping_id      TEXT NOT NULL REFERENCES sync_mappings(id) ON DELETE CASCADE,
  run_id          TEXT REFERENCES sync_runs(id) ON DELETE SET NULL,
  detected_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  local_snapshot  TEXT NOT NULL CHECK (json_valid(local_snapshot)),
  remote_snapshot TEXT NOT NULL CHECK (json_valid(remote_snapshot)),
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','kept_local','kept_remote','dismissed')),
  resolved_at     TEXT
) STRICT;
CREATE INDEX idx_sync_conflicts_open ON sync_conflicts (detected_at DESC) WHERE status = 'open';
```

- **Aucun jeton OAuth en base** : seul `secret_ref` (un nom) est stocké ; le jeton chiffré (DPAPI via `safeStorage`) vit dans `config/secrets.bin` (`SECURITY.md` §8).
- **Détection de conflit** : modifié localement (`hash(local) ≠ local_hash_synced`) **et** à distance (`etag ≠ remote_etag`) ⇒ `state='conflict'` + ligne `sync_conflicts` ; **rien n'est écrit** avant le choix de l'utilisateur.
- **Suppression locale d'un événement synchronisé (D07)** : la **mise à la corbeille** passe le mapping à `local_deleted` dans la même transaction (l'événement reste en base, `local_event_id` conservé) ; la prochaine synchronisation propage la suppression à Google puis efface le mapping. *Restaurer* l'événement **avant** cette synchronisation ramène le mapping à `synced` (rien n'est envoyé) ; *après*, l'événement restauré est **recréé** côté Google comme un nouvel événement. À la **purge**, un mapping encore `local_deleted` devient une pierre tombale (`local_event_id` → `NULL`). Un événement `is_read_only` (Google) ne peut pas être mis à la corbeille.
- **Suppression distante** : un événement supprimé dans Google est envoyé à la corbeille locale (`actor_type='sync'`), jamais purgé.
- **Déconnexion du compte** : l'utilisateur choisit (a) garder les événements importés comme événements locaux (`origin='local'`, `is_read_only=0`), ou (b) les supprimer ; les tables `sync_*` du compte disparaissent par cascade.

### 3.13 Recherche plein texte (§12) ➕

```sql
CREATE VIRTUAL TABLE search_index USING fts5(
  title,
  body,
  tags,
  entity_type UNINDEXED,     -- 'project' | 'note' | 'task' | 'event' | 'attachment'
  entity_id   UNINDEXED,
  project_id  UNINDEXED,
  category    UNINDEXED,     -- code de catégorie (notes) ou NULL
  occurred_at UNINDEXED,     -- date de référence pour le filtre par date
  tokenize = "unicode61 remove_diacritics 2",
  prefix   = '2 3 4'
);
```

Voir §7 pour la stratégie d'indexation (pourquoi **pas** de table « contenu externe »). Un élément en corbeille est **retiré** de `search_index` (et réindexé à la restauration).

### 3.14 Corbeille ➕ (D07)

```sql
CREATE TABLE deletion_batches (            -- un lot = une opération « mettre à la corbeille » (racine + dépendants)
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  root_type   TEXT NOT NULL CHECK (root_type IN ('project','note','task','event','attachment')),
  root_id     TEXT NOT NULL CHECK (length(root_id) = 36),          -- polymorphe, sans FK : vérifié par le contrôle d'intégrité (§10)
  root_label  TEXT NOT NULL CHECK (length(root_label) <= 300),     -- nom/titre au moment de la mise à la corbeille
  mode        TEXT NOT NULL CHECK (mode IN ('single','with_content','detach')),
  counts      TEXT NOT NULL CHECK (json_valid(counts)),            -- {"notes":n,"tasks":n,"events":n,"attachments":n}
  total_bytes INTEGER NOT NULL DEFAULT 0 CHECK (total_bytes >= 0), -- poids des pièces jointes du lot
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('user','sync','system')),   -- jamais 'ai' : aucune suppression par MCP (D11)
  deleted_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  request_id  TEXT,
  UNIQUE (root_type, root_id),
  CHECK ((root_type = 'project') = (mode IN ('with_content','detach')))
) STRICT;
CREATE INDEX idx_batches_time ON deletion_batches (deleted_at DESC, id DESC);
```

- Le lot n'existe **que pendant** le séjour en corbeille : supprimé à la restauration comme à la purge. L'historique durable est dans `activity_log` (§3.10).
- Un lot regroupe la racine et ses dépendants **de ce moment** (`deletion_batch_id` identique) ; ce qui était déjà en corbeille dans un autre lot n'est pas absorbé.
- Les triggers `_touch` (§3.1) s'appliquent : mettre à la corbeille ou restaurer incrémente `version`.

---

## 4. Diagramme des relations

```mermaid
erDiagram
  categories ||--o{ projects : "category_id (SET NULL)"
  categories ||--o{ notes : "category_id (SET NULL)"
  projects ||--o{ notes : "project_id (RESTRICT, NULL=À trier)"
  projects ||--o{ tasks : "project_id (RESTRICT)"
  projects ||--o{ events : "project_id (RESTRICT)"
  projects ||--o{ attachments : "project_id (CASCADE)"
  notes ||--o{ note_revisions : "CASCADE"
  notes ||--o{ attachments : "CASCADE"
  notes }o--o{ tasks : "note_task_links (CASCADE) origin|related"
  tasks ||--o{ events : "task_id (SET NULL)"
  tasks ||--o{ attachments : "CASCADE"
  tasks ||--o{ reminders : "CASCADE"
  events ||--o{ attachments : "CASCADE"
  events ||--o{ reminders : "CASCADE"
  tags }o--o{ notes : "note_tags"
  tags }o--o{ tasks : "task_tags"
  tags }o--o{ projects : "project_tags"
  mcp_clients ||--o{ ai_proposals : "client_id (SET NULL)"
  mcp_clients ||--o{ mcp_call_log : "client_id (SET NULL)"
  projects ||--o{ ai_proposals : "project_id (SET NULL)"
  sync_accounts ||--o{ sync_calendars : "CASCADE"
  sync_accounts ||--o{ sync_runs : "CASCADE"
  sync_calendars ||--o{ sync_mappings : "CASCADE"
  events |o--o| sync_mappings : "local_event_id (SET NULL)"
  sync_mappings ||--o{ sync_conflicts : "CASCADE"
  deletion_batches ||--o{ projects : "deletion_batch_id (RESTRICT)"
  deletion_batches ||--o{ notes : "deletion_batch_id (RESTRICT)"
  deletion_batches ||--o{ tasks : "deletion_batch_id (RESTRICT)"
  deletion_batches ||--o{ events : "deletion_batch_id (RESTRICT)"
  deletion_batches ||--o{ attachments : "deletion_batch_id (RESTRICT)"
```

(Les entités `sync_*` n'apparaissent qu'à partir de la phase 6 ; `deletion_batches` est livrée en phase 1.)

`activity_log` et `settings` sont autonomes (pas de clé étrangère, par conception).

**Cardinalités clés** : un projet → 0..n notes/tâches/événements ; une note → 0..1 projet ; une tâche → 0..1 projet, 0..n événements, 0..n notes liées dont **au plus une** « origine » ; un événement → 0..1 tâche, 0..1 mapping Google ; une proposition → 0..1 client, 0..1 projet.

---

## 5. Stratégies de suppression (D07 révisée)

Supprimer se fait **en deux temps**. Les mots sont figés (`ARCHITECTURE.md` C18) : **Mettre à la corbeille** (réversible, confirmation simple, bouton « Annuler » immédiat) → **Restaurer depuis la corbeille** → **Supprimer définitivement** (irréversible, confirmation forte).

### 5.1 Mise à la corbeille (suppression logique)

| Élément | Part en corbeille avec lui (même lot) | Reste en place | Effets |
|---|---|---|---|
| **Projet** — mode `with_content` | Ses notes, tâches, événements et leurs pièces jointes, ses pièces jointes directes (tout ce qui est actif) | Tags et catégories | Lot restaurable **d'un bloc** ; propositions IA `pending` du projet → `staleTarget`. |
| **Projet** — mode `detach` | Le projet seul | Notes → « À trier », tâches et événements → sans projet (`project_id = NULL`) | Liste des identifiants détachés dans `activity_log` ; **la restauration ne rattache pas** automatiquement (hors périmètre v1). |
| **Note** | Ses pièces jointes | Révisions, tags, liens ; **tâches créées depuis la note** | — |
| **Tâche** | Ses pièces jointes | Événements planifiés (`task_id` conservé, lien ignoré), notes liées | Rappels inertes. |
| **Événement** | Ses pièces jointes | Tâche liée | Rappels inertes ; mapping Google `local_deleted` (§3.12). |
| **Pièce jointe** | Elle seule | — | Le blob reste sur disque. |
| **Tag** | *Pas de corbeille* (H10) | — | Suppression avec confirmation + décompte ; jonctions en `CASCADE` ; liste des éléments concernés dans le journal. |
| **Catégorie** | *Pas de corbeille* | Projets/notes liés | Une catégorie utilisateur **s'archive** ; suppression physique seulement si inutilisée ; catégories système intouchables (trigger). |
| **Compte de sync / client MCP** | *Pas de corbeille* | — | Déconnexion / révocation (§3.12, §3.11), `SET NULL` sur les journaux. |

Pendant son séjour en corbeille, un élément est **invisible partout** (listes, recherche, tableau de bord, agenda, export, MCP — §5.4), **non modifiable** (les `UPDATE` des repositories portent `deleted_at IS NULL`) et **ne peut recevoir d'enfant** (triggers `*_parent_not_trashed`).

### 5.2 Restauration

1. `TrashService.restore(batchId, strategy)` en **une transaction** : racine d'abord (`deleted_at = NULL, deletion_batch_id = NULL`), puis dépendants du lot, puis suppression de la ligne `deletion_batches`, puis réindexation (`SearchService.upsert`).
2. **Parent en corbeille** (H9) : restaurer une note/tâche/événement dont le projet est en corbeille est refusé (`IN_TRASH`, garde-fou DB `trg_*_parent_not_trashed`) ; choix offerts : restaurer le projet d'abord, ou `strategy = 'to_inbox'` (`project_id = NULL` pendant la restauration). Une pièce jointe ne peut être restaurée que si son propriétaire est actif.
3. Les rappels restés `pending` dont l'heure est passée sont présentés comme « manqués » au prochain démarrage, jamais déclenchés en rafale.

### 5.3 Suppression définitive (purge)

Seul `TrashService` émet des `DELETE` physiques sur les entités métier. Déclenchée par `trash:purge` (un ou plusieurs lots) ou « Vider la corbeille », **jamais** automatiquement (H8), **jamais** par MCP ou sync.

| Élément purgé | Effet en base | Compléments |
|---|---|---|
| **Projet** | Suppression des lignes de son lot (pièces jointes, notes, tâches, événements), puis du projet. Les éléments **déjà en corbeille dans un autre lot** et rattachés à ce projet passent d'abord à `project_id = NULL` (ils restent en corbeille). Un élément **actif** encore rattaché fait **échouer** la purge (`RESTRICT` : filet de sécurité). | Propositions : `project_id` → `SET NULL`, `pending` → `cancelled` (`TARGET_PURGED`). |
| **Note** | `CASCADE` : révisions, tags, liens, pièces jointes (lignes). | Les tâches créées depuis la note subsistent. |
| **Tâche** | `CASCADE` : liens, tags, rappels, pièces jointes. `events.task_id` → `SET NULL`. | Les événements planifiés restent. |
| **Événement** | `CASCADE` : rappels, pièces jointes. `sync_mappings.local_event_id` → `SET NULL` (pierre tombale si la suppression n'a pas encore été propagée). | — |
| **Pièce jointe** | Suppression de la ligne. | Le **blob** est supprimé **immédiatement après `COMMIT`** si plus aucune ligne ne le référence (dédoublonnage par `sha256`) ; sinon il reste. |

Toujours dans la transaction : `activity_log` (`*.purged`, métadonnées seulement, §3.10), suppression de `deletion_batches`, **expurgation** des `ai_proposals` appliquées liées (`payload` → `{"purged":true}`). Après `COMMIT` : suppression des blobs, `incremental_vacuum`.

**Confirmation forte** (`IPC_CONTRACTS.md` §5.14) : aperçu (décomptes par type, octets) → jeton à usage unique (5 min) → frappe de **`SUPPRIMER`**. Le serveur revalide ; la confirmation de l'interface n'est jamais la seule barrière.

### 5.4 Conséquences sur les autres sous-systèmes

| Sous-système | Comportement vis-à-vis de la corbeille |
|---|---|
| **Recherche (FTS5)** | Retrait à la mise à la corbeille, ré-ajout à la restauration ; le contrôle de cohérence compte uniquement les éléments actifs. |
| **MCP** | Éléments en corbeille **invisibles** (listes, lectures, recherche, `get_activity_history` : seules les entrées dont l'entité est active sont exposées, jamais `*.trashed`/`*.purged`) ; propositions sur une cible en corbeille refusées ; aucun outil de suppression, restauration ni purge. |
| **Export (méthode A) et export complet** | **Excluent** la corbeille. |
| **Sauvegardes** | Une sauvegarde est un instantané de **toute** la base : elle contient la corbeille et, selon sa date, des éléments purgés depuis ; voir `SECURITY.md` §11. |
| **Tableau de bord, Archives, progression** | Ignorent la corbeille ; `ProjectDto.counts` ne compte que l'actif ; un badge « Corbeille » affiche le nombre de lots. |
| **Rappels** | Inertes tant que la cible est en corbeille (jointure sur l'état actif). |
| **Synchronisation Google** | §3.12 (phase 6 seulement). |
| **Pièces jointes / GC** | Les blobs d'éléments en corbeille restent (lignes encore présentes) ; le GC ne touche jamais la corbeille. |
| **Journal d'activité** | Conserve l'historique des opérations après purge (H13). |

## 6. Index et requêtes de référence

### 6.1 Pagination à clé (*keyset*) — aucune pagination par `OFFSET`

```sql
-- Carnet de bord d'un projet, du plus récent au plus ancien, page suivante
SELECT id, title, category_id, status, created_at
FROM notes
WHERE project_id = :projectId AND archived_at IS NULL AND deleted_at IS NULL
  AND (created_at, id) < (:cursorCreatedAt, :cursorId)
ORDER BY created_at DESC, id DESC
LIMIT :pageSize;                          -- utilise idx_notes_project_chrono
```

### 6.2 Vues de tâches (§7.4) — `:today` = date locale du jour

```sql
-- (toutes les requêtes portent deleted_at IS NULL : une tâche en corbeille n'apparaît dans aucune vue)
-- Aujourd'hui
SELECT * FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','in_progress','waiting') AND due_date = :today ORDER BY priority_rank DESC, due_time;
-- Cette semaine (lundi → dimanche)
SELECT * FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','in_progress','waiting') AND due_date BETWEEN :weekStart AND :weekEnd;
-- En retard
SELECT * FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','in_progress','waiting') AND due_date < :today ORDER BY due_date;
-- En attente
SELECT * FROM tasks WHERE deleted_at IS NULL AND status = 'waiting';
-- Sans échéance
SELECT * FROM tasks WHERE deleted_at IS NULL AND status IN ('todo','in_progress','waiting') AND due_date IS NULL;
-- Terminées
SELECT * FROM tasks WHERE deleted_at IS NULL AND status = 'done' ORDER BY completed_at DESC;
```

### 6.3 Agenda — plage visible (§8.1, §8.3)

```sql
SELECT * FROM events
WHERE deleted_at IS NULL
  AND ((all_day = 0 AND start_at < :toUtc   AND end_at   > :fromUtc)
    OR (all_day = 1 AND start_date < :toDate AND end_date > :fromDate))
ORDER BY COALESCE(start_at, start_date || 'T00:00:00.000Z');
```

```sql
-- Tâches non planifiées (§8.3) : ouvertes et sans aucun événement non annulé
SELECT t.* FROM tasks t
WHERE t.deleted_at IS NULL AND t.status IN ('todo','in_progress','waiting')
  AND NOT EXISTS (SELECT 1 FROM events e WHERE e.task_id = t.id AND e.status <> 'cancelled' AND e.deleted_at IS NULL)
ORDER BY t.priority_rank DESC, t.due_date IS NULL, t.due_date;
```

### 6.4 Tableau de bord (§11)

| Bloc | Requête |
|---|---|
| Projets actifs | `deleted_at IS NULL AND status IN ('idea','to_start','in_progress','on_hold','struggling')` ordre `priority_rank DESC, updated_at DESC` |
| Projets en difficulté | `status = 'struggling'` |
| Tâches du jour / en retard / sans date | requêtes §6.2 (limitées à N) |
| Prochaines échéances | tâches ouvertes avec `due_date >= :today` **union** événements à venir, `LIMIT 10` |
| Dernières observations | `notes WHERE deleted_at IS NULL AND kind='observation' ORDER BY created_at DESC LIMIT 10` |
| Activités récentes | `activity_log ORDER BY occurred_at DESC LIMIT 20` (inclut les opérations de corbeille) |

### 6.5 Progression d'un projet

```sql
SELECT COALESCE(p.progress_override,
         CASE WHEN COUNT(t.id) FILTER (WHERE t.status <> 'cancelled') = 0 THEN NULL
              ELSE CAST(100.0 * COUNT(t.id) FILTER (WHERE t.status = 'done')
                        / COUNT(t.id) FILTER (WHERE t.status <> 'cancelled') AS INTEGER) END) AS progress
FROM projects p LEFT JOIN tasks t ON t.project_id = p.id AND t.deleted_at IS NULL
WHERE p.id = :id GROUP BY p.id;
```

### 6.6 Corbeille — requêtes de référence

```sql
-- Page « Archives → Corbeille » (pagination à clé)
SELECT id, root_type, root_id, root_label, mode, counts, total_bytes, deleted_at, actor_type
FROM deletion_batches
WHERE (deleted_at, id) < (:cursorDeletedAt, :cursorId)
ORDER BY deleted_at DESC, id DESC LIMIT :pageSize;

-- Volume de la corbeille (badge et message avant « Vider »)
SELECT COUNT(*) AS batches, COALESCE(SUM(total_bytes),0) AS bytes FROM deletion_batches;

-- Restauration d'un lot de projet (une transaction, dans cet ordre)
UPDATE projects    SET deleted_at = NULL, deletion_batch_id = NULL WHERE id = :rootId AND deletion_batch_id = :batchId;
UPDATE notes       SET deleted_at = NULL, deletion_batch_id = NULL WHERE deletion_batch_id = :batchId;
UPDATE tasks       SET deleted_at = NULL, deletion_batch_id = NULL WHERE deletion_batch_id = :batchId;
UPDATE events      SET deleted_at = NULL, deletion_batch_id = NULL WHERE deletion_batch_id = :batchId;
UPDATE attachments SET deleted_at = NULL, deletion_batch_id = NULL WHERE deletion_batch_id = :batchId;
DELETE FROM deletion_batches WHERE id = :batchId;

-- Purge d'un lot de projet (une transaction)
UPDATE notes SET project_id = NULL WHERE project_id = :rootId AND deleted_at IS NOT NULL AND deletion_batch_id <> :batchId;   -- idem tasks, events
DELETE FROM attachments WHERE deletion_batch_id = :batchId;
DELETE FROM notes       WHERE deletion_batch_id = :batchId;      -- CASCADE : révisions, tags, liens
DELETE FROM tasks       WHERE deletion_batch_id = :batchId;      -- CASCADE : rappels, tags ; events.task_id SET NULL
DELETE FROM events      WHERE deletion_batch_id = :batchId;
DELETE FROM projects    WHERE id = :rootId AND deletion_batch_id = :batchId;
DELETE FROM deletion_batches WHERE id = :batchId;
```

---

## 7. Recherche plein texte (FTS5)

### 7.1 Pourquoi une table FTS autonome

Les tables métier ont des clés `TEXT` : leur `rowid` implicite **peut changer lors d'un `VACUUM`**, ce qui désynchroniserait une table FTS « à contenu externe » (`content=…, content_rowid=rowid`). L'index est donc **autonome** : il contient sa propre copie du texte et référence l'entité par `entity_type` + `entity_id`.

### 7.2 Contenu indexé

| Entité | `title` | `body` | `tags` | `category` | `occurred_at` |
|---|---|---|---|---|---|
| project | nom | description + notes générales | tags du projet | catégorie du projet | `created_at` |
| note | titre | corps Markdown (tel quel) | tags | code catégorie | `created_at` |
| task | titre | description | tags | — | `due_date` ou `created_at` |
| event | titre | description + lieu | — | — | début |
| attachment | nom de fichier | — | — | — | `added_at` |

### 7.3 Maintenance

- **Dans la même transaction** que l'écriture métier, par `SearchService.upsert/remove` appelé depuis chaque service (pas de triggers : les tags et noms de projet composent le document, un trigger par table de jonction serait fragile).
- **Contrôle de cohérence** au démarrage : comptage par `entity_type` entre tables et index ; en cas d'écart, ré-indexation en arrière-plan (`search:reindex`) sans bloquer l'interface.
- **Corbeille** : `TrashService` appelle `SearchService.remove` à la mise à la corbeille et `upsert` à la restauration, dans la même transaction.
- La ré-indexation complète est idempotente ; elle sert aussi après restauration ou migration.

### 7.4 Requête utilisateur sécurisée

La saisie n'est **jamais** passée telle quelle à `MATCH` (syntaxe FTS5 : `AND`, `NEAR`, `"`, `*`, `-`, `:` peuvent provoquer des erreurs ou des requêtes inattendues).

1. Normaliser en NFC, découper sur tout ce qui n'est pas lettre/chiffre Unicode.
2. Chaque terme → `"terme"` (guillemets internes doublés) ; le dernier terme reçoit `*` pour la recherche par préfixe.
3. Jointure par espace (ET implicite). Limite de 12 termes, 64 caractères par terme.
4. Classement `bm25(search_index, 8.0, 1.0, 4.0)` (titre ≫ tags > corps) ; extraits via `snippet()`.
5. Filtres catégorie/date appliqués par jointure sur les tables métier après le `MATCH` (liste de résultats plafonnée à 200 avant filtrage).

```sql
SELECT entity_type, entity_id, project_id,
       snippet(search_index, 1, '<mark>', '</mark>', '…', 12) AS excerpt,
       bm25(search_index, 8.0, 1.0, 4.0) AS score
FROM search_index
WHERE search_index MATCH :q
ORDER BY score
LIMIT 200;
```

(`<mark>` est converti côté renderer en éléments React ; aucun HTML n'est injecté, `SECURITY.md` §7.)

---

## 8. Migrations versionnées (§15)

| Règle | Détail |
|---|---|
| Format | Fichiers `src/main/database/migrations/NNNN_nom.sql`, **embarqués** dans le bundle (jamais lus depuis un chemin utilisateur). |
| Sens | **Avant uniquement.** Pas de migration descendante ; le retour arrière = restauration de la sauvegarde pré-migration. |
| Atomicité | Une transaction par migration ; `schema_migrations` mis à jour dans la même transaction. |
| Intégrité | `checksum` SHA-256 de chaque fichier appliqué ; un fichier modifié après application **bloque le démarrage** (alerte). |
| Sauvegarde | `BackupService` crée un instantané **pré-migration** (conservé, D13) avant toute migration en attente. |
| Reconstruction de table | Procédure SQLite en 12 étapes (`PRAGMA foreign_keys=OFF` → nouvelle table → copie → drop → rename → `foreign_key_check` → `ON`). |
| Protection contre la rétrogradation | Si la base contient une version supérieure à celle de l'application : **refus d'ouvrir**, message explicite (§ARCHITECTURE 12). |
| Miroir | `PRAGMA user_version` = dernière version appliquée (diagnostic externe). |
| Tests | Chaque migration est testée **depuis zéro** et **depuis chaque version précédente** avec des données de test réalistes ; test de reconstruction de l'index FTS. |
| Données initiales | Catégories système (ci-dessous) et paramètres par défaut, insérés par `0001`. |

**Catégories système d'observations (§5.2)**

| `code` | Libellé |
|---|---|
| `progress` | Avancement |
| `problem` | Problème rencontré |
| `decision` | Décision prise |
| `idea` | Idée |
| `test` | Test effectué |
| `result` | Résultat obtenu |
| `important_info` | Information importante |
| `change` | Modification réalisée |
| `other` | Autre |

**Paramètres par défaut** (`settings`, tous validés par Zod) : `ui.theme` (`system`), `ui.fontScale` (`1`), `ui.sidebarWidth` (`260`), `ui.contextPanelOpen` (`true`), `ui.shortcuts` (valeurs par défaut), `notifications.enabled` (`true`), `backup.auto` (`true`), `backup.timeLocal` (`"12:30"`), `backup.retention` (D13), `mcp.enabled` (`false`), `mcp.exposeInbox` (`false`), `mcp.allowInboxProposals` (`true`), `mcp.proposalExpiryDays` (`30`), `sync.google.enabled` (`false`), `attachments.maxBytes` (`104857600`), `app.minimizeToTray` (`false`), `app.launchAtLogin` (`false`).

---

## 9. Volumétrie et performance

Hypothèse d'usage soutenu pendant 10 ans : 100 000 notes (moyenne 2 Ko), 20 000 tâches, 30 000 événements, 20 000 pièces jointes, 400 000 lignes d'`activity_log`.

| Élément | Taille estimée |
|---|---|
| Tables métier | ≈ 300 Mo |
| Index FTS5 | ≈ 120 Mo |
| `activity_log` | ≈ 120 Mo (rétention configurable) |
| **Base totale** | **< 600 Mo** |
| Pièces jointes | hors base (dépend de l'usage) |

La **corbeille** s'ajoute à ces volumes (aucune purge automatique, H8) ; son poids est affiché et fait partie des sauvegardes.

Cibles : requête paginée < 30 ms, recherche FTS p95 < 50 ms, démarrage < 2 s (`ARCHITECTURE.md` §14). Toutes les requêtes de §6 reposent sur des index partiels ; un test de charge (`seed-dev-data`) valide ces chiffres en phase 4.

---

## 10. Intégrité et vérifications

| Vérification | Moment |
|---|---|
| `PRAGMA quick_check` | Démarrage |
| `PRAGMA integrity_check` + `PRAGMA foreign_key_check` | Sur chaque copie de sauvegarde avant publication, avant et après restauration, à la demande dans les paramètres |
| Cohérence index FTS | Démarrage (comptages **des éléments actifs**) ; ré-indexation si écart |
| Cohérence de la corbeille | Démarrage : chaque `deletion_batches` a sa racine (`root_type`/`root_id` existant avec `deletion_batch_id` = lot) ; aucune ligne `deleted_at IS NOT NULL` sans lot ; aucun élément actif sous un parent en corbeille. Écart → rapport et réparation proposée, jamais de purge automatique. |
| Blobs orphelins / manquants | Tâche GC hebdomadaire : blobs non référencés par **aucune** ligne, corbeille comprise (suppression après 7 jours de grâce ; immédiate après une purge), lignes actives dont le fichier est absent (`missing_at`) |
| Comparaison de `sha256` | À l'import, lors de l'ouverture si demandé, et lors de la vérification d'une sauvegarde |
