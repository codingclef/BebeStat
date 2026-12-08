import { defineConfig } from "@playwright/test";

const syncSmoke = (process.env.BEBESTAT_E2E_SYNC ?? process.env.HARUWA_E2E_SYNC) === "1";
const syncEnvironment = "NEXT_PUBLIC_SUPABASE_URL=https://weekly-sync.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=weekly-sync-fixture BEBESTAT_AI_FEATURE_ENABLED=true BEBESTAT_AI_PROVIDER=mock BEBESTAT_AI_NEW_TURNS_ENABLED=false";
const supabaseSpecs = ["**/weekly-pattern-sync.e2e.ts", "**/login-layout.e2e.ts"];

export default defineConfig({
  testDir: "./e2e",
  testMatch: syncSmoke ? supabaseSpecs : "**/*.e2e.ts",
  testIgnore: syncSmoke ? [] : supabaseSpecs,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:3000",
    locale: "ko-KR",
    timezoneId: "Asia/Tokyo",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "iphone-webkit",
      use: { browserName: "webkit", viewport: { width: 393, height: 852 } },
    },
    {
      name: "flip-chromium",
      use: { browserName: "chromium", viewport: { width: 344, height: 620 } },
    },
  ],
  webServer: {
    command: syncSmoke ? `${syncEnvironment} npm run build && ${syncEnvironment} npm start -- -H 127.0.0.1` : "npm run build:e2e && npm run start:e2e",
    url: "http://127.0.0.1:3000",
    reuseExistingServer: !syncSmoke && !process.env.CI,
    timeout: 120_000,
  },
});
