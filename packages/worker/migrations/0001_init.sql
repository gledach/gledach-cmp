-- gledach CMP – initial schema.
-- The D1 database MUST be created with EU jurisdiction (cannot be changed later):
--   wrangler d1 create gledach-cmp --jurisdiction eu
-- Data minimisation: no raw IP addresses, no full user agents, consent IDs are stored only as
-- HMAC-SHA256(CONSENT_PEPPER, site_id || ':' || consent_id).

CREATE TABLE IF NOT EXISTS sites (
  id               TEXT PRIMARY KEY,                      -- e.g. "gledach-de"
  name             TEXT NOT NULL,
  allowed_origins  TEXT NOT NULL DEFAULT '[]',            -- JSON array of exact origins
  config_json      TEXT NOT NULL DEFAULT '{}',            -- public banner config (never secrets)
  config_version   TEXT NOT NULL,
  policy_version   TEXT NOT NULL,
  ip_mode          TEXT NOT NULL DEFAULT 'none' CHECK (ip_mode IN ('none', 'truncated', 'hashed')),
  retention_days   INTEGER NOT NULL DEFAULT 1095,         -- 3 years (German regular limitation period, §195 BGB)
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS consent_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id      TEXT NOT NULL UNIQUE,                   -- random UUID returned to the client
  site_id         TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  consent_key     TEXT NOT NULL,                          -- HMAC of the pseudonymous consent ID
  created_at      TEXT NOT NULL,                          -- trusted server timestamp (UTC)
  client_ts       TEXT,                                   -- timestamp reported by the browser
  banner_version  TEXT NOT NULL,
  config_version  TEXT NOT NULL,
  policy_version  TEXT NOT NULL,
  method          TEXT NOT NULL CHECK (method IN ('accept_all', 'reject_all', 'custom', 'embed', 'withdraw')),
  choices         TEXT NOT NULL,                          -- JSON {necessary,preferences,statistics,marketing}
  services        TEXT NOT NULL DEFAULT '{}',             -- JSON per-embed grants
  gpc             INTEGER NOT NULL DEFAULT 0 CHECK (gpc IN (0, 1)),
  ua_family       TEXT,                                   -- coarse: chrome|firefox|safari|edge|opera|bot|other
  ip              TEXT                                    -- NULL by default; /24 or /48 or daily-salted hash if enabled
);

CREATE INDEX IF NOT EXISTS idx_consent_lookup ON consent_log (site_id, consent_key, created_at);
CREATE INDEX IF NOT EXISTS idx_consent_created ON consent_log (site_id, created_at);
