-- Stream history for the timeline: one row per broadcast (YouTube via Holodex; Twitch later).
-- No FK to participants: db-sync rewrites participants on every sync and must not cascade into history.
CREATE TABLE IF NOT EXISTS streams (
  video_id TEXT PRIMARY KEY,        -- YouTube video id / Twitch stream id
  participant_id TEXT NOT NULL,     -- participants.id slug
  platform TEXT NOT NULL,           -- 'YouTube' | 'Twitch'
  title TEXT,
  url TEXT,
  start_at TEXT,                    -- ISO, actual start
  end_at TEXT,                      -- ISO, actual end; NULL while live
  duration_s INTEGER,
  peak_viewers INTEGER,             -- max concurrent seen by the 5-min poller
  status TEXT NOT NULL,             -- 'live' | 'ended'
  source TEXT,                      -- 'poll' | 'reconcile' | 'backfill'
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS streams_start ON streams(start_at);
CREATE INDEX IF NOT EXISTS streams_pid ON streams(participant_id);
