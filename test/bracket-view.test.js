// 대진표 보기 배치(public/shared/bracket-view.js) — PRD F-09, C-144. 경기 목록(matchView 모양)을 대진마다 열·세로 위치로. 합성 이름만.
import { describe, expect, it } from 'vitest';
import { makeDraw } from '../public/shared/bracket.js';
import { bracketsOf, inPlayOrder, inRoundOrder, nextPendingId, podium, podiumRows, standings } from '../public/shared/bracket-view.js';

const COURTS = [{ id: 'c1', name: '1코트', position: 1 }, { id: 'c2', name: '2코트', position: 2 }];
const people = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ name: `합성 선수${i + 1}`, grade: '9학년', sex: '남자', weight: 40 + i, team: '', ...extra }));
const steady = () => 0.37;

/** makeDraw 경기 → 관리 API 의 경기 목록 모양(id·number·status·next{id}). */
function listed(draw) {
  return draw.matches.map((m, i) => ({
    id: m.key, number: String(101 + i), courtId: m.courtId, division: m.division, status: 'pending', result: null,
    chungName: m.chungName, chungTeam: m.chungTeam, hongName: m.hongName, hongTeam: m.hongTeam,
    next: m.next ? { id: m.next.key, slot: m.next.slot } : null, loserNext: m.loserNext ? { id: m.loserNext.key, slot: m.loserNext.slot } : null,
  }));
}
const nodeOf = (b, round) => b.nodes.filter((n) => n.round === round);

describe('C-144 대진표 배치', () => {
  it('연결로 이어진 경기가 한 대진 — 이름은 회전을 뺀 부문, 연결 없는 경기는 빠진다', () => {
    const draw = makeDraw([...people(8), ...people(4, { sex: '여자' })], { classes: 1, courts: COURTS, rand: steady });
    const loose = { id: 'x', number: '999', courtId: 'c1', division: '합성 번외', status: 'pending', next: null, loserNext: null };

    const brackets = bracketsOf([...listed(draw), loose]);

    expect(brackets.map((b) => [b.title, b.nodes.length])).toEqual([['9학년 남자', 8], ['9학년 여자', 4]]);
    expect(brackets[0]).toMatchObject({ courtId: draw.matches.find((m) => m.division.startsWith('9학년 남자')).courtId, done: 0, total: 8 });
  });

  it('8명 — 8강·준결승·결승이 0·1·2열, 경기는 들어오는 두 경기의 가운데, 3·4위전은 결승 열의 아래', () => {
    const [b] = bracketsOf(listed(makeDraw(people(8), { classes: 1, courts: COURTS, rand: steady })));

    expect(b.columns).toEqual(['8강', '준결승', '결승']);
    expect(nodeOf(b, '8강').map((n) => [n.col, n.y])).toEqual([[0, 1], [0, 3], [0, 5], [0, 7]]);
    expect(nodeOf(b, '준결승').map((n) => [n.col, n.y])).toEqual([[1, 2], [1, 6]]);
    expect(nodeOf(b, '결승').map((n) => [n.col, n.y])).toEqual([[2, 4]]);
    const [third] = nodeOf(b, '3·4위전');
    expect(third.col).toBe(2);
    expect(third.y).toBeGreaterThan(b.height - 2);
    expect(b.edges).toHaveLength(6);   // 승자 연결만(패자 → 3·4위전은 칸 글로)
  });

  it('부전승 칸(들어오는 경기 없음)은 한 칸 높이 — 5명이면 8강 한 경기, 준결승 둘은 같은 열', () => {
    const [b] = bracketsOf(listed(makeDraw(people(5), { classes: 1, courts: COURTS, rand: steady })));

    expect(nodeOf(b, '8강')).toHaveLength(1);
    expect(new Set(nodeOf(b, '준결승').map((n) => n.col))).toEqual(new Set([1]));
    expect(nodeOf(b, '결승')[0].col).toBe(2);
  });

  it('칸마다 기다리는 경기 — 결승 청은 첫 준결승 승자, 3·4위전 홍은 둘째 준결승 패자', () => {
    const [b] = bracketsOf(listed(makeDraw(people(4), { classes: 1, courts: COURTS, rand: steady })));
    const [s1, s2] = nodeOf(b, '준결승').map((n) => n.match);

    expect(nodeOf(b, '결승')[0].waits).toEqual({ chung: { number: s1.number, who: '승자' }, hong: { number: s2.number, who: '승자' } });
    expect(nodeOf(b, '3·4위전')[0].waits.hong).toEqual({ number: s2.number, who: '패자' });
  });

  it('끝난 경기 수를 센다', () => {
    const list = listed(makeDraw(people(4), { classes: 1, courts: COURTS, rand: steady }));
    const done = list.map((m, i) => (i === 0 ? { ...m, status: 'done', result: { resultType: 'RSC', winner: 'chung' } } : m));

    expect(bracketsOf(done)[0]).toMatchObject({ done: 1, total: 4 });
  });
});

