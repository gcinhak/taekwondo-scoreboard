// 대진 넣기와 승자 자동 진출(PRD F-09, C-138·C-139) — 관리 API 로 대진을 넣고, 관리자 결과 입력·고치기로 진출을 본다. 합성 이름만.
// (2026-12-02 작성 — RED 로 먼저 두었다가 이전 0003·POST matches/draw·src/lib/advance.js 로 GREEN.)
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { makeDraw, parseRoster } from '../public/shared/bracket.js';
import { changeStatements, loadBracket, planAdvance } from '../src/lib/advance.js';
import { api, createTournament } from './admin-helpers.js';

const four = ['갑', '을', '병', '정'].map((n, i) => ({ name: `합성 ${n}`, grade: '9학년', sex: '남자', weight: 50 + i, team: `${i + 1}반` }));
const steady = () => 0.42;   // 고정 난수 — 대진이 늘 같다

async function drawn() {
  const { tournament, courts } = await createTournament();
  const draw = makeDraw(four, { classes: 1, courts: courts.map((c) => ({ id: c.id, name: c.name })), rand: steady });
  const res = await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches });
  expect(res.status).toBe(200);
  const { results } = await env.DB.prepare('SELECT * FROM matches WHERE tournament_id = ? ORDER BY position').bind(tournament.id).all();
  const semis = results.filter((r) => r.division.endsWith('준결승'));
  const final = results.find((r) => r.division.endsWith(' 결승'));
  const third = results.find((r) => r.division.endsWith('3·4위전'));
  return { tournament, results, semis, final, third };
}
const row = (id) => env.DB.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
const result = (id, body) => api('PUT', `/api/admin/matches/${id}/result`, { reason: '합성 사유', rounds: [], ...body });

describe('C-138 대진 넣기 — 다음 경기 연결이 함께 저장된다', () => {
  it('준결승 둘·3·4위전·결승, 준결승은 결승(청·홍)과 3·4위전(패자)으로 이어진다', async () => {
    const { results, semis, final, third } = await drawn();
    expect(results).toHaveLength(4);
    expect(semis.map((s) => [s.next_match_id, s.next_slot, s.loser_next_id, s.loser_next_slot]))
      .toEqual([[final.id, 'chung', third.id, 'chung'], [final.id, 'hong', third.id, 'hong']]);
    expect([final.chung_name, final.hong_name, third.chung_name]).toEqual(['', '', '']);
  });

  it('번호는 코트 번호 + 일련번호(101 …)로 매기고, 코트의 기존 경기 뒤에 붙는다', async () => {
    const { tournament, courts } = await createTournament();
    await api('POST', `/api/admin/tournaments/${tournament.id}/matches`, { courtId: courts[0].id, division: '합성 앞 경기', chungName: '합성 무', hongName: '합성 기' });
    const draw = makeDraw(four, { classes: 1, courts: [{ id: courts[0].id, name: courts[0].name }], rand: steady });

    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches })).body).toEqual({ inserted: 4 });
    const { results } = await env.DB.prepare('SELECT number, position FROM matches WHERE tournament_id = ? ORDER BY position').bind(tournament.id).all();
    expect(results).toEqual([101, 102, 103, 104, 105].map((n, i) => ({ number: String(n), position: i + 1 })));
  });

  it('없는 대회는 404, 빈 대진·다른 대회의 코트는 400', async () => {
    const { tournament, courts } = await createTournament();
    const other = await createTournament();
    const one = { key: 'a', courtId: courts[0].id, division: '합성 부문', chungName: '합성 갑', hongName: '합성 을' };

    expect((await api('POST', '/api/admin/tournaments/none/matches/draw', { matches: [one] })).status).toBe(404);
    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: [] })).status).toBe(400);
    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: 'x' })).status).toBe(400);
    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: [{ ...one, courtId: other.courts[0].id }] })).status).toBe(400);
    expect((await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: [one, { ...one }] })).status).toBe(400);
  });

  it('연결이 묶음 밖·뒤쪽을 가리키거나 한 칸에 둘이 들어오면 거절한다', async () => {
    const { tournament, courts } = await createTournament();
    const base = { courtId: courts[0].id, division: '합성 부문', chungName: '합성 갑', chungTeam: '', hongName: '합성 을', hongTeam: '' };
    const send = (matches) => api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches });
    expect((await send([{ ...base, key: 'a', next: { key: 'zz', slot: 'chung' } }])).status).toBe(400);
    expect((await send([{ ...base, key: 'b' }, { ...base, key: 'a', next: { key: 'b', slot: 'chung' } }])).status).toBe(400);
    const empty = { ...base, key: 'f', chungName: '', hongName: '' };
    expect((await send([{ ...base, key: 'a', next: { key: 'f', slot: 'chung' } }, { ...base, key: 'b', next: { key: 'f', slot: 'chung' } }, empty])).status).toBe(400);
  });
});

