import { describe, expect, it } from 'vitest';
import { WT_2026_06 } from '../public/shared/preset.js';
import { acceptsAt, createJudging, hasOpen, nextDeadline, press, tick } from '../public/shared/judging.js';

const T0 = 1_780_000_000_000;
const CONFIG = { quorum: WT_2026_06.quorum, windowMs: 1_000, turnWindowMs: 2_000, repeatMs: 300 };
const FAR = T0 + 60_000;

const sec = (ms) => ((ms - T0) / 1_000).toFixed(3);

/** 이벤트를 읽기 쉬운 한 줄로 — '청 몸통 인정 0.350' 꼴 */
const COLOR = { chung: '청', hong: '홍' };
const BUTTON = { head: '머리', body: '몸통', punch: '주먹', turn: '회전' };
function describeEvent(e) {
  if (e.type === 'recognized') return `${COLOR[e.color]} ${BUTTON[e.tech]} 인정 ${sec(e.at)}`;
  if (e.type === 'turn') return `${COLOR[e.color]} ${BUTTON[e.tech]} 회전 ${sec(e.at)}`;
  if (e.type === 'unrecognized') return `${COLOR[e.color]} ${BUTTON[e.button]} 미인정 ${e.seats.join('')} ${sec(e.at)}`;
  if (e.type === 'rejected') return `${e.seat} 늦음`;
  return `${e.seat} 겹침`;
}

const input = (id, seat, button, pressedAt, receivedAt = pressedAt) =>
  ({ id, seat, color: 'chung', button, pressedAt, receivedAt });

/**
 * 누름 목록을 도착 순서대로 넣고, 매 도착 전과 끝에 시간을 흘려 나온 이벤트를 모은다.
 * 누름: [자리, 버튼, 누른 시각(초), {color, delay(초)}]
 */
function run(presses, config = CONFIG) {
  const arrivals = presses
    .map(([seat, button, at, { color = 'chung', delay = 0 } = {}], i) => ({
      id: `p${i}`, seat, color, button,
      pressedAt: T0 + Math.round(at * 1_000), receivedAt: T0 + Math.round((at + delay) * 1_000),
    }))
    .sort((a, b) => a.receivedAt - b.receivedAt);
  let state = createJudging(config);
  const out = [];
  for (const arrival of arrivals) {
    const ticked = tick(state, arrival.receivedAt);
    const pressed = press(ticked.state, arrival);
    state = pressed.state;
    out.push(...ticked.events, ...pressed.events);
  }
  const last = tick(state, FAR);
  return [...out, ...last.events].map(describeEvent);
}

describe('§7.3 예시 1~9 (부심 3명, 정족수 2, 인정 창 1.0초, 회전 인정 창 2.0초)', () => {
  it('예시 1 — 0.35에 +2, C는 같은 묶음이라 추가 점수 없음', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 0.35], ['C', 'body', 0.8]]))
      .toEqual(['청 몸통 인정 0.350']);
  });

  it('예시 2 — 0.20에 +2, 0.90에 회전 표시가 정족수에 닿아 회전', () => {
    expect(run([['A', 'body', 0], ['A', 'turn', 0.15], ['B', 'body', 0.2], ['C', 'body', 0.6], ['C', 'turn', 0.9]]))
      .toEqual(['청 몸통 인정 0.200', '청 몸통 회전 0.900']);
  });

  it('예시 3 — 0.30에 +3, 회전 표시는 1명뿐이라 두 배가 되지 않고 미인정으로 남는다', () => {
    expect(run([['A', 'head', 0], ['A', 'turn', 0.1], ['B', 'head', 0.3]]))
      .toEqual(['청 머리 인정 0.300', '청 회전 미인정 A 2.000']);
  });

  it('예시 4 — 부위가 달라 따로 묶인다. 0.70에 몸통, A의 머리는 1.00에 미인정', () => {
    expect(run([['A', 'head', 0], ['B', 'body', 0.3], ['C', 'body', 0.7]]))
      .toEqual(['청 몸통 인정 0.700', '청 머리 미인정 A 1.000']);
  });

  it('예시 5 — 창 밖이라 둘 다 미인정', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 1.2]]))
      .toEqual(['청 몸통 미인정 A 1.000', '청 몸통 미인정 B 2.200']);
  });

  it('예시 6 — 0.20에 첫 타격, 0.65에 두 번째 타격', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 0.2], ['A', 'body', 0.5], ['B', 'body', 0.65]]))
      .toEqual(['청 몸통 인정 0.200', '청 몸통 인정 0.650']);
  });

  it('예시 7 — 부위가 달라 둘 다 미인정', () => {
    expect(run([['A', 'punch', 0], ['B', 'body', 0.1]]))
      .toEqual(['청 주먹 미인정 A 1.000', '청 몸통 미인정 B 1.100']);
  });

  it('예시 8 — 회전 인정 창 안의 회전 표시는 뒤늦게라도 더해진다', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 0.3], ['A', 'turn', 1.4], ['B', 'turn', 1.9]]))
      .toEqual(['청 몸통 인정 0.300', '청 몸통 회전 1.900']);
  });

  it('예시 9 — B의 회전 표시는 창 밖이라 버려진다', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 0.3], ['A', 'turn', 1.4], ['B', 'turn', 2.1]]))
      .toEqual(['청 몸통 인정 0.300', '청 회전 미인정 A 2.000', '청 회전 미인정 B 2.400']);
  });
});