describe('대진별 묶어 보기 — 회전 순서와 순위(2026-12-02 사용자 요청)', () => {
  const finish = (list, number, winner) => list.map((m) => (m.number === number ? { ...m, status: 'done', result: { resultType: 'PTF', winner } } : m));
  /** 결과를 넣고 이긴·진 선수를 다음 칸에 채운다(서버의 자동 진출을 흉내). */
  function play(list, number, winner) {
    let out = finish(list, number, winner);
    const m = out.find((x) => x.number === number);
    const lose = winner === 'chung' ? 'hong' : 'chung';
    for (const [link, side] of [[m.next, winner], [m.loserNext, lose]]) {
      if (!link) continue;
      out = out.map((x) => (x.id === link.id ? { ...x, [`${link.slot}Name`]: m[`${side}Name`], [`${link.slot}Team`]: m[`${side}Team`] } : x));
    }
    return out;
  }

  it('묶음 안의 차례는 회전 순서 — 준결승, 3·4위전, 결승', () => {
    const [b] = bracketsOf(listed(makeDraw(people(4), { classes: 1, courts: COURTS, rand: steady })));
    expect(inRoundOrder(b).map((n) => n.round)).toEqual(['준결승', '준결승', '3·4위전', '결승']);
  });

  it('모두 끝나면 1~4위, 끝나기 전에는 null', () => {
    let list = listed(makeDraw(people(4), { classes: 1, courts: COURTS, rand: steady }));
    const [s1, s2] = list.filter((m) => m.division.endsWith('준결승'));
    const third = list.find((m) => m.division.endsWith('3·4위전'));
    const final = list.find((m) => m.division.endsWith(' 결승'));
    expect(standings(bracketsOf(list)[0])).toBeNull();
    list = play(play(list, s1.number, 'chung'), s2.number, 'hong');
    list = play(list, third.number, 'hong');
    expect(standings(bracketsOf(list)[0])).toBeNull();   // 결승 전
    list = play(list, final.number, 'hong');

    expect(standings(bracketsOf(list)[0])).toEqual([
      { rank: 1, name: s2.hongName, team: s2.hongTeam }, { rank: 2, name: s1.chungName, team: s1.chungTeam },
      { rank: 3, name: s2.chungName, team: s2.chungTeam }, { rank: 4, name: s1.hongName, team: s1.hongTeam },
    ]);
  });

  it('3·4위전이 없으면 두 준결승 패자가 공동 3위', () => {
    let list = listed(makeDraw(people(4), { classes: 1, courts: COURTS, rand: steady, thirdPlace: false }));
    const [s1, s2] = list.filter((m) => m.division.endsWith('준결승'));
    const final = list.find((m) => m.division.endsWith(' 결승'));
    list = play(play(play(list, s1.number, 'chung'), s2.number, 'chung'), final.number, 'chung');

    expect(standings(bracketsOf(list)[0]).map((r) => [r.rank, r.name])).toEqual([[1, s1.chungName], [2, s2.chungName], [3, s1.hongName], [3, s2.hongName]]);
  });
});

