// 부심 입력 규칙(public/shared/judge-input.js) — 키 배치·다시 지정(F-46, C-75), 입력 가능 시간(F-41, C-73).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KEYS, SLOTS, TURN_OFF, TURN_WITH_KICK_MS, buttonForKey, inputOpen, normalizeKeys, padClosedReason, remapKey, reservedNotice, seatNotice,
  turnToggle, unusedSeatNotice,
} from '../public/shared/judge-input.js';

// 2026-12-03 사용자 요청 "회전은 토글 형식으로 누르면 on 되고, 머리를 누르면 회전 머리로 들어가고, 회전은 토글이 off 되도록 한다."
describe('C-175 부심 화면의 회전 토글 (F-40)', () => {
  const ARMED = { armed: true, kickAt: null };

  it('C-175 회전을 누르면 켜지기만 하고 아무것도 보내지 않는다', () => {
    expect(turnToggle(TURN_OFF, 'turn', 10_000)).toEqual({ send: [], turn: ARMED });
  });

  it('C-175 켜진 채 머리를 누르면 머리와 회전 표시를 차례로 보내고 꺼진다 — 몸통도 같다', () => {
    expect(turnToggle(ARMED, 'head', 10_000)).toEqual({ send: ['head', 'turn'], turn: TURN_OFF });
    expect(turnToggle(ARMED, 'body', 10_000)).toEqual({ send: ['body', 'turn'], turn: TURN_OFF });
  });

  it('C-175 켜진 채 다시 회전을 누르면 꺼진다(보내지 않음)', () => {
    expect(turnToggle(ARMED, 'turn', 10_000)).toEqual({ send: [], turn: TURN_OFF });
  });

  it('C-175 주먹에는 회전이 붙지 않는다 — 주먹만 보내고 켜 둔 회전은 꺼진다', () => {
    expect(turnToggle(ARMED, 'punch', 10_000)).toEqual({ send: ['punch'], turn: TURN_OFF });
  });

  it('C-175 꺼진 채 누른 발차기는 그대로 보내고 누른 때를 기억한다', () => {
    expect(turnToggle(TURN_OFF, 'head', 10_000)).toEqual({ send: ['head'], turn: { armed: false, kickAt: 10_000 } });
    expect(turnToggle(TURN_OFF, 'punch', 10_000)).toEqual({ send: ['punch'], turn: TURN_OFF });
  });

  it('C-175 발차기 바로 뒤(0.3초 안, 경계 포함) 누른 회전은 함께 누른 것 — 그 발차기에 붙게 바로 보낸다(여러 손가락, F-44)', () => {
    const kicked = { armed: false, kickAt: 10_000 };
    expect(TURN_WITH_KICK_MS).toBe(300);
    expect(turnToggle(kicked, 'turn', 10_000 + TURN_WITH_KICK_MS)).toEqual({ send: ['turn'], turn: TURN_OFF });
    expect(turnToggle(kicked, 'turn', 10_001 + TURN_WITH_KICK_MS)).toEqual({ send: [], turn: ARMED });   // 늦으면 다음 발차기용으로 켜진다
  });

  it('C-175 회전이 붙은 발차기 뒤에 바로 누른 회전은 다시 붙지 않고 켜진다', () => {
    const after = turnToggle(ARMED, 'head', 10_000).turn;
    expect(turnToggle(after, 'turn', 10_100)).toEqual({ send: [], turn: ARMED });
  });
});

describe('키 배치 (F-46, C-75)', () => {
  it('기본 배치는 여덟 버튼에 서로 다른 키 하나씩', () => {
    expect(SLOTS).toHaveLength(8);
    expect(new Set(SLOTS.map((s) => DEFAULT_KEYS[s])).size).toBe(8);
  });

  it('키로 버튼을 찾고, 모르는 키는 null', () => {
    expect(buttonForKey(DEFAULT_KEYS, DEFAULT_KEYS['hong:turn'])).toEqual({ color: 'hong', button: 'turn' });
    expect(buttonForKey(DEFAULT_KEYS, 'F13')).toBeNull();
  });

  it('다시 지정하면 그 키를 쓰고, 다른 버튼이 쓰던 키면 두 버튼의 키를 맞바꾼다', () => {
    const taken = DEFAULT_KEYS['hong:head'];

    const keys = remapKey(DEFAULT_KEYS, 'chung:head', taken);

    expect(keys['chung:head']).toBe(taken);
    expect(keys['hong:head']).toBe(DEFAULT_KEYS['chung:head']);
    expect(DEFAULT_KEYS['chung:head']).not.toBe(taken); // 원래 배치는 그대로
  });

  it('저장된 배치가 깨졌거나 겹치면 기본 배치로 돌아간다', () => {
    expect(normalizeKeys(null)).toEqual(DEFAULT_KEYS);
    expect(normalizeKeys({ ...DEFAULT_KEYS, 'chung:head': 7 })).toEqual(DEFAULT_KEYS);
    expect(normalizeKeys({ ...DEFAULT_KEYS, 'chung:head': DEFAULT_KEYS['hong:head'] })).toEqual(DEFAULT_KEYS);
    expect(normalizeKeys({ ...DEFAULT_KEYS, 'chung:head': 'KeyQ' })['chung:head']).toBe('KeyQ');
  });
});

