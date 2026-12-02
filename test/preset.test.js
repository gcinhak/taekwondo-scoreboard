import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PRESETS, DEFAULT_PRESET_ID, KTA_2026, RULE, WT_2026_06, majority, pointInRange, validatePreset,
} from '../public/shared/preset.js';

const withChange = (change) => ({ ...WT_2026_06, ...change });

describe('내장 프리셋 (PRD §5.6, F-02, Q14)', () => {
  it('C-16 WT 2026-06 값이 §5.6 기본값과 같다', () => {
    expect(WT_2026_06).toMatchObject({
      roundMs: 120_000, restMs: 60_000, kyeshiMs: 60_000,
      pointGap: 15, penaltyLimit: 5, passiveTwoPoints: true,
      points: { punch: 1, body: 2, head: 3, turnMultiplier: 2 },
      judges: 3, quorum: 2, windowMs: 1000, turnWindowMs: 2000, repeatMs: 300,
    });
  });

  it('C-16 KTA 2026은 점수차 12점·2점 감점 끔, 체급은 KTA 고등부(C-153)이고 나머지 기본값은 WT와 같다', () => {
    const { id, name, pointGap, passiveTwoPoints, weightClasses, ...rest } = KTA_2026;
    const { id: _i, name: _n, pointGap: _g, passiveTwoPoints: _p, weightClasses: wtClasses, ...wtRest } = WT_2026_06;

    expect(pointGap).toBe(12);
    expect(passiveTwoPoints).toBe(false);
    expect(weightClasses.male).toEqual([52, 56, 60, 64, 68, 72, 76, 80, 84]);    // KTA 제5조 2.2 고등부
    expect(wtClasses.male).toEqual([45, 48, 51, 55, 59, 63, 68, 73, 78]);        // WT 제5조 5.3 주니어
    expect(wtClasses.female).toEqual([42, 44, 46, 49, 52, 55, 59, 63, 68]);
    expect(rest).toEqual(wtRest);
  });

  it('C-16 내장 프리셋은 둘이고 기본으로 선택되는 것은 WT 2026-06이다', () => {
    expect(BUILTIN_PRESETS.map((p) => p.id)).toEqual([WT_2026_06.id, KTA_2026.id]);
    expect(DEFAULT_PRESET_ID).toBe(WT_2026_06.id);
  });

  it('내장 프리셋은 고칠 수 없다', () => {
    expect(Object.isFrozen(WT_2026_06)).toBe(true);
    expect(Object.isFrozen(WT_2026_06.points)).toBe(true);
  });

  it('두 내장 프리셋 모두 검사를 통과한다', () => {
    expect(validatePreset(WT_2026_06).ok).toBe(true);
    expect(validatePreset(KTA_2026).ok).toBe(true);
  });
});

describe('규칙이 정한 상수', () => {
  it('마지막 10초, 휴식 5초 경계, 회전 먼저 누름 0.3초, 늦은 입력 1.0초', () => {
    expect(RULE).toEqual({
      LAST_SECONDS_MS: 10_000, REST_PENALTY_BOUNDARY_MS: 5_000, TURN_PREPRESS_MS: 300, LATE_MS: 1_000,
    });
  });
});

describe('정족수 (D6, J-05)', () => {
  it('C-21 과반 — 부심 2명에 2, 3명에 2, 4명에 3', () => {
    expect([2, 3, 4].map(majority)).toEqual([2, 2, 3]);
  });
});

