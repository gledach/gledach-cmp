// Generates migrations/0002_auth.sql from the Better Auth config (run: node scripts/gen-auth-schema.mjs).
import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "../src/auth-config";

const db = new DatabaseSync(":memory:");
const opts = { ...authOptions({ DB: db as never, BETTER_AUTH_SECRET: "x".repeat(32), BETTER_AUTH_URL: "http://localhost" }), database: db };
const { compileMigrations } = await getMigrations(opts as never);
process.stdout.write(await compileMigrations());
