import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildDeclaration, toHtml, toMarkdown } from "./declaration";
import { scan } from "./scan";

const HELP = `gledach-scan – cookie & tracker scanner (before/after consent)

Usage: gledach-scan <url> [options]

  --max-pages <n>        pages to crawl (sitemap.xml + same-origin links), default 20
  --out <dir>            output directory, default ./scan-report
  --accept-selector <s>  CSS selector of the "accept all" button (default: gledachCMP API, then button text)
  --wait <ms>            settle time per page, default 1500
  --url <path>           additional page to scan (repeatable)
  --stub-third-party     answer third-party requests with 204 (still recorded) – offline/CI
  --fail-on-violation    exit code 2 if anything non-necessary happens before consent
  --quiet                no progress output

Outputs: report.json, declaration.json (dashboard import), declaration.{de,en}.{md,html}
Note: a scan is a technical snapshot, not a legal assessment.`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "max-pages": { type: "string" }, out: { type: "string" }, "accept-selector": { type: "string" }, wait: { type: "string" },
      url: { type: "string", multiple: true }, "stub-third-party": { type: "boolean" }, "fail-on-violation": { type: "boolean" },
      quiet: { type: "boolean" }, help: { type: "boolean", short: "h" },
    },
  });
  const target = positionals[0];
  if (values.help || !target) {
    console.log(HELP);
    process.exit(target ? 0 : 1);
  }
  const out = resolve(values.out || "scan-report");
  const report = await scan({
    url: target,
    maxPages: values["max-pages"] ? Number(values["max-pages"]) : undefined,
    acceptSelector: values["accept-selector"],
    waitMs: values.wait ? Number(values.wait) : undefined,
    extraUrls: values.url,
    stubThirdParty: values["stub-third-party"],
    log: values.quiet ? undefined : (m) => console.error(`  ${m}`),
  });
  if (!report.pages.length) {
    console.error(`No page of ${target} could be loaded – nothing scanned.`);
    process.exit(1);
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(out, "declaration.json"), JSON.stringify(buildDeclaration(report), null, 2));
  for (const lang of ["de", "en"] as const) {
    writeFileSync(join(out, `declaration.${lang}.md`), toMarkdown(report, lang));
    writeFileSync(join(out, `declaration.${lang}.html`), toHtml(report, lang));
  }
  const s = report.summary;
  console.log(`\n${report.site}: ${report.pages.length} pages · ${s.cookies} cookies · ${s.storage} storage keys · ${s.thirdPartyHosts} third-party hosts`);
  for (const v of report.violations) console.log(`  ✖ ${v.message}`);
  for (const w of report.warnings) console.log(`  ⚠ ${w.message}`);
  console.log(`${s.violations} violation(s), ${s.warnings} warning(s) → ${out}`);
  if (values["fail-on-violation"] && s.violations > 0) process.exit(2);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
