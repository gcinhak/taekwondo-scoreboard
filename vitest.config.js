// 테스트는 실제 workerd 에서 돈다(형제 앱 gvcs-signage-cf 와 같은 구성).
// 판정·시계 순수 모듈(public/shared)은 PRD §13.1 U 기준으로 90% 이상을 요구한다.
// D1 에는 migrations/ 를 그대로 적용해, 스키마가 계획과 어긋나면 시험이 먼저 깨지게 한다.
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          PIN_SECRET: 'test-pin-secret-0123456789abcdef', // 합성 값 — 32자 이상이어야 참여 API 가 받는다
          SESSION_SECRET: 'test-session-secret-0123456789abcdef', // 합성 값 — 32자 이상이어야 관리자 쿠키를 받는다
          ACCESS_SECRET: 'test-access-secret-0123456789abcdef', // 합성 값 — 접속 안내지 보관본 암호화(K25)
          ALLOWED_DOMAIN: 'gvcs-mg.org',
          ADMIN_EMAILS: 'boot@gvcs-mg.org',
          GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
        },
      },
    }),
  ],
  test: {
    setupFiles: ['./test/setup.js'],
    include: ['test/**/*.test.js'],
    coverage: {
      provider: 'istanbul', // workerd 에서는 v8 커버리지를 쓸 수 없다
      include: ['public/shared/**/*.js', 'src/lib/**/*.js'],
      thresholds: {
        lines: 80, statements: 80, functions: 80,
        'public/shared/**/*.js': { lines: 90, statements: 90, functions: 90 },
      },
    },
  },
}));
