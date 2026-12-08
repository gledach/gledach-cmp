import { build } from "esbuild";
import { cpSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";

// Output is served by the Worker (static assets) at /admin/.
const out = new URL("../../worker/public/admin/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const common = { bundle: true, minify: true, format: "iife", target: ["es2020"], jsx: "automatic", jsxImportSource: "preact", legalComments: "none", logLevel: "warning" };
await build({ ...common, entryPoints: [new URL("../src/app.tsx", import.meta.url).pathname], outfile: out + "app.js" });
await build({ ...common, entryPoints: [new URL("../src/preview.ts", import.meta.url).pathname], outfile: out + "preview.js" });
cpSync(new URL("../static/", import.meta.url).pathname, out, { recursive: true });
const gz = gzipSync(readFileSync(out + "app.js")).length;
console.log(`dashboard → packages/worker/public/admin (app.js ${(gz / 1024).toFixed(1)} KB gzip)`);
