CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL,
  flag TEXT,
  color TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY,
  player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS saved_maps (
  player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tiles TEXT NOT NULL,
  PRIMARY KEY(player, name)
);
CREATE TABLE IF NOT EXISTS results (
  player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  match TEXT NOT NULL,
  score INTEGER NOT NULL,
  won INTEGER NOT NULL,
  PRIMARY KEY(player,match)
);
CREATE TABLE IF NOT EXISTS match_stats (
  player INTEGER NOT NULL,
  match TEXT NOT NULL,
  road INTEGER NOT NULL,
  gained INTEGER NOT NULL,
  knights INTEGER NOT NULL,
  PRIMARY KEY(player,match),
  FOREIGN KEY(player,match) REFERENCES results(player,match) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS support_requests (
  reference TEXT PRIMARY KEY NOT NULL CHECK(length(reference) = 32),
  topic TEXT NOT NULL CHECK(topic IN ('help','report','privacy')),
  email TEXT CHECK(email IS NULL OR length(email) BETWEEN 3 AND 254),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 10 AND 2000),
  created_at INTEGER NOT NULL
) WITHOUT ROWID;
