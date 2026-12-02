// 규칙 프리셋(PRD §5.6, F-02). 규칙 값은 코드에 박지 않고 프리셋 자료로 다룬다 — WT 규칙은 2026년에만 두 번 바뀌었다.
// 판정·시계 함수는 프리셋을 인자로 받는다. 순수 모듈(Worker·브라우저 공용).
// 체급표(weightClasses — 남·여 상한 kg)도 규칙에 둔다(C-153, 2026-12-02). 공식 규칙의 체급표는 weight-classes.js 의 공식 체급표.
import { checkWeightClasses, officialClasses } from './weight-classes.js';

/** 규칙 원문이 정한 상수 — 프리셋으로 바꾸지 않는다. */
export const RULE = Object.freeze({
  LAST_SECONDS_MS: 10_000,          // 마지막 10초 소극적 행위 감점(12.3.5.1, R-21)
  REST_PENALTY_BOUNDARY_MS: 5_000,  // 휴식 5초 안의 행위는 직전 라운드(14 해설 1, R-24)
  TURN_PREPRESS_MS: 300,            // 회전 버튼을 먼저 눌러도 함께 누른 것으로 보는 간격(J-03)
  LATE_MS: 1_000,                   // 누른 뒤 이보다 늦게 도착하면 버린다(J-13)
});

export const WT_2026_06 = Object.freeze({
  id: 'wt-2026-06',
  name: 'WT 2026-06',
  roundMs: 120_000,
  restMs: 60_000,
  kyeshiMs: 60_000,
  pointGap: 15,                     // null = 사용 안 함(R-30)
  penaltyLimit: 5,
  passiveTwoPoints: true,
  points: Object.freeze({ punch: 1, body: 2, head: 3, turnMultiplier: 2 }),
  judges: 3,
  quorum: 2,
  windowMs: 1_000,
  turnWindowMs: 2_000,
  repeatMs: 300,
  // 체급표 — 중·고등학생 대회에 맞춰 WT 주니어(15~17세, 제5조 5.3). 다른 연령대는 규칙 편집 창의 '공식 체급표 불러오기'(2026-12-02 사용자 결정)
  weightClasses: Object.freeze(officialClasses('wt-junior')),
});

export const KTA_2026 = Object.freeze({
  ...WT_2026_06,
  id: 'kta-2026',
  name: 'KTA 2026',
  pointGap: 12,
  passiveTwoPoints: false,
  weightClasses: Object.freeze(officialClasses('kta-high')),   // KTA 고등부(제5조 2.2)
});

export const BUILTIN_PRESETS = Object.freeze([WT_2026_06, KTA_2026]);
export const DEFAULT_PRESET_ID = WT_2026_06.id;

export const majority = (judges) => Math.floor(judges / 2) + 1;

const NAME_MAX = 40;
const ID_PATTERN = /^[a-z0-9-]{1,64}$/;
const TEN_SECONDS = 10_000;

// 필드 → [최소, 최대, 단위]. 단위의 배수만 받는다.
const MS_RANGES = Object.freeze({
  roundMs: [30_000, 180_000, TEN_SECONDS],
  restMs: [20_000, 120_000, TEN_SECONDS],
  kyeshiMs: [30_000, 180_000, TEN_SECONDS],
  windowMs: [500, 2_000, 100],
  turnWindowMs: [1_000, 3_000, 100],
  repeatMs: [150, 1_000, 50],
});
const INT_RANGES = Object.freeze({
  penaltyLimit: [3, 10],
  judges: [2, 4],
});
const POINT_RANGES = Object.freeze({ punch: [1, 10], body: [1, 10], head: [1, 10], turnMultiplier: [1, 3] });
const GAP_RANGE = [5, 30];

const inRange = (v, [min, max, step = 1]) => Number.isInteger(v) && v >= min && v <= max && v % step === 0;

/** 기술 하나(punch·body·head·turnMultiplier)의 점수가 범위 안인지 — 검사 오류는 'points' 하나라서 편집 창이 어느 칸인지 가릴 때 쓴다. */
export const pointInRange = (key, value) => Object.hasOwn(POINT_RANGES, key) && inRange(value, POINT_RANGES[key]);

function checkPoints(points) {
  if (!points || typeof points !== 'object') return false;
  return Object.keys(POINT_RANGES).every((key) => pointInRange(key, points[key]));
}

function collectErrors(p, name) {
  const errors = {};
  if (name.length < 1 || name.length > NAME_MAX) errors.name = `이름은 1~${NAME_MAX}자여야 합니다.`;
  if (p.id !== undefined && !(typeof p.id === 'string' && ID_PATTERN.test(p.id))) errors.id = '규칙 식별 정보가 올바르지 않습니다.';
  for (const [field, range] of Object.entries(MS_RANGES)) {
    if (!inRange(p[field], range)) errors[field] = '허용 범위를 벗어났습니다.';
  }
  for (const [field, range] of Object.entries(INT_RANGES)) {
    if (!inRange(p[field], range)) errors[field] = '허용 범위를 벗어났습니다.';
  }
  if (p.pointGap !== null && !inRange(p.pointGap, GAP_RANGE)) errors.pointGap = '점수차는 5~30점이거나 사용 안 함이어야 합니다.';
  if (typeof p.passiveTwoPoints !== 'boolean') errors.passiveTwoPoints = '사용 여부를 골라야 합니다.';
  if (!checkPoints(p.points)) errors.points = '기술별 점수가 허용 범위를 벗어났습니다.';
  const weightError = p.weightClasses === undefined ? null : checkWeightClasses(p.weightClasses);
  if (weightError) errors.weightClasses = weightError;
  if (!errors.judges && !inRange(p.quorum, [majority(p.judges), p.judges])) {
    errors.quorum = '득점 인정 인원은 부심의 과반 이상, 부심 수 이하여야 합니다.';
  }
  return errors;
}

/**
 * 프리셋을 검사한다(C-14, C-22). 통과하면 알려진 필드만 담은 새 객체를 돌려준다.
 * @param {unknown} p
 * @returns {{ok:true, value:object} | {ok:false, errors:Record<string,string>}}
 */
export function validatePreset(p) {
  if (!p || typeof p !== 'object') return { ok: false, errors: { preset: '규칙 값이 아닙니다.' } };
  const name = typeof p.name === 'string' ? p.name.trim() : '';
  const errors = collectErrors(p, name);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const { punch, body, head, turnMultiplier } = p.points;
  return {
    ok: true,
    value: {
      id: p.id, name,
      roundMs: p.roundMs, restMs: p.restMs, kyeshiMs: p.kyeshiMs,
      pointGap: p.pointGap, penaltyLimit: p.penaltyLimit, passiveTwoPoints: p.passiveTwoPoints,
      points: { punch, body, head, turnMultiplier },
      judges: p.judges, quorum: p.quorum,
      windowMs: p.windowMs, turnWindowMs: p.turnWindowMs, repeatMs: p.repeatMs,
      // 체급표가 없는 옛 규칙은 빈 표(명단의 체급을 고를 수 없다 — 몸무게로 나누기)
      weightClasses: { male: [...(p.weightClasses?.male ?? [])], female: [...(p.weightClasses?.female ?? [])] },
    },
  };
}
