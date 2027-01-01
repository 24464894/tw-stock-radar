import { defineConfig } from 'playwright/test';

const PORT = Number(process.env.PORT || 4173);
const desktop = { browserName: 'chromium', viewport: { width: 1440, height: 900 } };
const phone = { browserName: 'chromium', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const EN = { baseURL: `http://127.0.0.1:${PORT}/en/` };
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
    contextOptions: { reducedMotion: 'reduce' },      // 上面的行情帶平常會一直跑，測試按不到會動的東西。會動的樣子在 tape.spec.mjs 測
    trace: 'on-first-retry', screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: desktop },
    // 手機：同樣的功能，窄螢幕加觸控。只跑標了 @phone 的
    { name: 'phone', grep: /@phone/, use: phone },
    // 英文版：同一批測試再跑一次，功能要跟中文版一樣
    { name: 'english', use: { ...desktop, ...EN } },
    { name: 'english-phone', grep: /@phone/, use: { ...phone, ...EN } },
  ],
  webServer: { command: 'node server.mjs', url: `http://127.0.0.1:${PORT}/data/meta.json`, env: { PORT: String(PORT) }, reuseExistingServer: false },
});