describe('판정 시험 사례 (§13.3)', () => {
  it('TC-30 C-21 부심 4명이 2:2로 갈리면 아무것도 인정되지 않는다', () => {
    const config = { ...CONFIG, quorum: 3 };

    expect(run([['A', 'head', 0], ['C', 'body', 0.1], ['B', 'head', 0.2], ['D', 'body', 0.3]], config))
      .toEqual(['청 머리 미인정 AB 1.000', '청 몸통 미인정 CD 1.100']);
  });

  it('TC-31 부심 4명 중 3명이 몸통 → 0.40에 +2', () => {
    const config = { ...CONFIG, quorum: 3 };

    expect(run([['A', 'body', 0], ['B', 'body', 0.2], ['C', 'body', 0.4]], config))
      .toEqual(['청 몸통 인정 0.400']);
  });

  it('TC-32 부심 2명 — 회전 표시가 1명뿐이라 두 배 없음', () => {
    expect(run([['A', 'body', 0], ['A', 'turn', 0.1], ['B', 'body', 0.3]]))
      .toEqual(['청 몸통 인정 0.300', '청 회전 미인정 A 2.000']);
  });

  it.each([
    [0.999, ['청 몸통 인정 0.999']],
    [1.0, ['청 몸통 인정 1.000']],
    [1.001, ['청 몸통 미인정 A 1.000', '청 몸통 미인정 B 2.001']],
  ])('TC-33 C-23 J-14 누른 시각 차이 %s초', (bAt, expected) => {
    expect(run([['A', 'body', 0], ['B', 'body', bAt]])).toEqual(expected);
  });

  it('C-23 창 길이를 바꾸면 그대로 따른다', () => {
    const config = { ...CONFIG, windowMs: 500 };

    expect(run([['A', 'body', 0], ['B', 'body', 0.501]], config))
      .toEqual(['청 몸통 미인정 A 0.500', '청 몸통 미인정 B 1.001']);
  });

  it('TC-34 재입력 최소 간격 안의 재입력은 무시하고 +2 한 번', () => {
    expect(run([['A', 'body', 0], ['A', 'body', 0.1], ['B', 'body', 0.3]]))
      .toEqual(['A 겹침', '청 몸통 인정 0.300']);
  });

  it.each([
    [0.3, ['A 겹침', '청 몸통 미인정 A 1.000']],
    [0.301, ['청 몸통 미인정 A 1.000', '청 몸통 미인정 A 1.301']],
  ])('C-25 J-14 같은 부심의 재입력 간격 %s초', (again, expected) => {
    expect(run([['A', 'body', 0], ['A', 'body', again]])).toEqual(expected);
  });

  it('TC-35 B는 먼저 열린 묶음에 붙어 0.60에 +2, A의 두 번째 입력은 1.50에 미인정', () => {
    expect(run([['A', 'body', 0], ['A', 'body', 0.5], ['B', 'body', 0.6]]))
      .toEqual(['청 몸통 인정 0.600', '청 몸통 미인정 A 1.500']);
  });

  it('TC-38 C-28 누른 지 1.4초 뒤에 도착한 입력은 버리고 그 부심에게 알린다', () => {
    expect(run([['A', 'body', 0, { delay: 1.4 }]])).toEqual(['A 늦음']);
  });

  it.each([
    [1.0, ['청 몸통 미인정 A 1.000']],
    [1.001, ['A 늦음']],
  ])('J-13 J-14 도착 지연 %s초', (delay, expected) => {
    expect(run([['A', 'body', 0, { delay }]])).toEqual(expected);
  });

  it('TC-39 J-09 청과 홍은 서로 독립 — 같은 순간 양쪽이 득점한다', () => {
    const lines = run([
      ['A', 'body', 0], ['A', 'head', 0, { color: 'hong' }],
      ['B', 'body', 0.1], ['C', 'head', 0.1, { color: 'hong' }],
    ]);

    expect(lines).toEqual(['청 몸통 인정 0.100', '홍 머리 인정 0.100']);
  });

  it('TC-40 회전을 0.3초 안쪽으로 먼저 눌러도 그 발차기에 붙는다', () => {
    expect(run([['A', 'turn', 0], ['A', 'body', 0.2], ['B', 'body', 0.3], ['B', 'turn', 0.5]]))
      .toEqual(['청 몸통 인정 0.300', '청 몸통 회전 0.500']);
  });

  it.each([
    [0.3, ['청 몸통 인정 0.300', '청 몸통 회전 0.300']],
    [0.301, ['청 몸통 인정 0.301', '청 회전 미인정 B 2.000', '청 회전 미인정 A 0.300']],
  ])('C-32 J-14 회전을 먼저 누른 간격 %s초', (kickAt, expected) => {
    // B는 몸통·회전을 0.00에 함께 누르고, A는 회전 0.00 뒤 몸통을 kickAt에 누른다
    expect(run([['B', 'body', 0], ['B', 'turn', 0], ['A', 'turn', 0], ['A', 'body', kickAt]])).toEqual(expected);
  });

  it('TC-41 C-32 붙을 발차기가 없는 회전 표시는 버리고 미인정으로 남긴다', () => {
    expect(run([['A', 'turn', 0]])).toEqual(['청 회전 미인정 A 0.300']);
  });

  it('TC-42 C-24 주먹에는 회전이 붙지 않는다', () => {
    expect(run([['A', 'punch', 0], ['A', 'turn', 0.1], ['B', 'punch', 0.2]]))
      .toEqual(['청 주먹 인정 0.200', '청 회전 미인정 A 0.400']);
  });

  it('TC-43 누른 시각 차이가 창 안이고 도착 지연이 1.0초 안이면 인정 (도착할 때 점수)', () => {
    expect(run([['A', 'body', 0, { delay: 0.05 }], ['B', 'body', 0.9, { delay: 0.7 }]]))
      .toEqual(['청 몸통 인정 1.600']);
  });

  it('TC-44 도착 지연 1.1초는 버리고 알린다. A의 입력은 미인정', () => {
    expect(run([['A', 'body', 0, { delay: 0.05 }], ['B', 'body', 0.9, { delay: 1.1 }]]))
      .toEqual(['B 늦음', '청 몸통 미인정 A 1.000']);
  });

  it('TC-45 C-25 새 입력은 그 부심이 들지 않은 가장 먼저 열린 묶음으로 간다', () => {
    expect(run([['A', 'body', 0], ['A', 'body', 0.4], ['B', 'body', 0.5], ['B', 'body', 0.9]]))
      .toEqual(['청 몸통 인정 0.500', '청 몸통 인정 0.900']);
  });

  it('TC-46 C는 같은 묶음에 흡수되고, A의 1.50 입력은 새 묶음이라 미인정', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 0.2], ['C', 'body', 0.9], ['A', 'body', 1.5]]))
      .toEqual(['청 몸통 인정 0.200', '청 몸통 미인정 A 2.500']);
  });

  it('TC-47 C-34 재접속한 같은 자리의 두 입력은 한 묶음의 두 표가 되지 않는다', () => {
    expect(run([['A', 'body', 0], ['A', 'body', 0.6]]))
      .toEqual(['청 몸통 미인정 A 1.000', '청 몸통 미인정 A 1.600']);
  });
});

