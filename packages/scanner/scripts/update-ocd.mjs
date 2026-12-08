// Downloads the Open Cookie Database (Apache-2.0, https://github.com/jkwakman/Open-Cookie-Database)
// and converts it into the compact data/ocd.json bundled with the scanner.
import { writeFileSync } from "node:fs";

const SRC = "https://raw.githubusercontent.com/jkwakman/Open-Cookie-Database/master/open-cookie-database.csv";
const text = process.argv[2] ? (await import("node:fs")).readFileSync(process.argv[2], "utf8") : await (await fetch(SRC)).text();

function parseCsv(s) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.length > 1);
}

const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
const idx = (n) => header.indexOf(n);
const cols = ["Platform", "Category", "Cookie / Data Key name", "Domain", "Description", "Retention period", "Data Controller", "User Privacy & GDPR Rights Portals", "Wildcard match"].map(idx);
if (cols.some((i) => i < 0)) throw new Error("Unexpected CSV header: " + header.join("|"));
const entries = rows.map((r) => cols.map((i) => (r[i] || "").trim())).filter((e) => e[2]);
const out = { source: SRC, license: "Apache-2.0", retrieved: new Date().toISOString().slice(0, 10), fields: ["platform", "category", "name", "domain", "description", "retention", "controller", "privacyUrl", "wildcard"], entries };
writeFileSync(new URL("../data/ocd.json", import.meta.url), JSON.stringify(out));
console.log(`data/ocd.json: ${entries.length} entries`);
