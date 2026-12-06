// Konfigurasi Playwright E2E untuk alur Golden Path SIMSA.
// Jalankan terhadap stack frontend + backend + PostgreSQL lokal/staging:
//   npx --yes @playwright/test test --config=e2e/playwright.config.mjs
const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173';

export default {
    testDir: '.',
    testMatch: '**/*.spec.mjs',
    timeout: 60_000,
    expect: { timeout: 10_000 },
    fullyParallel: false,
    retries: process.env.CI ? 1 : 0,
    reporter: [['list']],
    use: {
        baseURL,
        headless: true,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        acceptDownloads: true,
    },
};