describe('경계와 분기 (리뷰 보강)', () => {
  it('J-14 창 폭 1.0초와 도착 지연 1.0초가 겹쳐도 인정한다 — 마감은 그 시각이 지난 뒤에 한다', () => {
    expect(run([['A', 'body', 0], ['B', 'body', 1.0, { delay: 1.0 }]])).toEqual(['청 몸통 인정 2.000']);
  });

  it.each([
    [2.0, ['청 몸통 인정 0.300', '청 몸통 회전 2.000']],
    [2.001, ['청 몸통 인정 0.300', '청 회전 미인정 A 2.000', '청 회전 미인정 B 2.301']],
  ])('C-24 J-14 회전 인정 창 경계 — B의 회전 %s초', (turnAt, expected) => {
    expect(run([['A', 'body', 0], ['B', 'body', 0.3], ['A', 'turn', 1.4], ['B', 'turn', turnAt]])).toEqual(expected);
  });

  it('회전 인정 창이 끝나는 순간에 정확히 도착한 회전 표시도 받는다', () => {
    const lines = run([['A', 'body', 0], ['B', 'body', 0.3], ['B', 'turn', 1.9], ['A', 'turn', 2.0, { delay: 1.0 }]]);

    expect(lines).toEqual(['청 몸통 인정 0.300', '청 몸통 회전 3.000']);
  });

  it('K3 뒤이어 0.3초 안에 누른 발차기가 회전보다 먼저 도착했으면 그 발차기에 붙는다', () => {
    const lines = run([
      ['B', 'body', 0], ['B', 'turn', 0],
      ['A', 'body', 0.2, { delay: 0 }], ['A', 'turn', 0.0, { delay: 0.3 }],
    ]);

    expect(lines).toEqual(['청 몸통 인정 0.200', '청 몸통 회전 0.300']);
  });

  it('K3 회전은 누른 시각으로 그 전의 가장 최근 발차기에 붙는다 — 두 번째 발차기 0.2초 전의 회전도 첫 발차기로', () => {
    const lines = run([
      ['A', 'body', 0], ['B', 'body', 0.1], ['A', 'turn', 0.5], ['A', 'body', 0.7], ['B', 'turn', 0.7], ['B', 'body', 0.75],
    ]);

    expect(lines).toEqual(['청 몸통 인정 0.100', '청 몸통 회전 0.700', '청 몸통 인정 0.750']);
  });

  it('C-33 누른 시각이 같으면 한 부심에게만 지연이 있어도 득점 결과가 같다 (닫힌 묶음의 발차기에 붙는 회전)', () => {
    const presses = (delay) => [
      ['A', 'body', 0, { delay }], ['A', 'turn', 1.9, { delay }], ['A', 'head', 2.1, { delay }],
      ['B', 'turn', 2.15], ['B', 'head', 2.2],
    ];
    const scoring = (lines) => lines.map((l) => l.split(' ')).filter(([, , kind]) => kind === '인정' || kind === '회전')
      .map((tokens) => tokens.slice(0, 3).join(' '));
    const unrecognized = (lines) => lines.filter((l) => l.includes('미인정')).sort();

    const direct = run(presses(0));
    const delayed = run(presses(0.2));

    expect(scoring(delayed)).toEqual(scoring(direct));
    expect(scoring(direct)).toEqual(['청 머리 인정']);
    expect(unrecognized(delayed)).toEqual(unrecognized(direct));
  });

  it('미인정 발차기에 붙은 회전 표시도 미인정으로 남긴다', () => {
    expect(run([['A', 'head', 0], ['A', 'turn', 0.5]])).toEqual(['청 머리 미인정 A 1.000', '청 회전 미인정 A 1.000']);
  });
});