describe('C-158 시상 순위 모아 보기 (2026-12-02 걸어 보기 개선)', () => {
  /** 남자 4명 대진은 끝까지(결승 홍 승, 3·4위전 청 승), 여자 4명 대진은 진행 중. */
  function finished() {
    const matches = listed(makeDraw([...people(4), ...people(4, { sex: '여자' })], { classes: 1, courts: COURTS, rand: steady }));
    const done = (m, winner, names = {}) => ({ ...m, ...names, status: 'done', result: { resultType: 'PTF', winner } });
    return matches.map((m) => {
      if (!m.division.startsWith('9학년 남자')) return m;
      if (m.division.endsWith(' 결승')) return done(m, 'hong', { chungName: '합성 결승청', chungTeam: '1반', hongName: '합성 결승홍', hongTeam: '2반' });
      if (m.division.endsWith('3·4위전')) return done(m, 'chung', { chungName: '합성 셋청', chungTeam: '3반', hongName: '합성 셋홍', hongTeam: '' });
      return done(m, 'chung');
    });
  }

  it('대진마다 이름·진행(끝/전체)·순위 — 끝나지 않은 대진은 순위 없음', () => {
    expect(podium(finished()).map((b) => [b.title, `${b.done}/${b.total}`, b.ranks?.map((r) => `${r.rank}위 ${r.name}`) ?? null])).toEqual([
      ['9학년 남자', '4/4', ['1위 합성 결승홍', '2위 합성 결승청', '3위 합성 셋청', '4위 합성 셋홍']],
      ['9학년 여자', '0/4', null],
    ]);
  });

  it('내려받기 줄 — 머리글(대진·순위·이름·소속)과 끝난 대진의 순위만', () => {
    expect(podiumRows(finished())).toEqual([
      ['대진', '순위', '이름', '소속'],
      ['9학년 남자', '1위', '합성 결승홍', '2반'], ['9학년 남자', '2위', '합성 결승청', '1반'],
      ['9학년 남자', '3위', '합성 셋청', '3반'], ['9학년 남자', '4위', '합성 셋홍', ''],
    ]);
  });
});

describe('C-173 코트 전체 대진표 — 진행 순서와 다음 경기(2026-12-03 사용자 요청)', () => {
  /** 한 코트의 진행 순서(position)를 붙인다 — 목록은 남자 대진이 먼저지만 진행은 여자 대진을 앞에(목록 차례와 진행 순서가 다르게). */
  function onOneCourt() {
    const list = listed(makeDraw([...people(4), ...people(4, { sex: '여자' })], { classes: 1, courts: [COURTS[0]], rand: steady }));
    const played = [...list.filter((m) => m.division.startsWith('9학년 여자')), ...list.filter((m) => m.division.startsWith('9학년 남자'))];
    return list.map((m) => ({ ...m, courtId: 'c1', position: played.indexOf(m) + 1 }));
  }

  it('대진은 그 대진의 가장 앞 경기의 진행 순서대로', () => {
    const list = onOneCourt();

    expect(bracketsOf(list).map((b) => b.title)).toEqual(['9학년 남자', '9학년 여자']);   // 목록 차례
    expect(inPlayOrder(bracketsOf(list)).map((b) => b.title)).toEqual(['9학년 여자', '9학년 남자']);
  });

  it('다음 경기는 그 코트의 시작 전 경기 가운데 진행 순서가 가장 앞 — 진행 중·끝난 경기와 다른 코트는 건너뛴다', () => {
    const list = onOneCourt().sort((a, b) => a.position - b.position);
    const [first, second, third] = list;
    const other = { ...list[4], id: 'elsewhere', courtId: 'c2', position: 0 };
    const played = [{ ...first, status: 'done' }, { ...second, status: 'live' }, ...list.slice(2), other];

    expect(nextPendingId(played, 'c1')).toBe(third.id);
    expect(nextPendingId(played, 'c2')).toBe('elsewhere');
    expect(nextPendingId(played.map((m) => ({ ...m, status: 'done' })), 'c1')).toBeNull();
  });
});
