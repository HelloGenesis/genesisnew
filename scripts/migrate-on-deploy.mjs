/**
 * DATABASE CHANGES GO OUT WITH THE DEPLOY (Genesis, 14 Oct 2026). On a
 * PRODUCTION build on Vercel only, apply any pending migrations
 * (prisma/migrations) before the app is built, so the code never goes live
 * ahead of the tables it needs. A failure stops the build: the live site keeps
 * running the previous deploy. Local builds skip it, and so do previews unless
 * MIGRATE_ON_PREVIEW=1 (22 Dec 2026). Set that ONLY when the Preview
 * environment has its own database (a Neon branch), never the live one.
 */
import { execSync } from "node:child_process";

const preview = process.env.VERCEL_ENV === "preview" && process.env.MIGRATE_ON_PREVIEW === "1";

if (process.env.VERCEL_ENV !== "production" && !preview) {
  console.log("[migrate-on-deploy] not a production deploy (or a preview with its own database); skipping migrations");
} else if (!process.env.DIRECT_DATABASE_URL && !process.env.DATABASE_URL) {
  console.log("[migrate-on-deploy] no database configured; skipping migrations");
} else {
  console.log("[migrate-on-deploy] applying pending migrations");
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, NODE_ENV: "production" } });
}
