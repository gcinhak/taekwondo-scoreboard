// 대회 현황·결과 수정·수기 입력·내보내기·종료·삭제·자동 삭제(계획 Task 14). PRD F-06, F-07, F-61, F-70~F-73, D14.
import { createExecutionContext, createScheduledController, env, runInDurableObject, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { EVENT_HEADER, RESULT_HEADER } from '../public/shared/export.js';
import { parseCsv } from '../public/shared/csv.js';
import { MATCH_COLUMNS } from '../public/shared/match-list.js';
import worker from '../src/worker.js';
import { ADMIN, adminFetch, api, connectOperator, createTournament, join } from './admin-helpers.js';

const T0 = Date.UTC(2026, 10, 7, 1, 0, 0);
const row = (number, court) => [number, court, '합성 부문', '합성선수 청', '가상중', '합성선수 홍', '가상고', ''];
const rounds = (r1, r2) => [
  { round: 1, winner: r1[2], reason: 'points', chung: { score: r1[0], penalties: 0 }, hong: { score: r1[1], penalties: 1 } },
  { round: 2, winner: r2[2], reason: 'points', chung: { score: r2[0], penalties: 0 }, hong: { score: r2[1], penalties: 0 } },
];

/** 대회 + 경기 둘(101 끝남 — 결과·이벤트 있음, 102 대기). */
async function seeded() {
  const created = await createTournament();
  await api('POST', `/api/admin/tournaments/${created.tournament.id}/matches/import`, { rows: [[...MATCH_COLUMNS], row('', '1코트'), row('', '1코트')] });
  const matches = (await api('GET', `/api/admin/tournaments/${created.tournament.id}/matches`)).body.matches;
  const result = { resultType: 'PTF', winner: 'chung', note: null, at: T0, rounds: rounds([5, 2, 'chung'], [7, 1, 'chung']) };
  const events = [
    { id: 'e1', at: T0, round: 1, kind: 'score', color: 'chung', tech: 'body', turn: false, source: 'judges', seats: [1, 2] },
    { id: 'e2', at: T0 + 1_000, round: 1, kind: 'penalty', color: 'hong', passive: false },
  ];
  await env.DB.batch([
    env.DB.prepare("UPDATE matches SET status = 'done', result = ?, started_at = ?, ended_at = ? WHERE id = ?")
      .bind(JSON.stringify(result), T0, T0 + 300_000, matches[0].id),
    ...events.map((e, i) => env.DB.prepare('INSERT INTO match_events (match_id, seq, event) VALUES (?, ?, ?)').bind(matches[0].id, i + 1, JSON.stringify(e))),
  ]);
  return { ...created, done: matches[0], pending: matches[1] };
}

/** CSV 응답 — text() 는 BOM 을 떼어 버리므로 바이트로 받아 BOM 이 있는지 따로 본다. */
async function csvOf(path) {
  const res = await adminFetch('GET', path);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return { res, hasBom, rows: parseCsv(new TextDecoder().decode(bytes)) };
}
const cellOf = (header, r, name) => r[header.indexOf(name)];

describe('C-122 끝난 경기 결과 수정 (F-07)', () => {
  const edit = (overrides = {}) => ({
    resultType: 'PTF', winner: 'hong', note: null, rounds: rounds([2, 5, 'hong'], [1, 7, 'hong']), reason: '기록 착오 정정', ...overrides,
  });

  it('사유를 적어 고치면 결과 CSV 에 고친 값이 나오고 이력이 남는다', async () => {
    const { tournament, done } = await seeded();

    const res = await api('PUT', `/api/admin/matches/${done.id}/result`, edit());
    const { rows } = await csvOf(`/api/admin/tournaments/${tournament.id}/export/results.csv`);

    expect(res.status).toBe(200);
    const line = rows.find((r) => r[0] === '101');
    expect([cellOf(RESULT_HEADER, line, '승자'), cellOf(RESULT_HEADER, line, 'R1 홍'), cellOf(RESULT_HEADER, line, '결과 수정')]).toEqual(['홍', '5', 'O']);
    const stored = JSON.parse((await env.DB.prepare('SELECT result FROM matches WHERE id = ?').bind(done.id).first()).result);
    expect(stored.edits).toEqual([expect.objectContaining({ by: ADMIN, reason: '기록 착오 정정', before: expect.objectContaining({ winner: 'chung' }) })]);
    expect(stored.at).toBe(T0);
    const audit = await env.DB.prepare("SELECT * FROM audit WHERE action = 'result.edit' AND target = ?").bind(done.id).first();
    expect(audit.actor).toBe(ADMIN);
    expect(audit.detail ?? '').not.toContain('기록 착오');
  });

  it('경기 목록의 끝난 경기에는 지금 결과가 붙는다 — 화면이 고치기 칸을 채운다(라운드를 빼고 보내면 라운드가 지워지므로)', async () => {
    const { tournament, done, pending } = await seeded();

    const { matches } = (await api('GET', `/api/admin/tournaments/${tournament.id}/matches`)).body;

    expect(matches.find((m) => m.id === done.id).result).toEqual({
      resultType: 'PTF', winner: 'chung', note: null, rounds: rounds([5, 2, 'chung'], [7, 1, 'chung']),
    });
    expect(matches.find((m) => m.id === pending.id).result).toBeNull();
  });

  it('사유가 없으면 저장되지 않는다', async () => {
    const { done } = await seeded();

    expect((await api('PUT', `/api/admin/matches/${done.id}/result`, edit({ reason: '  ' }))).status).toBe(400);
    expect(JSON.parse((await env.DB.prepare('SELECT result FROM matches WHERE id = ?').bind(done.id).first()).result).winner).toBe('chung');
  });

  it.each([
    ['승자가 있는 유형인데 승자 없음', { winner: null }],
    ['승자 없는 유형인데 승자 있음', { resultType: 'DDQ' }],
    ['모르는 유형', { resultType: 'XYZ' }],
    ['라운드 번호 겹침', { rounds: [...rounds([1, 0, 'chung'], [1, 0, 'chung']), { round: 1, winner: null, chung: { score: 0, penalties: 0 }, hong: { score: 0, penalties: 0 } }] }],
    ['음수 점수', { rounds: [{ round: 1, winner: 'chung', chung: { score: -1, penalties: 0 }, hong: { score: 0, penalties: 0 } }] }],
  ])('잘못된 결과(%s)는 400', async (_, overrides) => {
    const { done } = await seeded();

    expect((await api('PUT', `/api/admin/matches/${done.id}/result`, edit(overrides))).status).toBe(400);
  });

  it('진행 중인 경기는 고칠 수 없다', async () => {
    const { pending } = await seeded();
    await env.DB.prepare("UPDATE matches SET status = 'live' WHERE id = ?").bind(pending.id).run();

    expect((await api('PUT', `/api/admin/matches/${pending.id}/result`, edit())).status).toBe(409);
  });
});

describe('F-74 대회 단위 측정 요약 (계획 Task 20 — §12 지표)', () => {
  it('끝난 경기들의 측정 기록을 합쳐 보고하고, 기록이 없는 경기는 건너뛴다', async () => {
    const { tournament, done } = await seeded();
    const stored = { presses: 4, late: 1, recognized: 2, unrecognized: 0, disconnects: 1, recovered: 1,
      pressLatency: [30, 40, 50, 60], quorumDelay: [20, 25], spread: [100, 150], repress: [], downMs: [2_000] };
    await env.DB.prepare('UPDATE matches SET metrics = ? WHERE id = ?').bind(JSON.stringify(stored), done.id).run();

    const res = await api('GET', `/api/admin/tournaments/${tournament.id}/metrics`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      matches: 1,
      report: { presses: 4, late: 1, recognized: 2, recoveredWithin5s: 1, pressLatency: { count: 4, max: 60 }, quorumDelay: { p95: 25 } },
    });
  });

  it('없는 대회는 404', async () => {
    expect((await api('GET', '/api/admin/tournaments/nope/metrics')).status).toBe(404);
  });
});

