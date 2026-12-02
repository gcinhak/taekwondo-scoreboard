// 승자 자동 진출 계획(PRD F-09, C-138, C-139) — src/lib/advance.js 의 순수 부분. D1 없이 경기 줄 지도로 본다. 합성 이름만.
import { describe, expect, it } from 'vitest';
import { planAdvance } from '../src/lib/advance.js';

const NOW = 1_800_000_000_000;
const blank = { chungName: '', chungTeam: '', hongName: '', hongTeam: '' };
const m = (id, fields = {}) => ({ id, courtId: 'c1', status: 'pending', result: null, endedAt: null, next: null, loserNext: null, ...blank, ...fields });
const done = (winner, resultType = 'RSC') => ({ status: 'done', result: { resultType, winner } });
const named = (chung, hong) => ({ chungName: chung, chungTeam: `${chung}반`, hongName: hong, hongTeam: `${hong}반` });

/** 4명 대진 — 준결승 s1·s2 → 결승 f(청·홍), 패자는 3·4위전 t(청·홍). */
function four(s1 = {}, s2 = {}, extra = {}) {
  const rows = [
    m('s1', { ...named('합성 갑', '합성 을'), next: { id: 'f', slot: 'chung' }, loserNext: { id: 't', slot: 'chung' }, ...s1 }),
    m('s2', { ...named('합성 병', '합성 정'), next: { id: 'f', slot: 'hong' }, loserNext: { id: 't', slot: 'hong' }, ...s2 }),
    m('f', extra.f), m('t', extra.t),
  ];
  return new Map(rows.map((r) => [r.id, r]));
}
const byId = (plan) => Object.fromEntries(plan.changes.map((c) => [c.id, c]));

describe('C-138 승자·패자가 다음 경기 칸으로', () => {
  it('준결승 승자는 결승 칸에, 패자는 3·4위전 칸에 들어간다', () => {
    const plan = planAdvance(four(done('hong')), 's1', { now: NOW });

    expect(plan.conflict).toBeNull();
    expect(byId(plan).f).toMatchObject({ chungName: '합성 을', chungTeam: '합성 을반', status: 'pending' });
    expect(byId(plan).t).toMatchObject({ chungName: '합성 갑', status: 'pending' });
  });

  it('확정을 되돌리면(끝나지 않은 경기) 다음 경기 칸을 비운다', () => {
    const rows = four({ status: 'live' }, {}, { f: { chungName: '합성 을', chungTeam: '합성 을반' }, t: { chungName: '합성 갑', chungTeam: '합성 갑반' } });

    const plan = planAdvance(rows, 's1', { now: NOW });

    expect(byId(plan).f).toMatchObject({ chungName: '', chungTeam: '' });
    expect(byId(plan).t.chungName).toBe('');
  });

  it('칸이 이미 그대로면 바꿀 것이 없다', () => {
    const rows = four(done('chung'), {}, { f: { chungName: '합성 갑', chungTeam: '합성 갑반' }, t: { chungName: '합성 을', chungTeam: '합성 을반' } });

    expect(planAdvance(rows, 's1', { now: NOW }).changes).toEqual([]);
  });

  it('연결이 없는 경기는 아무것도 바꾸지 않는다', () => {
    expect(planAdvance(new Map([['x', m('x', done('chung'))]]), 'x', { now: NOW })).toEqual({ changes: [], conflict: null });
  });
});