describe('도착 순서가 누른 순서와 다를 때 (J-12, 구현 결정 K2)', () => {
  it('먼저 누른 입력이 늦게 도착해도 같은 묶음으로 센다', () => {
    expect(run([['B', 'body', 0.1, { delay: 0.5 }], ['A', 'body', 0.5, { delay: 0.05 }]]))
      .toEqual(['청 몸통 인정 0.600']);
  });

  it('누른 시각의 폭이 창을 넘으면 늦게 도착한 입력은 새 묶음이 된다', () => {
    expect(run([['B', 'body', 0.2, { delay: 0.9 }], ['A', 'body', 1.25]]))
      .toEqual(['청 몸통 미인정 B 1.200', '청 몸통 미인정 A 2.250']);
  });

  it('발차기보다 먼저 도착한 회전 표시(뒤이어 누른 것)도 그 발차기에 붙는다', () => {
    const lines = run([
      ['A', 'body', 0, { delay: 0.6 }], ['A', 'turn', 0.1, { delay: 0.05 }],
      ['B', 'body', 0.2], ['B', 'turn', 0.3],
    ]);

    expect(lines).toEqual(['청 몸통 인정 0.600', '청 몸통 회전 0.600']);
  });

  it('계산된 누른 시각이 받은 시각보다 뒤면 받은 시각을 쓴다', () => {
    const { state } = press(createJudging(CONFIG), input('p1', 'A', 'body', T0 + 500, T0));

    expect(tick(state, FAR).events.map(describeEvent)).toEqual(['청 몸통 미인정 A 1.000']);
  });
});

