import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3005",
    channel: "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run start --workspace=@mandate/web -- -p 3005 -H 127.0.0.1",
    url: "http://127.0.0.1:3005/api/v1/health",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
