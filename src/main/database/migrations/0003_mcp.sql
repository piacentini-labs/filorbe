-- 0003_mcp : clients MCP, propositions IA, journal des appels (docs/DATABASE.md §3.11).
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

CREATE TRIGGER trg_ai_proposals_touch AFTER UPDATE ON ai_proposals WHEN NEW.version = OLD.version BEGIN UPDATE ai_proposals SET version = OLD.version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = NEW.id; END;
