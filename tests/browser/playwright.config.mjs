import { defineConfig } from 'playwright/test';

const PORT = Number(process.env.PORT || 4173);
export default defineConfig({
  testDir: '.',
  timeout: 30000,
  expect: { timeout: 8000 },
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  retries: process.env.CI ? 2 : 0,          // 偶爾的網路或時間差不要擋住上線；每次都壞的才擋
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`, locale: 'zh-TW', timezoneId: 'Asia/Taipei',
    trace: 'on-first-retry', screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    // 手機：同樣的功能，窄螢幕加觸控。只跑標了 @phone 的
    { name: 'phone', grep: /@phone/, use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
  ],
  webServer: { command: 'node server.mjs', url: `http://127.0.0.1:${PORT}/data/meta.json`, env: { PORT: String(PORT) }, reuseExistingServer: false },
});
