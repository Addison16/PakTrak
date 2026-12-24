import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 180000,
  workers: 1,
  retries: 0,
  // Shared CI machines can take longer than the default 5 seconds to draw a first screen.
  expect: { timeout: 15000 },
  reporter: "list",
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  use: {
    colorScheme: process.env.SCANNER_E2E_COLOR_SCHEME === "dark" ? "dark" : "light",
    actionTimeout: 15000,
    baseURL: process.env.SCANNER_E2E_URL || "http://localhost:8095",
    // Exercise an explicit Auto choice here and a fresh browser in motion.spec.ts.
    storageState: { cookies: [], origins: [{ origin: new URL(process.env.SCANNER_E2E_URL || "http://localhost:8095").origin, localStorage: [{ name: "paktrak-motion", value: "auto" }] }] },
    viewport: { width: 390, height: 844 },
    trace: "off",
    // page.route can't see requests a service worker answers; offline.spec.ts turns it on where needed.
    serviceWorkers: "block",
    screenshot: "off",
  },
});
