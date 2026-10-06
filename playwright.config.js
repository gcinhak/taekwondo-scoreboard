// 화면 종단 시험(계획 Task 23 — PRD §13.1 E, 구현 결정 K6). 실제 wrangler dev(로컬 workerd·D1)를 따로 띄우고
// 설치된 Chrome 으로 부심·운영자·전광판·대회 관리 창을 연다. 개발 서버(8787)와 섞이지 않게 포트·저장 위치를 따로 쓰고 매번 새로 시작한다.
// 비밀은 .dev.vars(합성 값)를 쓴다. 실행: npm run test:e2e
import { defineConfig } from '@playwright/test';

export const PORT = 8789;   // scripts/e2e/helpers.js 도 이 값을 쓴다
const STATE_DIR = '.wrangler/e2e';

export default defineConfig({
  testDir: './scripts/e2e',
  testMatch: '*.spec.js',
  timeout: 120_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,                       // 한 서버를 함께 쓴다 — 시험끼리 기기 수·시각이 섞이지 않게 차례로
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: 'chrome',              // 설치된 Chrome — 브라우저를 따로 내려받지 않는다
    headless: true,
    trace: 'retain-on-failure',
  },
  outputDir: 'test-results/e2e',
  webServer: {
    command: `rm -rf ${STATE_DIR} && npx wrangler d1 migrations apply tkd --local --persist-to ${STATE_DIR} && npx wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to ${STATE_DIR}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 90_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
