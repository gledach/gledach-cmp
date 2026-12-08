import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
      return {
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // Synthetic test values only – real secrets live in `wrangler secret`.
          bindings: { CONSENT_PEPPER: "test-pepper-not-a-secret", ADMIN_TOKEN: "test-admin-token", TEST_MIGRATIONS: migrations },
        },
      };
    }),
  ],
  test: { setupFiles: ["./test/apply-migrations.ts"], include: ["test/**/*.test.ts"] },
});