describe('C-14 범위 검사 (§5.6)', () => {
  it.each([
    ['roundMs', 20_000], ['roundMs', 190_000], ['roundMs', 95_000],
    ['restMs', 10_000], ['restMs', 130_000], ['restMs', 65_000],
    ['kyeshiMs', 20_000], ['kyeshiMs', 190_000],
    ['pointGap', 4], ['pointGap', 31], ['pointGap', 12.5], ['pointGap', '15'],
    ['penaltyLimit', 2], ['penaltyLimit', 11],
    ['passiveTwoPoints', 'yes'],
    ['judges', 1], ['judges', 5],
    ['windowMs', 400], ['windowMs', 2_100], ['windowMs', 1_050],
    ['turnWindowMs', 900], ['turnWindowMs', 3_100],
    ['repeatMs', 100], ['repeatMs', 1_100], ['repeatMs', 320],
    ['name', ''], ['name', '가'.repeat(41)], ['id', { evil: 1 }], ['id', 'Has Space'],
  ])('%s = %s 는 저장되지 않는다', (field, value) => {
    const result = validatePreset(withChange({ [field]: value }));

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveProperty(field);
  });

  it.each([
    ['roundMs', 30_000], ['roundMs', 180_000], ['roundMs', 90_000],
    ['restMs', 20_000], ['restMs', 120_000],
    ['pointGap', 5], ['pointGap', 30], ['pointGap', null],
    ['penaltyLimit', 3], ['penaltyLimit', 10],
    ['windowMs', 500], ['windowMs', 2_000],
    ['turnWindowMs', 1_000], ['turnWindowMs', 3_000],
    ['repeatMs', 150], ['repeatMs', 1_000],
  ])('경계값 %s = %s 는 저장된다', (field, value) => {
    expect(validatePreset(withChange({ [field]: value })).ok).toBe(true);
  });

  it('C-22 정족수를 과반 아래로 저장할 수 없다', () => {
    expect(validatePreset(withChange({ judges: 4, quorum: 2 })).errors).toHaveProperty('quorum');
    expect(validatePreset(withChange({ judges: 3, quorum: 1 })).errors).toHaveProperty('quorum');
  });

  it('정족수는 부심 수를 넘을 수 없고, 전원까지는 올릴 수 있다', () => {
    expect(validatePreset(withChange({ judges: 3, quorum: 4 })).ok).toBe(false);
    expect(validatePreset(withChange({ judges: 3, quorum: 3 })).ok).toBe(true);
    expect(validatePreset(withChange({ judges: 4, quorum: 3 })).ok).toBe(true);
  });

  it('득점값이 정수가 아니거나 범위 밖이면 저장되지 않는다', () => {
    const bad = withChange({ points: { punch: 0, body: 2, head: 3, turnMultiplier: 2 } });

    expect(validatePreset(bad).errors).toHaveProperty('points');
  });

  it('기술별 점수는 기술마다 범위를 따로 잴 수 있다(편집 창이 어느 칸인지 알리게)', () => {
    expect(pointInRange('punch', 1)).toBe(true);
    expect(pointInRange('head', 11)).toBe(false);
    expect(pointInRange('turnMultiplier', 3)).toBe(true);
    expect(pointInRange('turnMultiplier', 1.5)).toBe(false);
    expect(pointInRange('kick', 1)).toBe(false);
  });

  it('통과하면 알려진 필드만 담은 새 객체를 돌려주고 입력은 바꾸지 않는다', () => {
    const input = withChange({ name: ' 중등부 ', extra: '버려질 값' });

    const result = validatePreset(input);

    expect(result.ok).toBe(true);
    expect(result.value.name).toBe('중등부');
    expect(result.value).not.toHaveProperty('extra');
    expect(input.name).toBe(' 중등부 ');
  });

  it('객체가 아니면 저장되지 않는다', () => {
    expect(validatePreset(null).ok).toBe(false);
  });
});

describe('C-153 규칙의 체급표', () => {
  it('공식 규칙에는 체급표가 들어 있고, 검사를 통과한 값에 그대로 남는다', () => {
    for (const p of [WT_2026_06, KTA_2026]) {
      expect(p.weightClasses.male.length).toBeGreaterThan(0);
      expect(p.weightClasses.female.length).toBeGreaterThan(0);
      expect(validatePreset(p).value.weightClasses).toEqual({ male: [...p.weightClasses.male], female: [...p.weightClasses.female] });
    }
  });

  it('체급표가 없는 옛 규칙은 빈 표로, 틀린 표는 weightClasses 오류', () => {
    const { weightClasses, ...old } = WT_2026_06;
    expect(validatePreset(old).value.weightClasses).toEqual({ male: [], female: [] });
    const bad = validatePreset({ ...WT_2026_06, weightClasses: { male: [50, 45], female: [] } });
    expect(bad).toEqual({ ok: false, errors: { weightClasses: '남자 체급은 가벼운 것부터 겹치지 않게 적습니다.' } });
  });
});
