import { describe, expect, it } from 'vitest';
import { KTA_2026, WT_2026_06 } from '../public/shared/preset.js';
import {
  activeEvents, canUsePassive, decideMatch, decideRound, tallyRound,
} from '../public/shared/tally.js';

// 이벤트 만들기 도우미 — 경기 기록의 단위(계획 Task 4)
let seq = 0;
const nextId = () => `e${(seq += 1)}`;
const score = (color, tech, { turn = false, round = 1 } = {}) => ({ kind: 'score', id: nextId(), round, color, tech, turn });
const penalty = (color, { passive = false, round = 1 } = {}) => ({ kind: 'penalty', id: nextId(), round, color, passive });
const turnOf = (s) => ({ kind: 'turn', id: nextId(), round: s.round, color: s.color, scoreId: s.id });
const cancel = (target) => ({ kind: 'cancel', id: nextId(), targetId: target.id });
const times = (n, make) => Array.from({ length: n }, make);

const decide = (events, { timeUp = true, preset = WT_2026_06, round = 1 } = {}) =>
  decideRound(tallyRound(events, round, preset), preset, { timeUp });
const points = (events, preset = WT_2026_06) => {
  const t = tallyRound(events, 1, preset);
  return [t.chung.score, t.hong.score];
};

describe('득점 (§5.2)', () => {
  it('C-01 다섯 기술의 점수가 1·2·3·4·6이다', () => {
    const cases = [
      [score('chung', 'punch'), 1], [score('chung', 'body'), 2], [score('chung', 'head'), 3],
      [score('chung', 'body', { turn: true }), 4], [score('chung', 'head', { turn: true }), 6],
    ];

    for (const [event, expected] of cases) expect(points([event])[0]).toBe(expected);
  });

  it('회전 가산 이벤트는 그 득점을 두 배로 만든다 (J-03)', () => {
    const kick = score('chung', 'head');

    expect(points([kick, turnOf(kick)])).toEqual([6, 0]);
  });

  it('주먹에는 회전이 붙지 않는다', () => {
    const punch = score('chung', 'punch');

    expect(points([punch, turnOf(punch)])).toEqual([1, 0]);
    expect(points([score('chung', 'punch', { turn: true })])).toEqual([1, 0]);
  });
});

describe('감점 (§5.3)', () => {
  it('C-02 감점 1회에 감점 수 +1, 상대 +1이다', () => {
    const t = tallyRound([penalty('hong')], 1, WT_2026_06);

    expect(t.hong.penalties).toBe(1);
    expect(t.chung.score).toBe(1);
    expect(t.chung.penaltyPoints).toBe(1);
  });

  it('TC-13 소극적 행위 감점은 감점 수 +1, 상대 +2', () => {
    const t = tallyRound([penalty('hong', { passive: true })], 1, WT_2026_06);

    expect(t.hong.penalties).toBe(1);
    expect(t.chung.score).toBe(2);
  });

  it('TC-25 KTA 2026에서는 소극적 행위 표시가 있어도 상대 +1이다', () => {
    expect(points([penalty('hong', { passive: true })], KTA_2026)).toEqual([1, 0]);
  });

  it('C-03 TC-13 TC-14 2점 감점 선택지는 남은 10초 이하에서만 나온다', () => {
    expect(canUsePassive(WT_2026_06, 8_000)).toBe(true);
    expect(canUsePassive(WT_2026_06, 10_000)).toBe(true);
    expect(canUsePassive(WT_2026_06, 10_001)).toBe(false);
    expect(canUsePassive(WT_2026_06, 11_000)).toBe(false);
    expect(canUsePassive(WT_2026_06, 0)).toBe(true); // 시계 만료 뒤 포함(R-21)
  });

  it('C-03 TC-25 설정을 끄면 2점 감점 선택지가 나오지 않는다', () => {
    expect(canUsePassive(KTA_2026, 8_000)).toBe(false);
  });

  it('TC-21 2점 감점 1회 + 1점 감점 4회 → 감점 5회로 상대 라운드 승, 상대는 감점으로 6점', () => {
    const events = [penalty('hong', { passive: true }), ...times(4, () => penalty('hong'))];

    const t = tallyRound(events, 1, WT_2026_06);

    expect(t.hong.penalties).toBe(5);
    expect(t.chung.penaltyPoints).toBe(6);
    expect(decide(events, { timeUp: false })).toEqual({ outcome: 'winner', winner: 'chung', reason: 'penalty' });
  });
});