describe('C-79 결과 수기 입력 (F-61)', () => {
  it('시작 전 경기에 결과만 넣으면 끝난 경기가 되고 결과 파일에 수기 입력으로 나온다', async () => {
    const { tournament, pending } = await seeded();

    const res = await api('PUT', `/api/admin/matches/${pending.id}/result`, { resultType: 'DSQ', winner: 'hong', rounds: [], note: '계체 실패', reason: '경기 없이 결과만' });
    const { rows } = await csvOf(`/api/admin/tournaments/${tournament.id}/export/results.csv`);

    expect(res.status).toBe(200);
    const line = rows.find((r) => r[0] === '102');
    expect(['상태', '결과 코드', '수기 입력', '결과 수정', '메모'].map((h) => cellOf(RESULT_HEADER, line, h))).toEqual(['끝', 'DSQ', 'O', '', '계체 실패']);
  });
});

describe('F-72 내보내기', () => {
  it('C-80 결과 CSV 는 UTF-8 BOM 이 붙은 엑셀용 파일이고 경기마다 한 줄', async () => {
    const { tournament } = await seeded();

    const { res, hasBom, rows } = await csvOf(`/api/admin/tournaments/${tournament.id}/export/results.csv`);

    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="results\.csv"/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(hasBom).toBe(true);
    expect(rows[0]).toEqual([...RESULT_HEADER]);
    expect(rows.slice(1).map((r) => [r[0], cellOf(RESULT_HEADER, r, '상태'), cellOf(RESULT_HEADER, r, '결과 코드')])).toEqual([['101', '끝', 'PTF'], ['102', '대기', '']]);
  });

  it('C-81 이벤트 CSV 에 끝난 경기의 이벤트가 순번대로 코드와 함께 나온다', async () => {
    const { tournament } = await seeded();

    const { hasBom, rows } = await csvOf(`/api/admin/tournaments/${tournament.id}/export/events.csv`);

    expect(hasBom).toBe(true);
    expect(rows[0]).toEqual([...EVENT_HEADER]);
    expect(rows.slice(1).map((r) => [r[0], r[1], cellOf(EVENT_HEADER, r, '코드'), cellOf(EVENT_HEADER, r, '부심')])).toEqual([['101', '1', 'BK', 'J1 J2'], ['101', '2', 'GJ', '']]);
  });

  it('없는 대회는 404', async () => {
    expect((await adminFetch('GET', '/api/admin/tournaments/없는-대회/export/results.csv')).status).toBe(404);
  });
});

