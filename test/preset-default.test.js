// 대회 기본 규칙 고르기와 규칙의 [사용] 켜고 끄기(PRD F-02, C-150·C-151 — 2026-12-02 사용자 요청). 합성 이름만.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { makeDraw } from '../public/shared/bracket.js';
import { api, createTournament } from './admin-helpers.js';

const presetsOf = async (id) => (await api('GET', `/api/admin/tournaments/${id}`)).body.presets;
const named = (presets, name) => presets.find((p) => p.name === name);
const addMatch = (tournamentId, courtId, extra = {}) => api('POST', `/api/admin/tournaments/${tournamentId}/matches`, { courtId, division: '합성 부문', chungName: '합성 청', hongName: '합성 홍', ...extra });
const presetOfMatch = async (id) => (await env.DB.prepare('SELECT preset_id FROM matches WHERE id = ?').bind(id).first()).preset_id;
const idOf = (res) => res.body.match?.id ?? res.body.id;

async function setup() {
  const { tournament, courts } = await createTournament();
  const presets = await presetsOf(tournament.id);
  return { tournament, court: courts[0], wt: named(presets, 'WT 2026-06'), kta: named(presets, 'KTA 2026') };
}

describe('C-150 대회 기본 규칙 바꾸기', () => {
  it('새 대회의 기본은 WT, 규칙은 모두 사용 — 기본을 KTA 로 바꾸면 규칙을 비운 새 경기가 KTA 를 쓴다', async () => {
    const { tournament, court, wt, kta } = await setup();
    expect([wt.isDefault, wt.inUse, kta.isDefault, kta.inUse]).toEqual([true, true, false, true]);

    const res = await api('PUT', `/api/admin/presets/${kta.id}/default`, { moveMatches: false });

    expect(res).toMatchObject({ status: 200, body: { moved: 0 } });
    const after = await presetsOf(tournament.id);
    expect([named(after, 'WT 2026-06').isDefault, named(after, 'KTA 2026').isDefault]).toEqual([false, true]);
    expect(await presetOfMatch(idOf(await addMatch(tournament.id, court.id)))).toBe(kta.id);
  });

  it('함께 바꾸기 — 옛 기본을 쓰는 시작 전 경기만 새 기본으로, 시작한 경기·다른 규칙 경기는 그대로', async () => {
    const { tournament, court, wt, kta } = await setup();
    const mid = (await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, { ...wt.rules, id: undefined, name: '합성 중등부' })).body.preset;
    const ids = [];
    for (const extra of [{}, {}, { presetId: mid.id }]) ids.push(idOf(await addMatch(tournament.id, court.id, extra)));
    await env.DB.prepare("UPDATE matches SET status = 'live' WHERE id = ?").bind(ids[1]).run();

    const res = await api('PUT', `/api/admin/presets/${kta.id}/default`, { moveMatches: true });

    expect(res.body.moved).toBe(1);
    expect(await Promise.all(ids.map(presetOfMatch))).toEqual([kta.id, wt.id, mid.id]);
    const audit = await env.DB.prepare("SELECT detail FROM audit WHERE action = 'preset.default' AND target = ?").bind(kta.id).first();
    expect(JSON.parse(audit.detail)).toEqual({ from: wt.id, moved: 1 });
  });

  it('꺼 둔 규칙을 기본으로 하면 사용도 켜진다, 잘못된 값·없는 규칙은 거절', async () => {
    const { tournament, kta } = await setup();
    await api('PUT', `/api/admin/presets/${kta.id}/use`, { inUse: false });

    expect((await api('PUT', `/api/admin/presets/${kta.id}/default`, { moveMatches: false })).status).toBe(200);
    expect(named(await presetsOf(tournament.id), 'KTA 2026')).toMatchObject({ isDefault: true, inUse: true });
    expect((await api('PUT', `/api/admin/presets/${kta.id}/default`, { moveMatches: 'yes' })).status).toBe(400);
    expect((await api('PUT', '/api/admin/presets/none/default', { moveMatches: false })).status).toBe(404);
  });

  it('함께 바꾸기인데 옮길 경기가 없거나 이미 기본인 규칙을 다시 고르면 0개 — 감사 기록은 그대로 남는다', async () => {
    const { wt, kta } = await setup();

    expect((await api('PUT', `/api/admin/presets/${kta.id}/default`, { moveMatches: true })).body.moved).toBe(0);
    expect((await api('PUT', `/api/admin/presets/${kta.id}/default`, { moveMatches: true })).body.moved).toBe(0);

    const { results } = await env.DB.prepare("SELECT detail FROM audit WHERE action = 'preset.default' AND target = ? ORDER BY at, rowid").bind(kta.id).all();
    expect(results.map((r) => JSON.parse(r.detail))).toEqual([{ from: wt.id, moved: 0 }, { from: kta.id, moved: 0 }]);
  });
});

