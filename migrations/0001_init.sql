-- DistrictV Season 2 tracker schema (D1: districtv)
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,              -- slug of the VTuber name
  vtuber TEXT NOT NULL,
  character TEXT,
  x TEXT,                           -- X profile URL
  group_name TEXT,                  -- agency / group
  role TEXT,
  call_sign TEXT,
  reference TEXT,
  staff TEXT,                       -- Moderator / Developer
  avatar TEXT,                      -- /avatars/<slug>.webp (served from KV)
  id_tweet TEXT,
  stream TEXT NOT NULL,             -- JSON {label,url,platform,linkSource}
  alt_stream TEXT,                  -- JSON, second platform
  platforms TEXT,                   -- JSON array
  avatar_source TEXT,               -- JSON {type,url}
  sources TEXT NOT NULL DEFAULT '[]',   -- JSON array
  conflicts TEXT NOT NULL DEFAULT '[]', -- JSON array
  provenance TEXT,                  -- JSON {groupSource,roleSource,characterSource}
  has_tags INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS participants_group ON participants(group_name);
CREATE TABLE IF NOT EXISTS hashtags (
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('art','clip','live','general')),
  tag TEXT NOT NULL,
  pos INTEGER NOT NULL,
  PRIMARY KEY (participant_id, kind, pos)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
