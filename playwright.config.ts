import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    // iPhone サイズの画面で Chromium を使う
    ...devices['iPhone 13'],
    browserName: 'chromium',
    // 手元ではインストール済みの Chrome、CI では Playwright の Chromium を使う
    channel: process.env.CI ? undefined : 'chrome',
    defaultBrowserType: 'chromium',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    trace: 'retain-on-failure',
  },
  webServer: {
    // 本番と同じビルド（CSP 付き）で確かめる
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