describe('라운드 승자 (§5.4)', () => {
  it('TC-01 시간 만료, 청 5 : 홍 3 → 청 라운드 승(점수)', () => {
    const events = [score('chung', 'head'), score('chung', 'body'), score('hong', 'head')];

    expect(decide(events)).toEqual({ outcome: 'winner', winner: 'chung', reason: 'points' });
  });

  it('시간이 남았고 조기 종료 조건이 없으면 승자를 제시하지 않는다', () => {
    expect(decide([score('chung', 'head')], { timeUp: false })).toBeNull();
  });

  it('TC-02 청 12:0에서 청 머리 3 → 15:0, 청 라운드 승(점수차)', () => {
    const before = times(4, () => score('chung', 'head'));

    expect(decide(before, { timeUp: false })).toBeNull();
    expect(decide([...before, score('chung', 'head')], { timeUp: false }))
      .toEqual({ outcome: 'winner', winner: 'chung', reason: 'gap' });
  });

  it('TC-03 청 13:0에서 머리 회전 6 → 19:0, 기준을 넘어도 같다', () => {
    const before = [...times(3, () => score('chung', 'head')), ...times(2, () => score('chung', 'body'))];
    const events = [...before, score('chung', 'head', { turn: true })];

    expect(points(events)).toEqual([19, 0]);
    expect(decide(events, { timeUp: false })).toMatchObject({ winner: 'chung', reason: 'gap' });
  });

  it('TC-04 청 14:0은 멈추지 않고, 홍 감점으로 15:0이 되면 점수차 승', () => {
    const before = [...times(4, () => score('chung', 'head')), score('chung', 'body')];

    expect(points(before)).toEqual([14, 0]);
    expect(decide(before, { timeUp: false })).toBeNull();
    expect(decide([...before, penalty('hong')], { timeUp: false })).toMatchObject({ winner: 'chung', reason: 'gap' });
  });

  it('홍이 15점 앞서면 홍 라운드 승(점수차)', () => {
    expect(decide(times(5, () => score('hong', 'head')), { timeUp: false })).toMatchObject({ winner: 'hong', reason: 'gap' });
  });

  it('TC-05 C-04 감점 4회는 제시 없음, 5회째에 상대 라운드 승(감점)', () => {
    const four = times(4, () => penalty('hong'));

    expect(decide(four, { timeUp: false })).toBeNull();
    expect(decide([...four, penalty('hong')], { timeUp: false }))
      .toEqual({ outcome: 'winner', winner: 'chung', reason: 'penalty' });
  });

  it('청이 감점 한도에 닿으면 홍 라운드 승', () => {
    expect(decide(times(5, () => penalty('chung')), { timeUp: false })).toMatchObject({ winner: 'hong', reason: 'penalty' });
  });

  it('TC-22 점수차 기준 사용 안 함이면 20:0에도 멈추지 않는다', () => {
    const preset = { ...WT_2026_06, pointGap: null };

    expect(decide(times(10, () => score('chung', 'body')), { timeUp: false, preset })).toBeNull();
  });

  it('TC-25 KTA 2026 — 청 9:0에서 머리 3 → 12:0 점수차 승', () => {
    const before = times(3, () => score('chung', 'head'));

    expect(decide(before, { timeUp: false, preset: KTA_2026 })).toBeNull();
    expect(decide([...before, score('chung', 'head')], { timeUp: false, preset: KTA_2026 }))
      .toMatchObject({ winner: 'chung', reason: 'gap' });
  });

  it('C-15 TC-24 양쪽이 모두 감점 한도에 닿으면 승자를 제시하지 않고 선언을 요구한다', () => {
    const events = [...times(5, () => penalty('chung')), ...times(5, () => penalty('hong'))];

    expect(decide(events)).toEqual({ outcome: 'declare', reason: 'both-penalty' });
  });

  it('K1 감점 한도가 점수차보다 앞선다 — 15점 앞선 쪽이 감점 5회면 상대 승', () => {
    const events = [...times(7, () => score('chung', 'head')), ...times(5, () => penalty('chung'))];

    expect(decide(events)).toMatchObject({ winner: 'hong', reason: 'penalty' });
  });
});

