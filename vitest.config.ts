import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts", "server/tests/**/*.test.ts"],
    // Run each test file in its own forked process. This eliminates the
    // Passport singleton contention that caused db-routes.test.ts to flake
    // when the mock-passport suites ran in the same worker pool and overwrote
    // the global passport strategy mid-test.
    pool: "forks",
    // Integration tests register an Express app + Passport on every call,
    // and CI load occasionally pushes single-test wallclock past the
    // default 5s (most often on routes-coverage's billing/db-error path).
    // Bump the per-test timeout to 15s to keep the suite stable without
    // weakening any assertions.
    testTimeout: 15000,
    coverage: {
      provider: "v8",
      reporter: ["text", "text-summary", "json", "json-summary", "html", "lcov"],
      reportsDirectory: "./coverage",
      include: ["server/**/*.ts", "shared/**/*.ts"],
      exclude: ["server/index.ts", "server/vite.ts", "server/seed.ts", "server/demo-seed.ts"],
      reportOnFailure: true,
      all: true,
      thresholds: {
        // Project target per Task #36 is 80% statements/branches/functions/lines
        // across server/** and shared/**. We ratchet the aggregate thresholds
        // upward as coverage climbs so regressions fail the build, while still
        // making forward progress possible without one giant change.
        //
        // Ratchet history:
        //   - Task #48: 30%/32%/30%/33% (statements/lines/branches/functions)
        //               raised to 49%/53%/34%/53% by adding unit tests for
        //               email, static, pdf-parse-compat, stripeClient,
        //               pdf-analyzer, webhookHandlers, and storage.
        //   - Task #55: raised to 70%/74%/58%/78% by adding tests for
        //               server/auth.ts, server/ghg-report-generator.ts,
        //               server/routes.ts (integration), and the remaining
        //               insert schemas in shared/schema.ts.
        //   - Task #61: raised to 84%/89%/72%/89% by completing branch
        //               coverage on server/ghg-report-generator.ts (formatter
        //               kt branch + logo extension paths) and adding ~50
        //               new integration tests covering DOCX report
        //               generation, PDF import (success / fallback / 422 /
        //               503 / mime filter), documents create+delete,
        //               billing plans + subscription details (db.execute
        //               mocked), reduction-targets, login / demo /
        //               invitation registration / password reset, and
        //               broader 401 gating coverage in routes.ts.
        //
        // When you raise coverage further, raise these numbers in the same
        // commit so future regressions fail loudly.
        perFile: false,
        statements: 84,
        branches: 72,
        functions: 89,
        lines: 89,
      },
    },
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "client/src"),
    },
  },
});
