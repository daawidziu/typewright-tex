import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          // Node 24 needs this flag, so that a WebAssembly program can wait for
          // a file.
          execArgv: ["--experimental-wasm-jspi"],
          include: ["tests/*.test.ts"],
          name: "node",
          testTimeout: 30_000,
        },
      },
      {
        test: {
          browser: {
            enabled: true,
            headless: true,
            instances: [
              { browser: "chromium" },
              { browser: "firefox" },
              { browser: "webkit" },
            ],
            provider: playwright(),
            screenshotFailures: false,
          },
          globalSetup: "tests/browser/store-server.ts",
          include: ["tests/browser/*.test.ts"],
          name: "browser",
          testTimeout: 60_000,
        },
      },
    ],
  },
});
