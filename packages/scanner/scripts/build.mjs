import { build } from "esbuild";
const common = { bundle: true, platform: "node", format: "esm", target: "node20", packages: "external", logLevel: "warning" };
await build({ ...common, entryPoints: [new URL("../src/cli.ts", import.meta.url).pathname], outfile: new URL("../dist/cli.js", import.meta.url).pathname });
await build({ ...common, entryPoints: [new URL("../src/index.ts", import.meta.url).pathname], outfile: new URL("../dist/index.js", import.meta.url).pathname });
console.log("scanner → dist/cli.js, dist/index.js");