describe('동점 처리 (R-31)', () => {
  it('TC-06 4:4 — 청 몸통 회전 1회, 홍 몸통 2회 → 회전 득점 4:0, 청 승(1단계)', () => {
    const events = [score('chung', 'body', { turn: true }), score('hong', 'body'), score('hong', 'body')];

    expect(decide(events)).toEqual({ outcome: 'winner', winner: 'chung', reason: 'tiebreak-turn' });
  });

  it('TC-07 8:8 — 청 몸통 회전 2회, 홍 머리 회전 1회 + 몸통 1회 → 회전 득점 8:6, 청 승(1단계)', () => {
    const events = [
      score('chung', 'body', { turn: true }), score('chung', 'body', { turn: true }),
      score('hong', 'head', { turn: true }), score('hong', 'body'),
    ];

    const t = tallyRound(events, 1, WT_2026_06);

    expect([t.chung.turnPoints, t.hong.turnPoints]).toEqual([8, 6]);
    expect(decide(events)).toMatchObject({ winner: 'chung', reason: 'tiebreak-turn' });
  });

  it('TC-08 6:6 — 청 머리 2회, 홍 몸통 3회 → 머리 2:0, 청 승(2단계)', () => {
    const events = [...times(2, () => score('chung', 'head')), ...times(3, () => score('hong', 'body'))];

    expect(decide(events)).toEqual({ outcome: 'winner', winner: 'chung', reason: 'tiebreak-technique' });
  });

  it('TC-09 5:5 — 청 머리1 + 몸통1, 홍 머리1 + 주먹2 → 몸통 1:0, 청 승(2단계)', () => {
    const events = [
      score('chung', 'head'), score('chung', 'body'),
      score('hong', 'head'), score('hong', 'punch'), score('hong', 'punch'),
    ];

    expect(decide(events)).toMatchObject({ winner: 'chung', reason: 'tiebreak-technique' });
  });

  it('TC-10 3:3 — 청 몸통1 + 주먹1, 홍 몸통1 + 청의 감점 1회 → 주먹 1:0, 청 승(2단계)', () => {
    const events = [score('chung', 'body'), score('chung', 'punch'), score('hong', 'body'), penalty('chung')];

    expect(points(events)).toEqual([3, 3]);
    expect(decide(events)).toMatchObject({ winner: 'chung', reason: 'tiebreak-technique' });
  });

  it('3:3 — 청 주먹1 + 홍의 감점 2회, 홍 주먹2 + 청의 감점 1회 → 주먹 1:2, 홍 승(2단계)', () => {
    const events = [
      score('chung', 'punch'), penalty('hong'), penalty('hong'),
      score('hong', 'punch'), score('hong', 'punch'), penalty('chung'),
    ];

    expect(points(events)).toEqual([3, 3]);
    expect(decide(events)).toMatchObject({ winner: 'hong', reason: 'tiebreak-technique' });
  });

  it('TC-11 2:2 — 감점으로 얻은 점수 2:2 → 가릴 수 없어 심판 판정을 요구한다', () => {
    const events = [penalty('hong'), penalty('hong'), penalty('chung', { passive: true })];

    expect(points(events)).toEqual([2, 2]);
    expect(decide(events)).toEqual({ outcome: 'declare', reason: 'superiority' });
  });

  it('TC-12 0:0 → 심판 판정을 요구한다', () => {
    expect(decide([])).toEqual({ outcome: 'declare', reason: 'superiority' });
  });
});