describe('C-151 규칙 [사용] 켜고 끄기', () => {
  it('끈 규칙을 단체전 규칙으로 고른 대진은 넣지 않는다(400)', async () => {
    const { tournament, courts } = await createTournament();
    const kta = named(await presetsOf(tournament.id), 'KTA 2026');
    await api('PUT', `/api/admin/presets/${kta.id}/use`, { inUse: false });
    const four = ['갑', '을', '병', '정'].map((n, i) => ({ name: `합성 ${n}`, grade: '9학년', sex: '남자', weight: 50 + i, team: '' }));
    const draw = makeDraw(four, { classes: 1, courts: courts.map((c) => ({ id: c.id, name: c.name })), rand: () => 0.42 });

    const res = await api('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches.map((m) => ({ ...m, presetId: kta.id })) });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('사용하지 않는 규칙');
  });

  it('끈 규칙은 새 경기·파일에 쓸 수 없고, 이미 그 규칙인 경기는 고쳐도 그대로 둔다', async () => {
    const { tournament, court, kta } = await setup();
    const keptId = idOf(await addMatch(tournament.id, court.id, { presetId: kta.id }));

    expect((await api('PUT', `/api/admin/presets/${kta.id}/use`, { inUse: false })).status).toBe(200);

    expect(named(await presetsOf(tournament.id), 'KTA 2026').inUse).toBe(false);
    expect((await addMatch(tournament.id, court.id, { presetId: kta.id })).status).toBe(400);
    const file = await api('POST', `/api/admin/tournaments/${tournament.id}/matches/import`, { rows: [['', '1코트', '합성 부문', '합성 청', '', '합성 홍', '', 'KTA 2026']], dryRun: true });
    expect(file.body.errors[0].message).toContain('사용하지 않는 규칙입니다');
    expect((await api('PUT', `/api/admin/matches/${keptId}`, { courtId: court.id, division: '합성 고친 부문', chungName: '합성 청', hongName: '합성 홍' })).status).toBe(200);
    expect(await presetOfMatch(keptId)).toBe(kta.id);
  });

  it('기본 규칙은 끌 수 없다, 잘못된 값은 거절', async () => {
    const { wt, kta } = await setup();

    expect((await api('PUT', `/api/admin/presets/${wt.id}/use`, { inUse: false })).status).toBe(409);
    expect((await api('PUT', `/api/admin/presets/${kta.id}/use`, { inUse: 1 })).status).toBe(400);
    expect((await api('PUT', '/api/admin/presets/none/use', { inUse: true })).status).toBe(404);
  });
});

describe('C-153 규칙의 체급표 — 저장과 옛 대회', () => {
  it('새 대회의 공식 규칙에는 체급표가 있고, 체급표 없이 저장된 옛 공식 규칙은 읽을 때 공식 체급표로 채운다', async () => {
    const { tournament, wt, kta } = await setup();
    expect(wt.rules.weightClasses.male).toEqual([45, 48, 51, 55, 59, 63, 68, 73, 78]);
    await env.DB.prepare("UPDATE presets SET rules = json_remove(rules, '$.weightClasses') WHERE tournament_id = ?").bind(tournament.id).run();

    const after = await presetsOf(tournament.id);

    expect(named(after, 'WT 2026-06').rules.weightClasses.female).toEqual([42, 44, 46, 49, 52, 55, 59, 63, 68]);
    expect(named(after, 'KTA 2026').rules.weightClasses.male).toEqual(kta.rules.weightClasses.male);
  });

  it('규칙을 만들 때 체급표를 함께 저장하고, 틀린 체급표는 칸 오류(weightClasses)', async () => {
    const { tournament, wt } = await setup();
    const made = await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, { ...wt.rules, id: undefined, name: '합성 중등부', weightClasses: { male: [41, 45], female: [40] } });
    expect(made.body.preset.rules.weightClasses).toEqual({ male: [41, 45], female: [40] });

    const bad = await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, { ...wt.rules, id: undefined, name: '합성 틀림', weightClasses: { male: [45, 41], female: [] } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.weightClasses).toBe('남자 체급은 가벼운 것부터 겹치지 않게 적습니다.');
  });
});
