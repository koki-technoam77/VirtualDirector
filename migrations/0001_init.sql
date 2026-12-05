CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('researching','needs_description','proposed','failed')),
  step TEXT,
  error TEXT,
  industry TEXT,
  site_profile_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  json TEXT NOT NULL,
  chosen INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE rubrics (
  industry TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE benchmark_videos (
  video_id TEXT PRIMARY KEY,
  industry TEXT NOT NULL,
  json TEXT NOT NULL
);

CREATE TABLE takes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  number INTEGER NOT NULL,
  source_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('uploaded','processing','done','failed')),
  step TEXT,
  error TEXT,
  transcript_json TEXT,
  silences_json TEXT,
  gemini_uri TEXT,
  gemini_expires_at TEXT,
  reshoot_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE clips (
  id TEXT PRIMARY KEY,
  take_id TEXT NOT NULL REFERENCES takes(id),
  slot INTEGER NOT NULL,
  topic TEXT,
  window_start REAL,
  window_end REAL,
  status TEXT NOT NULL CHECK (status IN ('processing','done','failed')),
  error TEXT
);

CREATE TABLE clip_versions (
  id TEXT PRIMARY KEY,
  clip_id TEXT NOT NULL REFERENCES clips(id),
  version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('normal','control')),
  recipe_json TEXT,
  r2_key TEXT,
  evaluation_json TEXT,
  pairwise_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('first','adopted','not_improved')),
  change_note TEXT
);

CREATE TABLE playbook_rules (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL CHECK (target IN ('edit','script')),
  text TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
