// 규칙의 체급표(public/shared/weight-classes.js) — PRD F-02·F-09, C-153·C-154(2026-12-02 사용자 요청 "규칙에 체급을 설정하는 것을 추가한다").
// 체급표는 남·여 각각 상한 몸무게 목록(오름차순) — 마지막 상한 위는 '+' 체급. 합성 값만.
import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_TABLES, checkWeightClasses, classLabels, classOfWeight, formatLimits, parseLimits, tableOf,
} from '../public/shared/weight-classes.js';

const TABLE = Object.freeze({ male: [45, 48, 51], female: [42, 44] });

describe('C-153 체급 이름과 몸무게 → 체급', () => {
  it('상한 목록 → 가벼운 체급부터 -45kg … 마지막 상한 위는 +51kg', () => {
    expect(classLabels(TABLE.male)).toEqual(['-45kg', '-48kg', '-51kg', '+51kg']);
    expect(classLabels([])).toEqual([]);
    expect(classLabels([50.5])).toEqual(['-50.5kg', '+50.5kg']);
  });

  it('몸무게 → 그 몸무게가 들어가는 가장 가벼운 체급(상한과 같으면 그 체급), 넘으면 + 체급', () => {
    expect(classOfWeight(TABLE.male, 45)).toBe('-45kg');
    expect(classOfWeight(TABLE.male, 45.1)).toBe('-48kg');
    expect(classOfWeight(TABLE.male, 70)).toBe('+51kg');
    expect(classOfWeight([], 70)).toBeNull();
  });

  it('성별로 표 고르기 — 표가 없으면 빈 목록', () => {
    expect(tableOf({ weightClasses: TABLE }, '여자')).toEqual([42, 44]);
    expect(tableOf({ weightClasses: TABLE }, '남자')).toEqual([45, 48, 51]);
    expect(tableOf({}, '남자')).toEqual([]);
  });
});

describe('C-153 체급표 입력·검사', () => {
  it('입력 글 "45, 48 51kg" → [45, 48, 51], 다시 글로', () => {
    expect(parseLimits('45, 48 51kg')).toEqual({ value: [45, 48, 51] });
    expect(parseLimits('')).toEqual({ value: [] });
    expect(parseLimits('45, 마흔')).toEqual({ message: '체급은 몸무게 숫자(kg)를 쉼표로 나눠 적습니다.' });
    expect(formatLimits([45, 48.5])).toBe('45, 48.5');
  });

  it('검사 — 남·여 각각 0~15개, 10~200kg, 소수 한 자리까지, 가벼운 것부터 겹치지 않게', () => {
    expect(checkWeightClasses(TABLE)).toBeNull();
    expect(checkWeightClasses({ male: [], female: [] })).toBeNull();
    expect(checkWeightClasses({ male: [48, 45], female: [] })).toBe('남자 체급은 가벼운 것부터 겹치지 않게 적습니다.');
    expect(checkWeightClasses({ male: [5], female: [] })).toBe('남자 체급은 10~200kg 사이여야 합니다.');
    expect(checkWeightClasses({ male: [45.25], female: [] })).toBe('남자 체급은 소수 한 자리까지 적습니다.');
    expect(checkWeightClasses({ male: Array.from({ length: 16 }, (_, i) => 40 + i), female: [] })).toBe('남자 체급은 15개까지입니다.');
    expect(checkWeightClasses({ male: [45], female: 'x' })).toBe('여자 체급 목록이 올바르지 않습니다.');
    expect(checkWeightClasses(null)).toBe('체급 값이 올바르지 않습니다.');
  });

  it('공식 체급표 — 키·이름·출처가 있고 모두 검사를 통과한다', () => {
    expect(OFFICIAL_TABLES.length).toBeGreaterThan(0);
    for (const t of OFFICIAL_TABLES) {
      expect(t).toMatchObject({ key: expect.any(String), name: expect.any(String), source: expect.any(String) });
      expect(checkWeightClasses(t)).toBeNull();
    }
  });
});
