# Third-party data

`ocd.json` is derived from the **Open Cookie Database** by Jack Kwakman and contributors
(https://github.com/jkwakman/Open-Cookie-Database), licensed under the Apache License 2.0 (see `OCD-LICENSE`).
Modification: the CSV is converted to a compact JSON array format by `scripts/update-ocd.mjs`; content is unchanged.

`hosts.ts` (in `src/`) is gledach's own curated list and is not derived from DuckDuckGo Tracker Radar or
Disconnect (those are licensed CC BY-NC-SA, i.e. non-commercial, and are deliberately not used).
