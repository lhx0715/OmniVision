import { defineConfig } from '@playwright/test';

// Always start an isolated, unconfigured server. Never spend a developer's model quota.
const env = {
  PORT: '43101', DATABASE_URL: '', JWT_SECRET: '', LLM_API_KEY: '', VERCEL: '',
  EMBEDDING_MODEL: '', TRANSCRIPTION_BASE_URL: '', CRON_SECRET: '', WATCH_WORKER: 'off',
};

export default defineConfig({
  testDir: './e2e',
  workers: 2,
  expect: { timeout: 10000 },
  use: {
    baseURL: 'http://127.0.0.1:43173',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    locale: 'zh-CN',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 768 } } },
    { name: 'mobile', use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: 'tsx src/server/server.ts', url: 'http://127.0.0.1:43101/api/health', env },
    { command: 'vite preview --host 127.0.0.1 --port 43173 --strictPort', url: 'http://127.0.0.1:43173', env },
  ],
});
