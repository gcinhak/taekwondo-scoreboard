import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { HttpError, fail, guardMutation, json, readJson } from '../src/lib/http.js';

const req = (method, headers = {}, body) => new Request('https://tkd.gvcs.site/api/x', { method, headers, body });

describe('HTTP 도우미 (계획 Task 7)', () => {
  it('json 은 저장하지 않는 JSON 응답과 기본 보안 헤더를 붙인다', async () => {
    const res = json({ a: 1 });

    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.json()).toEqual({ a: 1 });
  });

  it('fail 은 오류 형식과 상태 코드를 맞추고, 정하지 않은 코드는 500이다', async () => {
    expect(fail('locked').status).toBe(429);
    expect(fail('conflict').status).toBe(409);
    expect(await fail('not_found').json()).toEqual({ error: { code: 'not_found', message: '찾을 수 없습니다.' } });
    expect(fail('없는코드').status).toBe(500);
  });

  it('읽기 요청은 검사하지 않는다', () => {
    expect(guardMutation(req('GET'))).toBeNull();
  });

  it('상태 변경 요청은 JSON 이어야 하고, 다른 사이트에서 온 요청은 거부한다', async () => {
    expect(guardMutation(req('POST', { 'content-type': 'application/json' }))).toBeNull();
    expect(guardMutation(req('POST', { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }))).toBeNull();
    expect(guardMutation(req('POST', { 'content-type': 'text/plain' })).status).toBe(400);
    expect(guardMutation(req('POST', { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' })).status).toBe(400);
    expect(guardMutation(req('DELETE', { 'content-type': 'application/json', 'sec-fetch-site': 'same-site' })).status).toBe(400);
  });

  it('readJson 은 객체만 받고, 형식 오류·배열은 400, 한도를 넘으면 413', async () => {
    const post = (body) => req('POST', { 'content-type': 'application/json' }, body);

    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 });
    await expect(readJson(post('[1]'))).rejects.toMatchObject({ code: 'invalid' });
    await expect(readJson(post('{bad'))).rejects.toMatchObject({ code: 'invalid' });
    await expect(readJson(post(JSON.stringify({ pad: 'x'.repeat(100) })), 50)).rejects.toMatchObject({ code: 'too_large' });
    await expect(readJson(req('POST', { 'content-type': 'text/plain' }, '{}'))).rejects.toBeInstanceOf(HttpError);
  });
});

describe('Worker 골격', () => {
  it('상태 변경 요청 검사가 라우팅보다 먼저 일어난다', async () => {
    const res = await SELF.fetch('https://tkd.gvcs.site/api/anything', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid');
  });
});
