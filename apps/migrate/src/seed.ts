// Seed script, run via `pnpm db:seed`. It currently inserts nothing: users
// come from Google sign-in and recipes from the app itself. Add starter rows
// here if a demo database is ever needed; keep it safe to re-run.

import { prisma } from "@project/db";

// Insert starter rows here.
async function main() {
  console.log("seed: no data model yet — nothing to do");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});