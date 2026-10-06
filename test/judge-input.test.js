// 부심 입력 규칙(public/shared/judge-input.js) — 키 배치·다시 지정(F-46, C-75), 입력 가능 시간(F-41, C-73).
import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, SLOTS, buttonForKey, inputOpen, normalizeKeys, remapKey } from '../public/shared/judge-input.js';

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