describe('입력 가능 시간 (F-41, J-07)', () => {
  const meta = { at: 10_000, receivedAt: 50_000 }; // 서버 시각 10초에 보낸 보기를 기기 시각 50초에 받았다

  it('시계가 가는 동안은 열려 있다', () => {
    expect(inputOpen({ open: true, until: null }, meta, 99_999)).toBe(true);
  });

  it('정지 직후 유예는 서버 시각 until 까지(경계 포함)', () => {
    const input = { open: true, until: 11_000 };

    expect(inputOpen(input, meta, 51_000)).toBe(true);
    expect(inputOpen(input, meta, 51_001)).toBe(false);
  });

  it('닫혀 있거나 보기가 없으면 받지 않는다', () => {
    expect(inputOpen({ open: false, until: null }, meta, 50_000)).toBe(false);
    expect(inputOpen(undefined, meta, 50_000)).toBe(false);
  });
});

describe('C-161 부심 수 밖이 된 자리 (F-14)', () => {
  it('자리가 부심 수 밖이면 까닭을 알린다', () => {
    expect(unusedSeatNotice({ seat: 4, judges: 3 })).toBe('부심 수가 3명이라 부심 4 자리는 쓰지 않습니다. 부심 1~3 가운데 비어 있는 자리를 고르세요.');
  });

  it('부심 수 안의 자리, 자리가 없거나 부심 수를 모르면 알리지 않는다', () => {
    expect(unusedSeatNotice({ seat: 3, judges: 3 })).toBe('');
    expect(unusedSeatNotice({ seat: null, judges: 3 })).toBe('');
    expect(unusedSeatNotice({ seat: 4 })).toBe('');
    expect(unusedSeatNotice(null)).toBe('');
  });
});

describe('C-162 패드가 꺼진 까닭 (F-41)', () => {
  it('기록원 직접 입력 중이면 그 까닭이 먼저다', () => {
    expect(padClosedReason({ solo: true, phase: 'round', running: true })).toBe('기록원이 직접 입력하는 중입니다 — 부심 입력은 받지 않습니다.');
  });

  it('그 밖에는 경기 단계로 까닭을 말한다', () => {
    expect(padClosedReason({ solo: false, phase: 'ready', running: false })).toBe('라운드 시작 전입니다 — 시계가 가면 받습니다.');
    expect(padClosedReason({ solo: false, phase: 'round', running: false })).toBe('시계가 멈춰 있습니다 — 시계가 가면 받습니다.');
    expect(padClosedReason({ solo: false, phase: 'round-end', running: false })).toBe('라운드가 끝났습니다 — 다음 라운드에 받습니다.');
    expect(padClosedReason({ solo: false, phase: 'rest', running: true })).toBe('휴식 중입니다 — 다음 라운드에 받습니다.');
    expect(padClosedReason({ solo: false, phase: 'match-end', running: false })).toBe('경기가 끝났습니다.');
    expect(padClosedReason(null)).toBe('지금은 입력을 받지 않습니다.');
  });
});

describe('C-164 C-165 자리 화면의 안내 (F-13, F-14)', () => {
  const seats = (...connected) => Object.fromEntries(connected.map((n) => [n, { connected: true }]));

  it('부심 수 밖이 된 자리(C-161)가 먼저다', () => {
    expect(seatNotice({ seat: 4, judges: 3, seats: {} }, 4)).toBe(unusedSeatNotice({ seat: 4, judges: 3 }));
  });

  it('자리를 잃은 기기는 까닭을 본다 — 끊긴 사이 다른 기기가 넘겨받았거나 기록원이 비웠다', () => {
    expect(seatNotice({ seat: null, judges: 3, seats: seats(1) }, 2))
      .toBe('부심 2 자리를 잃었습니다 — 연결이 끊긴 사이 다른 기기가 넘겨받았거나 기록원이 비웠습니다. 비어 있는 자리를 고르세요.');
  });

  it('자리가 다 찼으면 남는 기기라고 알린다(자리를 잃었으면 함께)', () => {
    const full = '모든 자리가 차 있습니다 — 이 기기는 쓰지 않아도 됩니다. 자리가 비면 고를 수 있습니다.';

    expect(seatNotice({ seat: null, judges: 3, seats: seats(1, 2, 3) }, null)).toBe(full);
    expect(seatNotice({ seat: null, judges: 2, seats: seats(1, 2) }, 2)).toBe(`부심 2 자리를 잃었습니다 — 연결이 끊긴 사이 다른 기기가 넘겨받았거나 기록원이 비웠습니다. ${full}`);
    expect(seatNotice({ seat: null, seats: seats(1, 2, 3) }, null)).toBe('');   // 부심 수를 모르면 자리 넷
    expect(seatNotice({ seat: null, judges: 3, seats: { ...seats(1, 2), 3: { connected: false } } }, null)).toBe('');
  });

  it('지키는 자리는 남은 초를 알리고 그때 다시 고른다고 말한다', () => {
    expect(reservedNotice(1_500)).toBe('끊긴 기기를 위해 잠시 지키는 자리입니다 — 2초 뒤 다시 고릅니다.');
    expect(reservedNotice(0)).toBe('끊긴 기기를 위해 잠시 지키는 자리입니다 — 1초 뒤 다시 고릅니다.');
    expect(reservedNotice(undefined)).toBe('끊긴 기기를 위해 잠시 지키는 자리입니다. 10초 뒤 다시 고르세요.');
  });
});
