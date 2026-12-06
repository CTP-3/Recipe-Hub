// Vitest configuration for the repo-level tests in tests/. `pnpm test` runs
// these, plus each package's own tests through Turborepo.

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const webModule = (name: string) =>
  fileURLToPath(new URL(`./apps/web/node_modules/${name}`, import.meta.url));

export default defineConfig({
  // React and Next are installed for apps/web only; tests borrow them.
  resolve: { alias: { "react-dom": webModule("react-dom"), react: webModule("react"), next: webModule("next") } },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    // Never let a test reach the local development database.
    env: { PGLITE_DATA_DIR: "memory://" },
  },
});
