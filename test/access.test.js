// 접속 탭(K25, F-05) — 안내지 다시 인쇄(보관본 읽기), 보관본이 없는 코트, 대회 종료. Worker 를 거쳐 부른다.
import { SELF, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { createTournament as createDirect, reissueCourt } from '../src/lib/tournaments.js';
import { ADMIN, BASE, adminFetch, api, connectOperator, createTournament, join } from './admin-helpers.js';

const access = (courtId) => api('GET', `/api/admin/courts/${courtId}/access`);
const PIN_SECRET = 'test-pin-secret-0123456789abcdef';   // vitest.config.js 의 합성 값
const NOW = Date.UTC(2099, 10, 1);

describe('C-177 접속 안내지 다시 인쇄 (K25)', () => {
  it('발급한 PIN·전광판 키를 몇 번이든 다시 받는다 — 응답은 저장되지 않게(no-store)', async () => {
    const { courts } = await createTournament();
    const [court] = courts;

    const first = await access(court.id);
    const again = await adminFetch('GET', `/api/admin/courts/${court.id}/access`);

    expect(first.status).toBe(200);
    expect(first.body.court).toEqual({
      id: court.id, name: court.name, position: court.position, code: court.code, printable: true,
      operatorPin: court.operatorPin, judgePin: court.judgePin, boardKey: court.boardKey,
    });
    expect(again.headers.get('cache-control')).toBe('no-store');
    expect((await again.json()).court.operatorPin).toBe(court.operatorPin);
  });

  it('다시 받아도 연결된 기기는 끊기지 않고 PIN 도 그대로다', async () => {
    const { courts } = await createTournament();
    const [court] = courts;
    const operator = await connectOperator(court);

    await access(court.id);

    expect(await operator.waitClosed()).toBeNull();
    expect((await join(court.code, 'judge', court.judgePin)).status).toBe(200);
  });

  it('읽은 일은 감사 기록에 남지만 PIN 원문은 남지 않는다', async () => {
    const { tournament, courts } = await createTournament();

    await access(courts[0].id);
    const { results } = await env.DB.prepare('SELECT * FROM audit WHERE tournament_id = ? AND action = ?').bind(tournament.id, 'court.access').all();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ actor: ADMIN, target: courts[0].id });
    expect(JSON.stringify(results)).not.toContain(courts[0].operatorPin);
  });

  it('대회 상세의 코트마다 다시 인쇄할 수 있는지(printable)와 서버가 보관할 수 있는지(canReprint)를 알린다', async () => {
    const { tournament } = await createTournament();

    const { body } = await api('GET', `/api/admin/tournaments/${tournament.id}`);

    expect(body.canReprint).toBe(true);
    expect(body.courts.map((c) => c.printable)).toEqual([true, true]);
    expect(JSON.stringify(body.courts)).not.toMatch(/Pin|boardKey/);
  });

  it('없는 코트는 404', async () => {
    expect((await access('없는-코트')).status).toBe(404);
  });
});

