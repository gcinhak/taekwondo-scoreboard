import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('Worker 골격', () => {
  it('정해지지 않은 경로는 오류 형식에 맞춘 404를 돌려준다', async () => {
    // 준비·실행
    const res = await SELF.fetch('https://tkd.gvcs.site/없는-경로');

    // 확인
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: '찾을 수 없습니다.' } });
  });
});