describe('C-138 C-139 승자 자동 진출', () => {
  it('준결승을 넣으면 승자는 결승, 패자는 3·4위전 칸에 들어가고, 고쳐서 승자가 바뀌면 칸도 바뀐다', async () => {
    const { semis, final, third } = await drawn();
    const [s1] = semis;
    expect((await result(s1.id, { resultType: 'RSC', winner: 'hong' })).status).toBe(200);
    expect(await row(final.id)).toMatchObject({ chung_name: s1.hong_name, chung_team: s1.hong_team });
    expect((await row(third.id)).chung_name).toBe(s1.chung_name);

    expect((await result(s1.id, { resultType: 'RSC', winner: 'chung' })).status).toBe(200);
    expect((await row(final.id)).chung_name).toBe(s1.chung_name);
    expect((await row(third.id)).chung_name).toBe(s1.hong_name);
  });

  it('다음 경기가 이미 시작했으면 승자를 바꾸는 고치기를 거절한다(승자가 같은 고치기는 된다)', async () => {
    const { semis, final } = await drawn();
    const [s1] = semis;
    await result(s1.id, { resultType: 'RSC', winner: 'hong' });
    await env.DB.prepare("UPDATE matches SET status = 'live' WHERE id = ?").bind(final.id).run();

    const refused = await result(s1.id, { resultType: 'RSC', winner: 'chung' });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain('다음 경기');
    expect((await result(s1.id, { resultType: 'RSC', winner: 'hong', note: '합성 메모' })).status).toBe(200);
  });

  it('승자 없는 결과면 다음 경기는 상대 부전승으로 끝나고 그 승자가 다시 올라간다', async () => {
    const { semis, final, third } = await drawn();
    const [s1, s2] = semis;
    await result(s1.id, { resultType: 'RSC', winner: 'chung' });
    expect((await result(s2.id, { resultType: 'DDQ', winner: null })).status).toBe(200);

    expect(await row(final.id)).toMatchObject({ status: 'done', chung_name: s1.chung_name });
    expect(JSON.parse((await row(final.id)).result)).toMatchObject({ resultType: 'BYE', winner: 'chung' });
    expect(JSON.parse((await row(third.id)).result)).toMatchObject({ resultType: 'BYE', winner: 'chung' });
  });

  it('자동 부전승을 관리자가 고치면 더는 자동이 아니다(그 뒤 진출이 덮어쓰지 않는다)', async () => {
    const { semis, final } = await drawn();
    const [s1, s2] = semis;
    await result(s1.id, { resultType: 'RSC', winner: 'chung' });
    await result(s2.id, { resultType: 'DDQ', winner: null });

    expect((await result(final.id, { resultType: 'WDR', winner: 'chung' })).status).toBe(200);
    expect(JSON.parse((await row(final.id)).result)).not.toHaveProperty('auto');
    expect((await result(s1.id, { resultType: 'RSC', winner: 'hong' })).status).toBe(409);
  });
});

describe('리뷰 반영 — 두 코트가 같은 결승 칸을 거의 같이 채운다', () => {
  it('오래된 계획을 늦게 써도 상대 쪽 칸을 지우지 않는다(바뀐 칸만 쓴다)', async () => {
    const { tournament, semis, final } = await drawn();
    const [s1, s2] = semis;
    const done = (id, winner) => env.DB.prepare("UPDATE matches SET status = 'done', result = ? WHERE id = ?").bind(JSON.stringify({ resultType: 'RSC', winner }), id).run();
    await done(s1.id, 'chung');
    const stale = planAdvance(await loadBracket(env.DB, tournament.id), s1.id, { now: 1 });   // 1코트가 읽음 — s2 는 아직
    await done(s2.id, 'hong');
    const fresh = planAdvance(await loadBracket(env.DB, tournament.id), s2.id, { now: 2 });
    await env.DB.batch(changeStatements(env.DB, fresh.changes));   // 2코트가 먼저 씀
    await env.DB.batch(changeStatements(env.DB, stale.changes));   // 1코트가 늦게 씀

    expect(await row(final.id)).toMatchObject({ chung_name: s1.chung_name, hong_name: s2.hong_name });
  });
});

describe('리뷰 반영 — 명단 읽기', () => {
  it('성별 칸이 객체 속성 이름(constructor 등)이어도 성별 오류로 알린다', () => {
    const { errors } = parseRoster([['이름', '학년', '성별', '몸무게'], ['합성 갑', '9', 'constructor', '50'], ['합성 을', '9', 'toString', '51']]);
    expect(errors.map((e) => e.line)).toEqual([2, 3]);
  });
});