describe('C-63 대회 현황 (F-06)', () => {
  it('코트별 현재 경기·상태·끝난 수·남은 수·기기 연결을 보여 준다', async () => {
    const { tournament, courts, pending } = await seeded();
    const operator = await connectOperator(courts[0]);
    operator.send({ type: 'cmd', id: 'load-s', command: { type: 'load', matchId: pending.id } });
    await operator.take((m) => m.type === 'ack' && m.id === 'load-s');

    const res = await api('GET', `/api/admin/tournaments/${tournament.id}/status`);

    expect(res.status).toBe(200);
    expect(res.body.courts[0]).toMatchObject({
      id: courts[0].id, done: 1, remaining: 0, live: { id: pending.id, number: '102' }, phase: 'ready', devices: { operator: 1, judge: 0, board: 0 },
    });
    expect(res.body.courts[1]).toMatchObject({ done: 0, remaining: 0, live: null, phase: 'idle' });
  });
});

describe('대회 종료 처리 (§4.3)', () => {
  it('종료하면 연결된 기기가 끊기고 PIN 으로 더 들어올 수 없다', async () => {
    const { tournament, courts } = await createTournament();
    const operator = await connectOperator(courts[0]);

    const res = await api('POST', `/api/admin/tournaments/${tournament.id}/close`);

    expect(res.status).toBe(200);
    expect(res.body.tournament.closedAt).toEqual(expect.any(Number));
    expect(await operator.waitClosed()).toBe(4001);
    expect((await join(courts[0].code, 'operator', courts[0].operatorPin)).status).toBe(404);
  });
});

describe('C-82 삭제 (F-73)', () => {
  it('대회 이름을 정확히 적어야 지운다', async () => {
    const { tournament } = await createTournament();

    expect((await api('DELETE', `/api/admin/tournaments/${tournament.id}`, { confirmName: '다른 이름' })).status).toBe(400);
    expect((await api('GET', `/api/admin/tournaments/${tournament.id}`)).status).toBe(200);
  });

  it('지우면 경기 목록·결과·이벤트가 어떤 주소로도 나오지 않고 코트 서버의 저장소도 빈다', async () => {
    const { tournament, courts, done, pending } = await seeded();
    const operator = await connectOperator(courts[0]);
    operator.send({ type: 'cmd', id: 'load-d', command: { type: 'load', matchId: pending.id } });
    await operator.take((m) => m.type === 'ack' && m.id === 'load-d');

    const res = await api('DELETE', `/api/admin/tournaments/${tournament.id}`, { confirmName: tournament.name });

    expect(res.status).toBe(200);
    expect(await operator.waitClosed()).toBe(4001);
    for (const path of ['', '/matches', '/status', '/export/results.csv', '/export/events.csv']) {
      expect((await adminFetch('GET', `/api/admin/tournaments/${tournament.id}${path}`)).status).toBe(404);
    }
    expect((await join(courts[0].code, 'operator', courts[0].operatorPin)).status).toBe(404);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM match_events WHERE match_id IN (?, ?)').bind(done.id, pending.id).first()).n).toBe(0);
    for (const table of ['courts', 'presets', 'matches', 'devices']) {
      expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE tournament_id = ?`).bind(tournament.id).first()).n).toBe(0);
    }
    const stored = await runInDurableObject(env.COURT.get(env.COURT.idFromName(courts[0].id)), (_, state) => state.storage.list());
    expect(stored.size).toBe(0);
  });

  it('D14 기한이 지난 대회는 자동으로 지우고, 오래된 PIN 잠금 기록도 정리한다', async () => {
    const old = await createTournament({ startsOn: '2099-11-07', endsOn: '2099-11-08' });
    const recent = await createTournament({ startsOn: '2099-12-30', endsOn: '2099-12-31' });
    const scheduledTime = Date.UTC(2100, 0, 1);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO pin_attempts (key, failures, lockouts, locked_until, updated_at) VALUES (?, 1, 0, 0, ?)').bind('stale', scheduledTime - 3 * 86_400_000),
      env.DB.prepare('INSERT INTO pin_attempts (key, failures, lockouts, locked_until, updated_at) VALUES (?, 1, 0, 0, ?)').bind('fresh', scheduledTime - 60_000),
    ]);

    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController({ scheduledTime, cron: '0 18 * * *' }), env, ctx);
    await waitOnExecutionContext(ctx);

    expect((await api('GET', `/api/admin/tournaments/${old.tournament.id}`)).status).toBe(404);
    expect((await api('GET', `/api/admin/tournaments/${recent.tournament.id}`)).status).toBe(200);
    const keys = (await env.DB.prepare("SELECT key FROM pin_attempts WHERE key IN ('stale', 'fresh')").all()).results.map((r) => r.key);
    expect(keys).toEqual(['fresh']);
  });
});