describe('C-178 보관본과 재발급 (K25)', () => {
  it('PIN 만 재발급하면 새 PIN 과 그대로인 전광판 키를, 전광판 링크도 바꾸면 새 키를 다시 받는다', async () => {
    const { courts } = await createTournament();
    const [court] = courts;

    const pinsOnly = (await api('POST', `/api/admin/courts/${court.id}/reissue`, {})).body.court;
    const afterPins = (await access(court.id)).body.court;
    const withBoard = (await api('POST', `/api/admin/courts/${court.id}/reissue`, { boardKey: true })).body.court;
    const afterBoard = (await access(court.id)).body.court;

    expect(pinsOnly).toMatchObject({ printable: true, boardKey: court.boardKey });   // 재발급 직후 안내지에도 전광판 QR
    expect(afterPins).toMatchObject({ operatorPin: pinsOnly.operatorPin, judgePin: pinsOnly.judgePin, boardKey: court.boardKey });
    expect(afterBoard).toMatchObject({ operatorPin: withBoard.operatorPin, boardKey: withBoard.boardKey });
    expect(withBoard.boardKey).not.toBe(court.boardKey);
  });

  it('보관본이 없는 코트(이 판 전에 발급)는 409 와 재발급 안내, 재발급하면 PIN 은 다시 받되 모르는 전광판 키는 비운다', async () => {
    const { tournament, courts } = await createTournament();
    const [court] = courts;
    await env.DB.prepare('UPDATE courts SET access_sealed = NULL WHERE id = ?').bind(court.id).run();

    const refused = await access(court.id);
    const detail = (await api('GET', `/api/admin/tournaments/${tournament.id}`)).body;
    const reissued = (await api('POST', `/api/admin/courts/${court.id}/reissue`, {})).body.court;
    const after = (await access(court.id)).body.court;

    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('PIN 재발급');
    expect(detail.courts.map((c) => c.printable)).toEqual([false, true]);
    expect(reissued.printable).toBe(true);
    expect(reissued.boardKey).toBeUndefined();
    expect(after).toMatchObject({ operatorPin: reissued.operatorPin, judgePin: reissued.judgePin });
    expect(after.boardKey).toBeUndefined();
  });

  it('보관 비밀값이 없으면 발급은 되지만 보관본을 두지 않는다(printable: false)', async () => {
    const made = await createDirect(env.DB, { pin: PIN_SECRET, access: undefined }, {
      input: { name: '합성 비밀값 없음', startsOn: '2099-11-07', endsOn: '2099-11-07', courts: ['1코트'] }, actor: ADMIN, now: NOW,
    });
    const reissued = await reissueCourt(env.DB, { pin: PIN_SECRET, access: undefined }, { courtId: made.courts[0].id, boardKey: false, actor: ADMIN, now: NOW });
    const row = await env.DB.prepare('SELECT access_sealed FROM courts WHERE id = ?').bind(made.courts[0].id).first();

    expect(made.courts[0]).toMatchObject({ printable: false, operatorPin: expect.stringMatching(/^\d{6}$/) });
    expect(reissued.printable).toBe(false);
    expect(row.access_sealed).toBeNull();
  });
});

describe('C-179 대회 종료와 보관본 (K25)', () => {
  it('대회를 종료하면 그 대회 코트의 보관본을 지우고 다시 받을 수 없다', async () => {
    const { tournament, courts } = await createTournament();
    const other = await createTournament();

    await api('POST', `/api/admin/tournaments/${tournament.id}/close`);
    const { results } = await env.DB.prepare('SELECT access_sealed FROM courts WHERE tournament_id = ?').bind(tournament.id).all();

    expect(results.map((r) => r.access_sealed)).toEqual([null, null]);
    expect((await access(courts[0].id)).status).toBe(409);
    expect((await access(other.courts[0].id)).status).toBe(200);
  });

  it('종료한 대회에서는 PIN 재발급·코트 추가를 받지 않아 보관본이 다시 생기지 않는다', async () => {
    const { tournament, courts } = await createTournament();
    await api('POST', `/api/admin/tournaments/${tournament.id}/close`);

    const reissue = await api('POST', `/api/admin/courts/${courts[0].id}/reissue`, { boardKey: true });
    const added = await api('POST', `/api/admin/tournaments/${tournament.id}/courts`, { name: '9코트' });
    const { results } = await env.DB.prepare('SELECT access_sealed FROM courts WHERE tournament_id = ?').bind(tournament.id).all();

    expect([reissue.status, added.status]).toEqual([409, 409]);
    expect(reissue.body.error.message).toContain('종료한 대회');
    expect(results.map((r) => r.access_sealed)).toEqual([null, null]);
  });
});

describe('C-177 권한', () => {
  it('관리자 쿠키 없이 부르면 401 이고 PIN 이 나오지 않는다', async () => {
    const { courts } = await createTournament();

    const res = await SELF.fetch(`${BASE}/api/admin/courts/${courts[0].id}/access`);

    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain(courts[0].operatorPin);
  });
});
