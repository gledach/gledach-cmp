// Copy the built banner into Workers static assets under a versioned path.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";

const bannerDir = new URL("../../banner/", import.meta.url);
const src = new URL("dist/gledach-cmp.js", bannerDir);
if (!existsSync(src)) {
  console.error("Banner not built – run `pnpm --filter @gledach/cmp-banner build` first.");
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(new URL("package.json", bannerDir), "utf8"));
for (const v of [version, "latest"]) {
  const dir = new URL(`../public/v1/banner/${v}/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  copyFileSync(src, new URL("gledach-cmp.js", dir));
}
console.log(`banner ${version} copied to public/v1/banner/{${version},latest}/`);
