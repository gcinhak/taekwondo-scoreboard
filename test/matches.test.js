// 경기 목록 관리 API(계획 Task 13) — CSV 가져오기(미리보기·정상 행만), 한 건 추가, 시작 전 경기만 편집(F-03, F-04, C-60, C-61).
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { MATCH_COLUMNS } from '../public/shared/match-list.js';
import { api, connectOperator, createTournament } from './admin-helpers.js';

const row = (number, court, preset = '') => [number, court, '합성 부문', '합성선수 청', '가상중', '합성선수 홍', '가상고', preset];
const listOf = async (tournamentId) => (await api('GET', `/api/admin/tournaments/${tournamentId}/matches`)).body.matches;
const importRows = (tournamentId, rows, dryRun = false) =>
  api('POST', `/api/admin/tournaments/${tournamentId}/matches/import`, { rows: [[...MATCH_COLUMNS], ...rows], dryRun });
const setStatus = (matchId, status) => env.DB.prepare('UPDATE matches SET status = ? WHERE id = ?').bind(status, matchId).run();

describe('CSV 가져오기 (F-03, C-60)', () => {
  it('미리보기는 넣지 않고 정상 행과 오류 행(행 번호)만 알려 준다', async () => {
    const { tournament } = await createTournament();

    const res = await importRows(tournament.id, [row('101', '1코트'), row('102', '없는 코트')], true);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ inserted: 0, matches: [{ line: 2, number: '101' }], errors: [{ line: 3 }] });
    expect(await listOf(tournament.id)).toEqual([]);
  });

  it('C-60 정상 행은 전부 들어가고 오류 행은 들어가지 않는다', async () => {
    const { tournament, courts } = await createTournament();

    const res = await importRows(tournament.id, [row('', '1코트'), row('', '1코트'), row('201', '2코트'), row('201', '2코트'), row('', '')]);

    expect(res.body.inserted).toBe(2);
    expect(res.body.errors.map((e) => e.line)).toEqual([4, 5, 6]);
    const list = await listOf(tournament.id);
    expect(list.map((m) => [m.number, m.courtId, m.position, m.status])).toEqual([
      ['101', courts[0].id, 1, 'pending'], ['102', courts[0].id, 2, 'pending'],
    ]);
    expect(list[0]).toMatchObject({ chungName: '합성선수 청', hongTeam: '가상고', presetId: expect.any(String) });
  });

  it('두 번째 가져오기는 이어지는 번호·순서를 쓰고, 이미 있는 번호는 오류 행이다', async () => {
    const { tournament } = await createTournament();
    await importRows(tournament.id, [row('', '1코트')]);

    const res = await importRows(tournament.id, [row('', '1코트'), row('101', '1코트')]);

    expect(res.body.errors.map((e) => e.line)).toEqual([3]);
    expect((await listOf(tournament.id)).map((m) => [m.number, m.position])).toEqual([['101', 1], ['102', 2]]);
  });

  it('행 형식이 틀리면 400', async () => {
    const { tournament } = await createTournament();

    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/import`, { rows: 'a,b' })).status).toBe(400);
    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/import`, { rows: [[1, 2]] })).status).toBe(400);
  });

  it('없는 대회는 404', async () => {
    expect((await api('POST', '/api/admin/tournaments/없는-대회/matches/import', { rows: [] })).status).toBe(404);
  });
});

