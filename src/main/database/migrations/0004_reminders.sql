-- 0004_reminders : mémoire des rappels déjà notifiés (évite tout doublon, y compris après redémarrage).
CREATE TABLE reminder_log (
  key         TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 200),
  notified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
