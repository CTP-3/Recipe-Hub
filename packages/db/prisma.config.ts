// Prisma CLI configuration (used by `pnpm prisma:generate`): where the schema
// and migrations live and which database to talk to.

import { defineConfig } from "prisma/config";
// Kept here rather than imported from src/client: that file needs the
// generated client, which does not exist until this config has run.
const LOCAL_DEV_URL = "postgresql://postgres:postgres@127.0.0.1:5433/postgres";

const url = process.env.DATABASE_URL ?? LOCAL_DEV_URL;
process.env.DATABASE_URL = url;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url,
  },
});