describe('C-139 승자 없는 결과 → 상대 부전승', () => {
  it('한 준결승이 승자 없음이면 결승·3·4위전은 다른 준결승 선수의 부전승으로 끝난다', () => {
    const rows = four(done('chung'), done(null, 'DDQ'), { f: { chungName: '합성 갑', chungTeam: '합성 갑반' }, t: { chungName: '합성 을', chungTeam: '합성 을반' } });

    const plan = byId(planAdvance(rows, 's2', { now: NOW }));

    expect(plan.f).toMatchObject({ status: 'done', result: { resultType: 'BYE', winner: 'chung', auto: true }, endedAt: NOW, hongName: '' });
    expect(plan.t).toMatchObject({ status: 'done', result: { resultType: 'BYE', winner: 'chung', auto: true } });
  });

  it('부전승 칸이 먼저 정해지고 상대 칸이 나중에 차도 부전승으로 끝난다', () => {
    const rows = four(done('hong'), done(null, 'DDQ'));

    expect(byId(planAdvance(rows, 's1', { now: NOW })).f).toMatchObject({ status: 'done', chungName: '합성 을', result: { winner: 'chung' } });
  });

  it('두 칸 모두 부전승이면 승자 없는 부전승으로 끝나고, 그다음 경기도 부전승으로 이어진다', () => {
    const rows = new Map([
      ['a', m('a', { ...named('합성 갑', '합성 을'), ...done(null, 'DDQ'), next: { id: 'x', slot: 'chung' } })],
      ['b', m('b', { ...named('합성 병', '합성 정'), ...done(null, 'DWR'), next: { id: 'x', slot: 'hong' } })],
      ['x', m('x', { next: { id: 'y', slot: 'chung' } })],
      ['y', m('y', { hongName: '합성 무', hongTeam: '합성 무반' })],
    ]);

    const plan = byId(planAdvance(rows, 'b', { now: NOW }));

    expect(plan.x).toMatchObject({ status: 'done', result: { resultType: 'BYE', winner: null } });
    expect(plan.y).toMatchObject({ status: 'done', result: { resultType: 'BYE', winner: 'hong' } });
  });

  it('부전승을 만든 결과를 되돌리면 자동으로 끝낸 경기를 시작 전으로 되돌리고 그 뒤 칸도 비운다', () => {
    const auto = { status: 'done', result: { resultType: 'BYE', winner: 'chung', auto: true }, endedAt: NOW };
    const rows = new Map([
      ...four(done('chung'), { status: 'live' }, { f: { chungName: '합성 갑', chungTeam: '합성 갑반', ...auto, next: { id: 'z', slot: 'hong' } } }),
      ['z', m('z', { chungName: '합성 무', chungTeam: '', hongName: '합성 갑', hongTeam: '합성 갑반' })],
    ]);

    const plan = byId(planAdvance(rows, 's2', { now: NOW }));

    expect(plan.f).toMatchObject({ status: 'pending', result: null, endedAt: null, chungName: '합성 갑' });
    expect(plan.z).toMatchObject({ hongName: '', chungName: '합성 무' });
  });
});

describe('C-139 시작한 다음 경기는 건드리지 않는다', () => {
  const started = { f: { status: 'live', chungName: '합성 갑', chungTeam: '합성 갑반' } };

  it('다음 경기가 시작했는데 칸이 바뀌어야 하면 conflict 로 그 경기를 알린다', () => {
    expect(planAdvance(four(done('hong'), {}, started), 's1', { now: NOW })).toEqual({ changes: [], conflict: 'f' });
  });

  it('칸이 그대로면(승자가 같다) 시작한 경기가 있어도 된다', () => {
    const plan = planAdvance(four(done('chung'), {}, started), 's1', { now: NOW });

    expect(plan.conflict).toBeNull();
    expect(byId(plan).t.chungName).toBe('합성 을');
  });

  it('skipConflicts 면 시작한 경기만 건너뛰고 나머지는 바꾼다(코트 확정 — 되돌릴 수 없는 쪽)', () => {
    const plan = planAdvance(four(done('hong'), {}, started), 's1', { now: NOW, skipConflicts: true });

    expect(plan.conflict).toBeNull();
    expect(Object.keys(byId(plan))).toEqual(['t']);
  });

  it('사람이 고친 끝난 경기(자동 부전승이 아닌)도 시작한 경기로 본다', () => {
    const edited = { f: { ...done('chung'), chungName: '합성 갑', chungTeam: '합성 갑반' } };

    expect(planAdvance(four(done('hong'), {}, edited), 's1', { now: NOW }).conflict).toBe('f');
  });
});
