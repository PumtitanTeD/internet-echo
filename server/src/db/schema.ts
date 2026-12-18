export const SCHEMA_V1 = `
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE users (
  id                   INTEGER PRIMARY KEY,
  username             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash        TEXT NOT NULL,
  role                 TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  status               TEXT NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active','suspended','banned')),
  suspended_until      TEXT,
  last_edit_at         TEXT,
  last_login_at        TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL
);

CREATE TABLE sessions (
  id           INTEGER PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE seasons (
  id                INTEGER PRIMARY KEY,
  status            TEXT NOT NULL CHECK (status IN ('active','closed')),
  starting_sentence TEXT NOT NULL,
  duration_seconds  INTEGER NOT NULL,
  starts_at         TEXT NOT NULL,
  ends_at           TEXT NOT NULL,
  closed_at         TEXT,
  created_by        INTEGER REFERENCES users(id),
  created_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX one_active_season ON seasons(status) WHERE status = 'active';

CREATE TABLE echo_state (
  season_id  INTEGER PRIMARY KEY REFERENCES seasons(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  words      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
);

CREATE TABLE revisions (
  id             INTEGER PRIMARY KEY,
  season_id      INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  version        INTEGER NOT NULL,
  actor_id       INTEGER REFERENCES users(id),
  actor_username TEXT NOT NULL,
  operation      TEXT NOT NULL CHECK (operation IN
                   ('create','replace','insert','delete','revert','admin_edit')),
  position       INTEGER,
  old_word       TEXT,
  new_word       TEXT,
  old_words      TEXT,
  new_words      TEXT NOT NULL,
  note           TEXT,
  created_at     TEXT NOT NULL,
  UNIQUE (season_id, version)
);
CREATE INDEX revisions_season_version_idx ON revisions(season_id, version DESC);

CREATE TABLE reports (
  id              INTEGER PRIMARY KEY,
  revision_id     INTEGER NOT NULL REFERENCES revisions(id),
  reporter_id     INTEGER NOT NULL REFERENCES users(id),
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open','resolved','dismissed')),
  created_at      TEXT NOT NULL,
  resolved_at     TEXT,
  resolved_by     INTEGER REFERENCES users(id),
  resolution_note TEXT
);
CREATE UNIQUE INDEX one_open_report_per_user_revision
  ON reports(reporter_id, revision_id) WHERE status = 'open';
CREATE INDEX reports_status_idx ON reports(status, created_at);

CREATE TABLE moderation_actions (
  id             INTEGER PRIMARY KEY,
  target_user_id INTEGER NOT NULL REFERENCES users(id),
  actor_id       INTEGER NOT NULL REFERENCES users(id),
  action         TEXT NOT NULL CHECK (action IN ('suspend','ban','lift')),
  reason         TEXT NOT NULL,
  expires_at     TEXT,
  created_at     TEXT NOT NULL
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  actor_id    INTEGER REFERENCES users(id),
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  details     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX audit_created_idx ON audit_log(created_at DESC);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id)
);
`;

export const MIGRATIONS: readonly string[] = [SCHEMA_V1];