describe('경기 한 건 추가 (F-03)', () => {
  const fields = (courtId, extra = {}) => ({
    courtId, division: '합성 부문', chungName: '합성선수 청', chungTeam: '가상중', hongName: '', hongTeam: '', ...extra,
  });

  it('번호를 비우면 코트 번호 + 일련번호, 프리셋을 비우면 기본 프리셋', async () => {
    const { tournament, courts } = await createTournament();
    const { presets } = (await api('GET', `/api/admin/tournaments/${tournament.id}`)).body;

    const res = await api('POST', `/api/admin/tournaments/${tournament.id}/matches`, fields(courts[1].id));

    expect(res.status).toBe(201);
    expect(res.body.match).toMatchObject({ number: '201', courtId: courts[1].id, position: 1, presetId: presets[0].id, hongName: '' });
  });

  it('C-121 다른 대회의 코트·프리셋은 쓸 수 없다', async () => {
    const a = await createTournament();
    const b = await createTournament();
    const bPreset = (await api('GET', `/api/admin/tournaments/${b.tournament.id}`)).body.presets[0];

    expect((await api('POST', `/api/admin/tournaments/${a.tournament.id}/matches`, fields(b.courts[0].id))).status).toBe(400);
    expect((await api('POST', `/api/admin/tournaments/${a.tournament.id}/matches`, fields(a.courts[0].id, { presetId: bPreset.id }))).status).toBe(400);
  });

  it('같은 번호는 409', async () => {
    const { tournament, courts } = await createTournament();
    await api('POST', `/api/admin/tournaments/${tournament.id}/matches`, fields(courts[0].id, { number: '7' }));

    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches`, fields(courts[0].id, { number: '7' }))).status).toBe(409);
  });
});

describe('C-61 시작 전 경기만 편집', () => {
  async function seeded() {
    const created = await createTournament();
    await importRows(created.tournament.id, [row('', '1코트'), row('', '1코트'), row('', '1코트')]);
    return { ...created, matches: await listOf(created.tournament.id) };
  }

  it('시작 전 경기는 고치고, 다른 코트로 옮기면 그 코트의 끝에 붙는다', async () => {
    const { tournament, courts, matches } = await seeded();

    const edited = await api('PUT', `/api/admin/matches/${matches[0].id}`, { ...matches[0], hongName: '합성선수 새 홍', courtId: courts[1].id });

    expect(edited.status).toBe(200);
    expect(edited.body.match).toMatchObject({ hongName: '합성선수 새 홍', courtId: courts[1].id, position: 1, number: '101' });
    expect((await listOf(tournament.id)).filter((m) => m.courtId === courts[0].id).map((m) => m.number)).toEqual(['102', '103']);
  });

  it('수정 요청에 프리셋이 빠지면 지금 프리셋을 그대로 둔다(M4 리뷰 LOW-1)', async () => {
    const { tournament, courts, matches } = await seeded();
    const kta = (await api('GET', `/api/admin/tournaments/${tournament.id}`)).body.presets[1];
    await api('PUT', `/api/admin/matches/${matches[0].id}`, { ...matches[0], presetId: kta.id });

    const { presetId, ...withoutPreset } = matches[0];
    const res = await api('PUT', `/api/admin/matches/${matches[0].id}`, { ...withoutPreset, courtId: courts[0].id, hongName: '합성선수 새 홍' });

    expect(res.body.match.presetId).toBe(kta.id);
  });

  it('지우기를 거부하면 감사 기록도 남지 않는다(M4 리뷰 MEDIUM-3)', async () => {
    const { matches } = await seeded();
    await setStatus(matches[0].id, 'live');

    await api('DELETE', `/api/admin/matches/${matches[0].id}`);

    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'match.delete' AND target = ?").bind(matches[0].id).first()).n).toBe(0);
  });

  it('순서를 바꾼다', async () => {
    const { tournament, courts, matches } = await seeded();

    const res = await api('POST', `/api/admin/courts/${courts[0].id}/order`, { matchIds: [matches[2].id, matches[0].id, matches[1].id] });

    expect(res.status).toBe(200);
    expect((await listOf(tournament.id)).map((m) => m.number)).toEqual(['103', '101', '102']);
  });

  it('순서 바꾸기는 그 코트의 시작 전 경기를 빠짐없이 받아야 한다', async () => {
    const { courts, matches } = await seeded();

    expect((await api('POST', `/api/admin/courts/${courts[0].id}/order`, { matchIds: [matches[1].id, matches[0].id] })).status).toBe(409);
  });

  it('시작 전 경기는 지운다', async () => {
    const { tournament, matches } = await seeded();

    expect((await api('DELETE', `/api/admin/matches/${matches[1].id}`)).status).toBe(200);
    expect((await listOf(tournament.id)).map((m) => m.number)).toEqual(['101', '103']);
  });

  it.each(['live', 'done'])('%s 경기는 고치기·옮기기·지우기가 거부된다', async (status) => {
    const { courts, matches } = await seeded();
    await setStatus(matches[0].id, status);

    expect((await api('PUT', `/api/admin/matches/${matches[0].id}`, { ...matches[0], hongName: '바꿈' })).status).toBe(409);
    expect((await api('PUT', `/api/admin/matches/${matches[0].id}`, { ...matches[0], courtId: courts[1].id })).status).toBe(409);
    expect((await api('DELETE', `/api/admin/matches/${matches[0].id}`)).status).toBe(409);
    expect((await api('POST', `/api/admin/courts/${courts[0].id}/order`, { matchIds: [matches[2].id, matches[1].id] })).status).toBe(200);
  });

  it('없는 경기는 404', async () => {
    expect((await api('DELETE', '/api/admin/matches/없는-경기')).status).toBe(404);
  });
});

describe('운영자 대기 목록에 바로 반영 (F-50)', () => {
  it('경기를 가져오면 연결된 운영자의 대기 목록이 바뀐다', async () => {
    const { tournament, courts } = await createTournament();
    const operator = await connectOperator(courts[0]);

    await importRows(tournament.id, [row('', '1코트'), row('', '2코트')]);

    const patch = await operator.take((m) => m.type === 'patch' && m.view.queue?.length > 0);
    expect(patch.view.queue.map((q) => q.number)).toEqual(['101']);
  });
});
