import { build } from "esbuild";
import { readFileSync, mkdirSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
mkdirSync(new URL("../dist", import.meta.url), { recursive: true });

await build({
  entryPoints: [new URL("../src/entry.ts", import.meta.url).pathname],
  outfile: new URL("../dist/gledach-cmp.js", import.meta.url).pathname,
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2019"],
  legalComments: "none",
  define: { __VERSION__: JSON.stringify(pkg.version) },
  banner: { js: `/*! gledach CMP v${pkg.version} | (c) gledach */` },
  logLevel: "info",
});
