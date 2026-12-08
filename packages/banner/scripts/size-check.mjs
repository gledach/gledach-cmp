import { readFileSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";

const BUDGET_GZIP = 15 * 1024; // 15 KB gzipped hard limit
const file = new URL("../dist/gledach-cmp.js", import.meta.url);
const buf = readFileSync(file);
const gz = gzipSync(buf, { level: 9 }).length;
const br = brotliCompressSync(buf).length;
const kb = (n) => (n / 1024).toFixed(2) + " KB";
console.log(`gledach-cmp.js: raw ${kb(buf.length)}, gzip ${kb(gz)}, brotli ${kb(br)} (budget ${kb(BUDGET_GZIP)} gzip)`);
if (gz > BUDGET_GZIP) {
  console.error(`✖ Size budget exceeded by ${kb(gz - BUDGET_GZIP)}`);
  process.exit(1);
}
console.log("✔ within size budget");
