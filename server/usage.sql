-- Separate database. Each contribution increments existing totals. No event,
-- profile, session, device, room or match table, even for deduplication.
CREATE TABLE IF NOT EXISTS games (
  day TEXT NOT NULL,
  facet TEXT NOT NULL,
  category TEXT NOT NULL,
  starts INTEGER NOT NULL,
  finishes INTEGER NOT NULL,
  timed INTEGER NOT NULL,
  minutes INTEGER NOT NULL,
  PRIMARY KEY(day, facet, category)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS audience (
  day TEXT NOT NULL PRIMARY KEY,
  devices INTEGER NOT NULL,
  returning_devices INTEGER NOT NULL,
  first_this_week INTEGER NOT NULL,
  first_this_month INTEGER NOT NULL
) WITHOUT ROWID;

-- Only two slots, each a two-minute UTC window. A quiet slot reads as zero.
CREATE TABLE IF NOT EXISTS activity (
  slot INTEGER PRIMARY KEY CHECK(slot IN (0,1)),
  window INTEGER NOT NULL,
  devices INTEGER NOT NULL,
  online_hosts INTEGER NOT NULL,
  local_games INTEGER NOT NULL
);

CREATE VIEW IF NOT EXISTS playing_now AS
  WITH windows AS (SELECT unixepoch()/120 AS n UNION ALL SELECT unixepoch()/120-1)
  SELECT datetime(n*120,'unixepoch') AS window_start_utc, n = unixepoch()/120 AS partial,
    coalesce(devices,0) AS devices, coalesce(online_hosts,0) AS online_games,
    coalesce(local_games,0) AS local_games
  FROM windows LEFT JOIN activity ON n = activity.window ORDER BY n DESC;

CREATE VIEW IF NOT EXISTS daily_usage AS
  WITH days AS (SELECT day FROM games UNION SELECT day FROM audience UNION SELECT date('now'))
  SELECT day, coalesce(starts,0) AS starts, coalesce(finishes,0) AS finishes,
    round(1.0*minutes/nullif(timed,0),1) AS avg_minutes,
    coalesce(devices,0) AS devices, coalesce(returning_devices,0) AS returning_devices
  FROM days LEFT JOIN (SELECT * FROM games WHERE facet='all') USING(day)
    LEFT JOIN audience USING(day) ORDER BY day DESC;

CREATE VIEW IF NOT EXISTS usage_summary AS
  SELECT d.*, coalesce((SELECT sum(first_this_week) FROM audience
    WHERE day >= date('now','weekday 0','-6 days')),0) AS devices_this_week,
    coalesce((SELECT sum(first_this_month) FROM audience
    WHERE day >= date('now','start of month')),0) AS devices_this_month
  FROM daily_usage d WHERE day=date('now');
