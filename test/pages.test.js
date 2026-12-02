// 화면 골격(계획 Task 15) — 화면 HTML 응답(CSP nonce·검색 차단), 코트 확인 API, 연결 규칙(재접속 간격·순번).
import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { RETRY_DELAYS_MS, retryDelay, seqAction } from '../public/shared/conn-policy.js';
import { api, createTournament } from './admin-helpers.js';

const BASE = 'https://tkd.gvcs.site';
const BOARD_KEY = 'A'.repeat(43);

describe('화면 HTML (K20)', () => {
  it.each(['/', '/c/ABC234', '/op/ABC234', '/op/ABC234/board', `/b/${BOARD_KEY}`, '/admin'])('%s 는 요청마다 새 nonce 를 단 CSP 와 함께 나간다', async (path) => {
    const res = await SELF.fetch(`${BASE}${path}`);
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const nonce = /script-src 'nonce-([0-9a-f]{32})'/.exec(res.headers.get('content-security-policy'))?.[1];
    expect(nonce).toBeTruthy();
    expect(body).toContain(`nonce="${nonce}"`);
    expect(body).not.toContain('__NONCE__');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('C-132 F-67 노트북 한 대 운영의 전광판 창(/op/코드/board)은 전광판 화면이다', async () => {
    const body = await (await SELF.fetch(`${BASE}/op/ABC234/board`)).text();

    expect(body).toContain('/js/board.js');
    expect((await SELF.fetch(`${BASE}/op/abc/board`)).status).toBe(404);
  });

  it('두 번 받으면 nonce 가 다르다', async () => {
    const csp = async () => (await SELF.fetch(`${BASE}/`)).headers.get('content-security-policy');

    expect(await csp()).not.toBe(await csp());
  });

  it('전광판·부심·운영자 화면은 바깥 출처를 열지 않고, 대회 관리 화면만 Google 로그인 출처를 연다', async () => {
    const board = (await SELF.fetch(`${BASE}/b/${BOARD_KEY}`)).headers.get('content-security-policy');
    const admin = (await SELF.fetch(`${BASE}/admin`)).headers.get('content-security-policy');

    expect(board).not.toMatch(/https:/);
    expect(board).toContain("frame-ancestors 'none'");
    expect(admin).toContain('https://accounts.google.com/gsi/client');
  });

  it.each(['/c/abc', '/c/ABC234/x', '/op/', '/b/짧은키', '/b/' + 'A'.repeat(44), '/없는-화면'])('형식이 틀린 주소 %s 는 404', async (path) => {
    expect((await SELF.fetch(`${BASE}${path}`)).status).toBe(404);
  });

  it('화면 주소는 읽기(GET·HEAD)만 받는다', async () => {
    const res = await SELF.fetch(`${BASE}/admin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });

    expect(res.status).toBe(404);
  });
});

describe('코트 확인 API (F-10)', () => {
  it('코트 코드로 코트 이름과 대회 이름을 돌려준다(PIN·키 없음)', async () => {
    const { tournament, courts } = await createTournament();

    const res = await SELF.fetch(`${BASE}/api/court/${courts[0].code}`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: '1코트', tournament: tournament.name });
  });

  it('모르는 코드·닫힌 대회는 404', async () => {
    const { tournament, courts } = await createTournament();
    await api('POST', `/api/admin/tournaments/${tournament.id}/close`);

    expect((await SELF.fetch(`${BASE}/api/court/ZZZZZZ`)).status).toBe(404);
    expect((await SELF.fetch(`${BASE}/api/court/${courts[0].code}`)).status).toBe(404);
  });
});

describe('연결 규칙 (S-21, S-22)', () => {
  it('재접속 간격은 즉시 → 0.5초 → 1초 → 2초 → 그 뒤 5초', () => {
    expect([0, 1, 2, 3, 4, 5, 20].map(retryDelay)).toEqual([0, 500, 1_000, 2_000, 5_000, 5_000, 5_000]);
    expect(RETRY_DELAYS_MS.at(-1)).toBe(5_000);
  });

  it('순번이 바로 다음이면 적용, 같거나 지난 것은 버림, 건너뛰면 전체 상태를 다시 청한다(C-56)', () => {
    expect(seqAction(5, 6)).toBe('apply');
    expect(seqAction(5, 5)).toBe('stale');
    expect(seqAction(5, 3)).toBe('stale');
    expect(seqAction(5, 8)).toBe('resync');
    expect(seqAction(null, 8)).toBe('resync');
  });
});
