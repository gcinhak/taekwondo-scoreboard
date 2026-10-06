// 각 시험 파일은 마이그레이션만 적용된 빈 D1 에서 시작한다(형제 앱 gvcs-signage-cf 와 같음).
import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll } from 'vitest';

// 바깥 인터넷 차단: 시험이 실제 사이트(Google 키 등)에 요청하지 않게 전역 fetch 를 막는다.
const BLOCKED_PROTOCOLS = new Set(['http:', 'https:']);
const passThrough = globalThis.fetch;

function urlOf(input) {
  try {
    return new URL(input instanceof Request ? input.url : String(input));
  } catch {
    return null; // 주소가 아니면 원래 fetch 가 알아서 거부한다
  }
}

globalThis.fetch = (input, init) => {
  const url = urlOf(input);
  if (url && BLOCKED_PROTOCOLS.has(url.protocol)) {
    return Promise.reject(new TypeError(`시험에서는 바깥 네트워크를 쓰지 않는다(test/setup.js): ${url.host}`));
  }
  return passThrough(input, init);
};

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});
