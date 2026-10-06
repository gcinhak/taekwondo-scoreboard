// 대회 관리에서 코트 DO 를 부를 때의 실패 처리(계획 Task 24 — 커버리지). 가짜 DO 로 닿지 않음·오류 응답을 만든다.
// 재발급·현황·대기 목록은 실패해도 요청을 살리고(오류 종류만 남김 — N-41), 삭제는 멈춘다(DO 에 이름이 남지 않게 — C-82).
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRON_ACTOR, runCleanup } from '../src/lib/cleanup.js';
import { courtSummary, kickCourt, requeueCourts, wipeCourt } from '../src/lib/court-calls.js';
import { batchUnique } from '../src/lib/db.js';

/** 코트 id 마다 정한 대로 답하는 가짜 COURT 바인딩. 'throw' 면 닿지 않음, 숫자면 그 상태 코드. */
function fakeCourts(behaviour, calls = []) {
  return {
    idFromName: (name) => name,
    get: (id) => ({
      fetch: async (url) => {
        calls.push([id, String(url)]);
        const how = behaviour[id] ?? 204;
        if (how === 'throw') throw new TypeError('합성선수 이름이 든 오류');
        return new Response(how === 200 ? JSON.stringify({ phase: 'idle' }) : null, { status: how });
      },
    }),
  };
}

const quietConsole = () => vi.spyOn(console, 'error').mockImplementation(() => {});

afterEach(() => vi.restoreAllMocks());

describe('코트 DO 부르기 실패', () => {
  it('재발급의 연결 끊기는 닿지 않거나 오류 응답이면 false 이고, 로그에는 오류 종류만 남는다', async () => {
    const log = quietConsole();
    const COURT = fakeCourts({ a: 'throw', b: 500, c: 204 });

    const results = await Promise.all(['a', 'b', 'c'].map((id) => kickCourt({ COURT }, id, false)));

    expect(results).toEqual([false, false, true]);
    expect(log.mock.calls).toEqual([['kick_failed', 'TypeError'], ['kick_failed', 'Error']]);
  });

  it('전광판 키 재발급이면 전광판도 끊으라고 알린다', async () => {
    const calls = [];

    await kickCourt({ COURT: fakeCourts({}, calls) }, 'a', true);

    expect(calls).toEqual([['a', 'https://court/kick?boards=1']]);
  });

  it('현황은 닿지 않으면 null(화면은 알 수 없음으로 보인다)', async () => {
    quietConsole();
    const COURT = fakeCourts({ a: 'throw', b: 503, c: 200 });

    expect(await courtSummary({ COURT }, 'a')).toBeNull();
    expect(await courtSummary({ COURT }, 'b')).toBeNull();
    expect(await courtSummary({ COURT }, 'c')).toEqual({ phase: 'idle' });
  });

  it('대기 목록 다시 읽기는 코트마다 한 번씩, 실패해도 던지지 않는다', async () => {
    const log = quietConsole();
    const calls = [];
    const COURT = fakeCourts({ a: 'throw', b: 500 }, calls);

    await expect(requeueCourts({ COURT }, ['a', 'b', 'a', null, 'c'])).resolves.toBeUndefined();

    expect(calls.map(([id]) => id).sort()).toEqual(['a', 'b', 'c']);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('비우기(삭제)는 실패하면 던진다 — D1 을 지우기 전에 멈추게', async () => {
    await expect(wipeCourt({ COURT: fakeCourts({ a: 500 }) }, 'a')).rejects.toThrow('wipe_failed');
  });
});

describe('매일 정리(D14) — 하나가 실패해도 나머지는 지운다', () => {
  async function expiredTournament(id) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO tournaments (id, name, starts_on, ends_on, delete_after, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, '합성 대회', '2020-01-01', '2020-01-01', now - 1, now),
      env.DB.prepare('INSERT INTO courts (id, tournament_id, name, position, code, operator_pin_hash, judge_pin_hash, board_key_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(`${id}-c`, id, '1코트', 1, `CL${id.toUpperCase()}`, 'x', 'y', `k-${id}`),
    ]);
  }

  it('코트 DO 를 비우지 못한 대회는 닫힌 채 남고(다음 날 다시), 다른 대회는 지워진다', async () => {
    const log = quietConsole();
    await expiredTournament('cla');
    await expiredTournament('clb');

    await runCleanup({ DB: env.DB, COURT: fakeCourts({ 'cla-c': 500 }) }, Date.now());

    const left = await env.DB.prepare("SELECT id, closed_at FROM tournaments WHERE id IN ('cla', 'clb')").all();
    expect(left.results).toEqual([{ id: 'cla', closed_at: expect.any(Number) }]);
    expect(log.mock.calls).toEqual([['cleanup_failed', 'Error']]);
    const audit = await env.DB.prepare("SELECT actor FROM audit WHERE target = 'clb'").first();
    expect(audit).toEqual({ actor: CRON_ACTOR });
  });
});

describe('D1 batch 오류', () => {
  it('고유 제약이 아닌 오류는 그대로 던진다', async () => {
    const db = { batch: async () => { throw new Error('D1_ERROR: no such table'); } };

    await expect(batchUnique(db, [], '겹칩니다')).rejects.toThrow('no such table');
  });

  it('고유 제약에 걸리면 409(conflict)로 바꾼다', async () => {
    const db = { batch: async () => { throw new Error('D1_ERROR: UNIQUE constraint failed: courts.code: SQLITE_CONSTRAINT'); } };

    await expect(batchUnique(db, [], '겹칩니다')).rejects.toMatchObject({ code: 'conflict', userMessage: '겹칩니다' });
  });
});