describe('라운드 구분 (R-01)', () => {
  it('C-09 라운드마다 점수와 감점 수가 0에서 시작한다', () => {
    const events = [score('chung', 'head', { round: 1 }), penalty('hong', { round: 1 }), score('hong', 'body', { round: 2 })];

    const t2 = tallyRound(events, 2, WT_2026_06);

    expect([t2.chung.score, t2.hong.score, t2.hong.penalties]).toEqual([0, 2, 0]);
  });
});

describe('취소 (R-12, F-54)', () => {
  it('C-12 취소된 득점·감점은 점수, 감점 수, 동점 계산에서 모두 빠진다', () => {
    const head = score('chung', 'head');
    const pen = penalty('chung');
    const events = [head, pen, score('hong', 'body'), cancel(head), cancel(pen)];

    const t = tallyRound(events, 1, WT_2026_06);

    expect([t.chung.score, t.hong.score, t.chung.penalties, t.chung.head]).toEqual([0, 2, 0, 0]);
  });

  it('TC-19 15:0에서 머리 3을 취소하면 12:0이 되어 조기 종료 제시가 사라진다', () => {
    const last = score('chung', 'head');
    const events = [...times(4, () => score('chung', 'head')), last];

    expect(decide(events, { timeUp: false })).toMatchObject({ reason: 'gap' });
    expect(decide([...events, cancel(last)], { timeUp: false })).toBeNull();
  });

  it('TC-20 머리 회전 6을 취소하면 −6이고 회전 득점에서도 빠진다', () => {
    const kick = score('chung', 'head');
    const bonus = turnOf(kick);

    const t = tallyRound([kick, bonus, cancel(kick)], 1, WT_2026_06);

    expect([t.chung.score, t.chung.turnPoints]).toEqual([0, 0]);
  });

  it('회전 가산만 취소하면 기본 점수가 남는다 (F-54 ①)', () => {
    const kick = score('chung', 'head');
    const bonus = turnOf(kick);

    const t = tallyRound([kick, bonus, cancel(bonus)], 1, WT_2026_06);

    expect([t.chung.score, t.chung.turnPoints, t.chung.head]).toEqual([3, 0, 1]);
  });

  it('취소를 취소하면(되돌리기) 원래 이벤트가 살아난다 (F-58)', () => {
    const kick = score('chung', 'head');
    const undoTarget = cancel(kick);

    expect(points([kick, undoTarget, cancel(undoTarget)])).toEqual([3, 0]);
  });

  it('activeEvents는 취소 이벤트와 취소된 이벤트를 뺀 목록을 입력 순서대로 돌려준다', () => {
    const a = score('chung', 'head');
    const b = score('hong', 'body');
    const input = [a, b, cancel(a)];

    expect(activeEvents(input)).toEqual([b]);
    expect(input).toHaveLength(3);
  });
});

describe('경기 승패 (§5.5)', () => {
  it('TC-17 C-10 1·2라운드 모두 청 승 → 3라운드 없이 청 최종점수승 2:0', () => {
    expect(decideMatch(['chung', 'chung'])).toEqual({ outcome: 'winner', winner: 'chung', type: 'PTF' });
  });

  it('TC-17 C-10 1:1이면 3라운드로 간다', () => {
    expect(decideMatch(['chung', 'hong'])).toEqual({ outcome: 'next', round: 3 });
  });

  it('첫 라운드 전과 1라운드 뒤에는 다음 라운드로 간다', () => {
    expect(decideMatch([])).toEqual({ outcome: 'next', round: 1 });
    expect(decideMatch(['hong'])).toEqual({ outcome: 'next', round: 2 });
  });

  it('2:1이면 최종점수승', () => {
    expect(decideMatch(['chung', 'hong', 'hong'])).toEqual({ outcome: 'winner', winner: 'hong', type: 'PTF' });
  });

  it('TC-27 승자 없는 1라운드와 청 승 2라운드 → 2선승이 아니므로 3라운드로 간다', () => {
    expect(decideMatch([null, 'chung'])).toEqual({ outcome: 'next', round: 3 });
  });

  it('TC-27 이어서 3라운드 홍 승 → 1:1이라 결과를 제시하지 않고 선언을 요구한다', () => {
    expect(decideMatch([null, 'chung', 'hong'])).toEqual({ outcome: 'declare' });
  });
});
