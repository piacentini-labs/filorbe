-- 0002_folders : dossiers de projets (un seul niveau). Supprimer un dossier ne supprime JAMAIS un projet (ON DELETE SET NULL).
CREATE TABLE folders (
  id          TEXT PRIMARY KEY CHECK (length(id) = 36),
  name        TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  collapsed   INTEGER NOT NULL DEFAULT 0 CHECK (collapsed IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  version     INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE UNIQUE INDEX ux_folders_name ON folders (name COLLATE NOCASE);
CREATE INDEX idx_folders_order ON folders (sort_order);

ALTER TABLE projects ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
CREATE INDEX idx_projects_folder ON projects (folder_id);

CREATE TRIGGER trg_folders_touch AFTER UPDATE ON folders WHEN NEW.version = OLD.version BEGIN UPDATE folders SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;
CREATE TRIGGER trg_folders_created_immutable BEFORE UPDATE OF created_at ON folders WHEN NEW.created_at <> OLD.created_at BEGIN SELECT RAISE(ABORT,'created_at is immutable'); END;
