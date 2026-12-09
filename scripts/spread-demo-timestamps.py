#!/usr/bin/env python3
"""Used by scripts/screenshots.mjs: spread seeded demo consent timestamps over the last 30 days.

The consent API always stores the trusted server time ("now"), so for README screenshots the demo records
in the throwaway *local* D1 are re-dated here. Never run against a production database.
Usage: spread-demo-timestamps.py <local-d1.sqlite> '<json [[receipt_id, iso_timestamp], ...]>'
"""
import json
import sqlite3
import sys

db, rows = sys.argv[1], json.loads(sys.argv[2])
conn = sqlite3.connect(db)
for receipt_id, ts in rows:
    conn.execute("UPDATE consent_log SET created_at = ?, client_ts = ? WHERE receipt_id = ?", (ts, ts, receipt_id))
conn.commit()
