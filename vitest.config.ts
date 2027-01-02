import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(path.join(root, "migrations"));
      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          compatibilityDate: "2026-08-22",
          bindings: {
            TEST_MIGRATIONS: migrations,
            DESTINATIONS: "inbox@example.com,other@example.com",
            DEFAULT_DESTINATION: "inbox@example.com",
            ALIAS_DOMAIN: "alias.example.com",
            UNKNOWN_ADDRESS_ACTION: "reject",
            REJECT_REASON: "Address not found",
            WILDCARD_MODE: "false",
            LOG_RETENTION_DAYS: "30",
            CF_ACCESS_TEAM_DOMAIN: "https://mask-test.cloudflareaccess.com",
            CF_ACCESS_AUD: "test-aud",
            ADMIN_EMAILS: "",
            DEV_BYPASS_AUTH: "true",
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
