-- Phase 2: admin dashboard – organization scoping, drafts, published config versions, audit trail, scan reports.

-- Sites belong to a Better Auth organization (tenant). NULL = legacy/unassigned (invisible in the dashboard).
ALTER TABLE sites ADD COLUMN organization_id TEXT REFERENCES organization(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_sites_org ON sites (organization_id);

-- Draft config edited in the dashboard; `config_json` stays the *published* config served to banners.
ALTER TABLE sites ADD COLUMN draft_json TEXT;
ALTER TABLE sites ADD COLUMN published_at TEXT;
ALTER TABLE sites ADD COLUMN published_by TEXT;

-- Immutable snapshot of every published config. Proof of consent references (site_id, config_version)
-- so you can show exactly which texts/services a visitor saw when consenting.
CREATE TABLE IF NOT EXISTS config_versions (
  site_id         TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  config_version  TEXT NOT NULL,
  policy_version  TEXT NOT NULL,
  config_json     TEXT NOT NULL,
  reconsent       INTEGER NOT NULL DEFAULT 0 CHECK (reconsent IN (0, 1)),
  note            TEXT,
  published_at    TEXT NOT NULL,
  published_by    TEXT NOT NULL,
  PRIMARY KEY (site_id, config_version)
);

-- Who changed what (admin identity = Cloudflare Access email or "dev-token").
CREATE TABLE IF NOT EXISTS audit_log (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  at       TEXT NOT NULL,
  actor    TEXT NOT NULL,
  action   TEXT NOT NULL,
  site_id  TEXT,
  detail   TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_site ON audit_log (site_id, at);

-- Cookie scanner reports imported via the dashboard (no personal data: cookie names, hosts, categories).
CREATE TABLE IF NOT EXISTS scan_reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id     TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  report_json TEXT NOT NULL
);

-- Backfill snapshots for sites created in phase 1.
INSERT OR IGNORE INTO config_versions (site_id, config_version, policy_version, config_json, reconsent, note, published_at, published_by)
SELECT id, config_version, policy_version, config_json, 0, 'initial', created_at, 'migration' FROM sites;
UPDATE sites SET draft_json = config_json WHERE draft_json IS NULL;

-- Local development / tests only (MAIL_TRANSPORT=dev-outbox). Stays empty in production.
CREATE TABLE IF NOT EXISTS dev_outbox (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  at        TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject   TEXT NOT NULL,
  kind      TEXT NOT NULL,
  body      TEXT NOT NULL,
  url       TEXT
);
