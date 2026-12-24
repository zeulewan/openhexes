-- Service load is aggregated at the server, separately from optional analytics.
-- No room codes, match IDs, account information, IPs or per-player data.
CREATE TABLE IF NOT EXISTS room_days (
  day TEXT PRIMARY KEY, started INTEGER NOT NULL, completed INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS room_load (
  id INTEGER PRIMARY KEY CHECK(id=1), matches INTEGER NOT NULL, players INTEGER NOT NULL
);
INSERT OR IGNORE INTO room_load VALUES (1,0,0);
-- A different random receipt for each delta makes ambiguous retries safe.
CREATE TABLE IF NOT EXISTS room_receipts (
  receipt TEXT PRIMARY KEY, day TEXT NOT NULL
) WITHOUT ROWID;
CREATE VIEW IF NOT EXISTS online_now AS
  SELECT matches AS active_matches, players AS connected_seats,
    coalesce(started,0) AS starts_today, coalesce(completed,0) AS finishes_today
  FROM room_load LEFT JOIN room_days ON day=date('now');
