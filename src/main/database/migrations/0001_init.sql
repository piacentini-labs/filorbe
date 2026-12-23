-- 0001_init : généré depuis docs/DATABASE.md v1.1 (cœur : §3.1–3.10, §3.13, §3.14). Ne pas modifier à la main.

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

CREATE TRIGGER trg_categories_touch AFTER UPDATE ON categories WHEN NEW.version = OLD.version BEGIN UPDATE categories SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_categories_created_immutable BEFORE UPDATE OF created_at ON categories WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;

CREATE TRIGGER trg_notes_touch AFTER UPDATE ON notes WHEN NEW.version = OLD.version BEGIN UPDATE notes SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_notes_created_immutable BEFORE UPDATE OF created_at ON notes WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;

CREATE TRIGGER trg_tasks_touch AFTER UPDATE ON tasks WHEN NEW.version = OLD.version BEGIN UPDATE tasks SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_tasks_created_immutable BEFORE UPDATE OF created_at ON tasks WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;

CREATE TRIGGER trg_events_touch AFTER UPDATE ON events WHEN NEW.version = OLD.version BEGIN UPDATE events SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_events_created_immutable BEFORE UPDATE OF created_at ON events WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;

CREATE TRIGGER trg_tags_touch AFTER UPDATE ON tags WHEN NEW.version = OLD.version BEGIN UPDATE tags SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;

CREATE TRIGGER trg_tags_created_immutable BEFORE UPDATE OF created_at ON tags WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;

CREATE TRIGGER trg_tasks_parent_not_trashed BEFORE UPDATE OF deleted_at, project_id ON tasks WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL BEGIN SELECT RAISE(ABORT,'parent project is in trash'); END;

CREATE TRIGGER trg_tasks_parent_not_trashed_ins BEFORE INSERT ON tasks WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL BEGIN SELECT RAISE(ABORT,'parent project is in trash'); END;

CREATE TRIGGER trg_events_parent_not_trashed BEFORE UPDATE OF deleted_at, project_id ON events WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL BEGIN SELECT RAISE(ABORT,'parent project is in trash'); END;

CREATE TRIGGER trg_events_parent_not_trashed_ins BEFORE INSERT ON events WHEN NEW.deleted_at IS NULL AND NEW.project_id IS NOT NULL AND (SELECT deleted_at FROM projects WHERE id = NEW.project_id) IS NOT NULL BEGIN SELECT RAISE(ABORT,'parent project is in trash'); END;

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000100', 'note', 'progress', 'Avancement', 0, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000101', 'note', 'problem', 'Problème rencontré', 1, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000102', 'note', 'decision', 'Décision prise', 2, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000103', 'note', 'idea', 'Idée', 3, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000104', 'note', 'test', 'Test effectué', 4, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000105', 'note', 'result', 'Résultat obtenu', 5, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000106', 'note', 'important_info', 'Information importante', 6, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000107', 'note', 'change', 'Modification réalisée', 7, 1);

INSERT INTO categories (id, scope, code, label, position, is_system) VALUES ('00000000-0000-7000-8000-000000000108', 'note', 'other', 'Autre', 8, 1);
