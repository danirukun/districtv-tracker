-- Stream channel IDs used for live status (YouTube via Holodex now; Twitch later)
CREATE TABLE IF NOT EXISTS channels (
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,           -- 'YouTube' | 'Twitch'
  channel_id TEXT NOT NULL,         -- YouTube UC... id / Twitch login
  via TEXT,                         -- how it was resolved
  PRIMARY KEY (participant_id, platform)
);
