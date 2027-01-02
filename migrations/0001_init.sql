-- Aliases and activity logs. Message bodies are never stored.

CREATE TABLE aliases (
  id TEXT PRIMARY KEY,
  local_part TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  destinations TEXT NOT NULL,
  expires_at TEXT,
  max_forwards INTEGER,
  forward_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_aliases_enabled ON aliases (enabled);
CREATE INDEX idx_aliases_deleted ON aliases (deleted_at);

CREATE TABLE activity_logs (
  id TEXT PRIMARY KEY,
  alias_id TEXT,
  alias_address TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX idx_logs_alias_ts ON activity_logs (alias_id, timestamp);
CREATE INDEX idx_logs_ts ON activity_logs (timestamp);
CREATE INDEX idx_logs_action_ts ON activity_logs (action, timestamp);