describe('상태 관리', () => {
  it('열린 묶음이 있는 동안 hasOpen 이 참이고 다음 마감 시각을 알려 준다 (J-08)', () => {
    const { state } = press(createJudging(CONFIG), input('p1', 'A', 'body', T0));

    expect(hasOpen(state)).toBe(true);
    expect(nextDeadline(state)).toBe(T0 + 1_000 + 1_000 + 1);
    expect(hasOpen(tick(state, T0 + 2_000).state)).toBe(true);
    expect(hasOpen(tick(state, T0 + 2_001).state)).toBe(false);
    expect(nextDeadline(createJudging(CONFIG))).toBeNull();
  });

  it('인정된 발차기 묶음은 회전 인정 창과 늦은 도착을 기다린 뒤 닫힌다', () => {
    const first = press(createJudging(CONFIG), input('a', 'A', 'body', T0)).state;
    const second = press(first, input('b', 'B', 'body', T0 + 100)).state;

    expect(nextDeadline(second)).toBe(T0 + 2_000 + 1_000 + 1);
    expect(hasOpen(tick(second, T0 + 3_000).state)).toBe(true);
    expect(hasOpen(tick(second, T0 + 3_001).state)).toBe(false);
  });

  it('기다리는 회전 표시의 마감도 다음 마감 시각에 들어간다', () => {
    const { state } = press(createJudging(CONFIG), input('t', 'A', 'turn', T0));

    expect(nextDeadline(state)).toBe(T0 + 300 + 1_000 + 1);
    expect(tick(state, T0 + 1_300).events).toEqual([]);
    expect(tick(state, T0 + 1_301).events).toHaveLength(1);
  });

  it('마감이 지나면 묶음·닫힌 발차기 표·재입력 기록이 모두 비워진다', () => {
    let s = createJudging(CONFIG);
    s = press(s, input('a', 'A', 'body', T0)).state;
    s = press(s, input('b', 'B', 'body', T0 + 100)).state;
    s = press(s, input('t', 'C', 'turn', T0 + 200)).state;

    const cleared = tick(tick(s, T0 + 3_001).state, T0 + 10_000).state;

    expect(cleared).toMatchObject({ groups: [], marks: [], pendingTurns: [], recent: [] });
  });

  it('깊이 얼린 상태로 누름·마감을 이어 가도 입력을 바꾸지 않는다', () => {
    const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };
    const steps = [
      ['A', 'body', 0], ['A', 'turn', 100], ['B', 'body', 300], ['B', 'turn', 400], ['C', 'head', 500],
      ['A', 'head', 700], ['C', 'turn', 2_500], ['A', 'body', 2_600],
    ];
    let s = deepFreeze(createJudging(CONFIG));

    for (const [seat, button, at] of steps) {
      s = deepFreeze(tick(s, T0 + at).state);
      s = deepFreeze(press(s, input(`${seat}${at}`, seat, button, T0 + at)).state);
    }

    expect(() => tick(s, FAR)).not.toThrow();
  });

  it('시각이 숫자가 아니면 버린다 — 묶음이 영영 닫히지 않는 일을 막는다', () => {
    const state = createJudging(CONFIG);

    const results = [NaN, undefined, Infinity].map((bad) => press(state, input('x', 'A', 'body', bad, T0)));

    for (const { events, state: s } of results) {
      expect(events).toEqual([expect.objectContaining({ type: 'rejected', reason: 'invalid' })]);
      expect(s.groups).toEqual([]);
    }
  });

  it('입력 상태를 바꾸지 않는다', () => {
    const state = createJudging(CONFIG);

    press(state, input('p1', 'A', 'body', T0));

    expect(state.groups).toEqual([]);
  });

  it('모르는 버튼은 버린다', () => {
    const { events } = press(createJudging(CONFIG), input('p1', 'A', 'kick', T0));

    expect(events).toEqual([expect.objectContaining({ type: 'rejected', reason: 'invalid' })]);
  });
});

describe('받는 시간 (J-07)', () => {
  const runs = [{ start: T0, end: T0 + 30_000 }, { start: T0 + 40_000, end: null }];

  it.each([
    [-1, false], [0, true], [30_000, true],
    [30_500, true], [30_900, true], [31_000, true], [31_001, false], [31_200, false],
    [39_999, false], [40_000, true], [90_000, true],
  ])('TC-36 C-26 정지 뒤 유예 1.0초 — 시작 뒤 %sms에 누름 → %s', (offset, expected) => {
    expect(acceptsAt(runs, T0 + offset, 1_000)).toBe(expected);
  });

  it('시계가 한 번도 가지 않았으면 받지 않는다', () => {
    expect(acceptsAt([], T0, 1_000)).toBe(false);
  });
});