describe('C-144 경기 목록에 다음 경기 연결이 실린다(대진표 보기)', () => {
  it('준결승은 결승(청·홍)과 3·4위전(패자)을 가리키고, 연결이 없는 경기는 null', async () => {
    const { tournament, semis, final, third } = await drawn();
    const { body } = await api('GET', `/api/admin/tournaments/${tournament.id}/matches`);
    const byId = new Map(body.matches.map((m) => [m.id, m]));

    expect(byId.get(semis[0].id)).toMatchObject({ next: { id: final.id, slot: 'chung' }, loserNext: { id: third.id, slot: 'chung' } });
    expect(byId.get(final.id)).toMatchObject({ next: null, loserNext: null });
  });
});

describe('C-145 선수 자리 바꾸기', () => {
  const swap = (a, b) => api('POST', '/api/admin/matches/swap', { a, b });

  it('두 경기의 칸을 한 번에 맞바꾸고, 같은 경기의 청·홍도 바꾼다', async () => {
    const { semis } = await drawn();
    const [s1, s2] = semis;

    expect((await swap({ matchId: s1.id, slot: 'chung' }, { matchId: s2.id, slot: 'hong' })).status).toBe(200);
    expect(await row(s1.id)).toMatchObject({ chung_name: s2.hong_name, chung_team: s2.hong_team, hong_name: s1.hong_name });
    expect(await row(s2.id)).toMatchObject({ hong_name: s1.chung_name, hong_team: s1.chung_team, chung_name: s2.chung_name });

    expect((await swap({ matchId: s2.id, slot: 'chung' }, { matchId: s2.id, slot: 'hong' })).status).toBe(200);
    expect(await row(s2.id)).toMatchObject({ chung_name: s1.chung_name, hong_name: s2.chung_name });
  });

  it('다음 경기 연결로 채워질 칸·시작한 경기·같은 칸·다른 대회·잘못된 칸은 거절하고 아무것도 바꾸지 않는다', async () => {
    const { semis, final } = await drawn();
    const other = await drawn();
    const [s1, s2] = semis;

    const fed = await swap({ matchId: s1.id, slot: 'chung' }, { matchId: final.id, slot: 'chung' });
    expect(fed.status).toBe(400);
    expect(fed.body.error.message).toContain('앞 경기');
    expect((await swap({ matchId: s1.id, slot: 'chung' }, { matchId: s1.id, slot: 'chung' })).status).toBe(400);
    expect((await swap({ matchId: s1.id, slot: 'chung' }, { matchId: other.semis[0].id, slot: 'chung' })).status).toBe(400);
    expect((await swap({ matchId: s1.id, slot: 'blue' }, { matchId: s2.id, slot: 'hong' })).status).toBe(400);
    expect((await swap({ matchId: 'none', slot: 'chung' }, { matchId: s2.id, slot: 'hong' })).status).toBe(404);
    await env.DB.prepare("UPDATE matches SET status = 'live' WHERE id = ?").bind(s2.id).run();
    expect((await swap({ matchId: s1.id, slot: 'chung' }, { matchId: s2.id, slot: 'hong' })).status).toBe(409);

    expect(await row(s1.id)).toMatchObject({ chung_name: s1.chung_name });
    expect(await row(s2.id)).toMatchObject({ hong_name: s2.hong_name });
  });
  it('C-148 칸에 기대한 이름·소속(화면에서 본 값)을 실어 보내면 지금 값과 다를 때 409 — 그 사이 바뀐 칸을 [되돌리기]로 덮지 않는다', async () => {
    const { semis } = await drawn();
    const [s1, s2] = semis;
    const seen = (r, slot) => ({ matchId: r.id, slot, name: r[`${slot}_name`], team: r[`${slot}_team`] });
    await env.DB.prepare("UPDATE matches SET chung_name = '합성 끼어듦' WHERE id = ?").bind(s1.id).run();   // 다른 화면에서 고침

    const stale = await swap(seen(s1, 'chung'), seen(s2, 'hong'));

    expect(stale.status).toBe(409);
    expect(await row(s2.id)).toMatchObject({ hong_name: s2.hong_name });
    const fresh = await swap({ ...seen(s1, 'chung'), name: '합성 끼어듦' }, seen(s2, 'hong'));
    expect(fresh.status).toBe(200);
    expect(await row(s2.id)).toMatchObject({ hong_name: '합성 끼어듦' });
    expect((await swap({ matchId: s1.id, slot: 'chung', name: 3 }, seen(s2, 'hong'))).status).toBe(400);   // 기대 값은 글자만
  });

  it('감사 기록에 상대 경기와 두 칸을 남긴다(선수 이름은 남기지 않는다)', async () => {
    const { semis } = await drawn();
    const [s1, s2] = semis;
    await swap({ matchId: s1.id, slot: 'chung' }, { matchId: s2.id, slot: 'hong' });

    const audit = await env.DB.prepare("SELECT target, detail FROM audit WHERE action = 'match.swap' AND target = ?").bind(s1.id).first();
    expect(JSON.parse(audit.detail)).toEqual({ slot: 'chung', with: s2.id, withSlot: 'hong' });
    expect(audit.detail).not.toContain('합성');
  });
});
