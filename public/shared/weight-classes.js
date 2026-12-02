// 규칙의 체급표(PRD F-02·F-09, C-153·C-154 — 2026-12-02 사용자 요청 "규칙에 체급을 설정하는 것을 추가한다", 결정: 규칙마다 남·여 표 하나).
// 체급표 = 남·여 각각 상한 몸무게(kg) 목록, 가벼운 것부터. 체급 이름은 '-45kg', 마지막 상한 위는 '+78kg'(WT 표기). 순수 모듈.
// 공식 체급표(OFFICIAL_TABLES)는 규칙 원문에서 옮긴 것 — 출처는 docs/research/weight-classes-research.md.

const LIMITS_MAX = 15;
const KG_MIN = 10;
const KG_MAX = 200;
const SEX_KEY = Object.freeze({ 남자: 'male', 여자: 'female' });
const SEX_NAME = Object.freeze({ male: '남자', female: '여자' });

const kg = (n) => `${n}kg`;

/** 상한 목록 → 체급 이름들(가벼운 것부터, 마지막에 + 체급). 빈 목록이면 []. */
export const classLabels = (limits) => (limits.length ? [...limits.map((n) => `-${kg(n)}`), `+${kg(limits.at(-1))}`] : []);

/** 몸무게 → 체급 이름. 표가 비었으면 null. */
export function classOfWeight(limits, weight) {
  if (!limits.length) return null;
  const upper = limits.find((n) => weight <= n);
  return upper === undefined ? `+${kg(limits.at(-1))}` : `-${kg(upper)}`;
}

/** 규칙 값과 성별('남자'|'여자') → 그 성별의 상한 목록. 표가 없으면 []. */
export const tableOf = (rules, sex) => rules?.weightClasses?.[SEX_KEY[sex]] ?? [];

/** 입력 글 → 상한 목록. 쉼표·빈칸으로 나누고 'kg' 는 떼어 낸다. */
export function parseLimits(text) {
  const parts = String(text ?? '').replace(/kg/gi, ' ').split(/[\s,]+/).filter(Boolean);
  const value = parts.map(Number);
  if (value.some((n) => !Number.isFinite(n))) return { message: '체급은 몸무게 숫자(kg)를 쉼표로 나눠 적습니다.' };
  return { value };
}

export const formatLimits = (limits) => limits.join(', ');

const oneDecimal = (n) => Math.round(n * 10) === n * 10;

function checkSide(limits, sex) {
  const name = SEX_NAME[sex];
  if (!Array.isArray(limits) || !limits.every((n) => typeof n === 'number')) return `${name} 체급 목록이 올바르지 않습니다.`;
  if (limits.length > LIMITS_MAX) return `${name} 체급은 ${LIMITS_MAX}개까지입니다.`;
  if (limits.some((n) => n < KG_MIN || n > KG_MAX)) return `${name} 체급은 ${KG_MIN}~${KG_MAX}kg 사이여야 합니다.`;
  if (!limits.every(oneDecimal)) return `${name} 체급은 소수 한 자리까지 적습니다.`;
  if (limits.some((n, i) => i > 0 && n <= limits[i - 1])) return `${name} 체급은 가벼운 것부터 겹치지 않게 적습니다.`;
  return null;
}

/** 체급표 검사 — 맞으면 null, 틀리면 문구. */
export function checkWeightClasses(table) {
  if (!table || typeof table !== 'object') return '체급 값이 올바르지 않습니다.';
  return checkSide(table.male, 'male') ?? checkSide(table.female, 'female');
}

/**
 * 공식 체급표 — 규칙 편집 창의 '공식 체급표 불러오기'와 공식 규칙(WT 2026-06·KTA 2026)의 기본 체급.
 * @type {readonly { key: string, name: string, source: string, male: number[], female: number[] }[]}
 */
const table = (key, name, source, male, female = male) => Object.freeze({ key, name, source, male: Object.freeze(male), female: Object.freeze(female) });
const WT = 'WT 경기규칙 2026-06-01 제5조';
const KTA = 'KTA 겨루기 경기규칙 2026 제5조';
const WT_SENIOR_8 = [[54, 58, 63, 68, 74, 80, 87], [46, 49, 53, 57, 62, 67, 73]];
export const OFFICIAL_TABLES = Object.freeze([
  table('wt-junior', 'WT 주니어(15~17세)', `${WT} 5.3`, [45, 48, 51, 55, 59, 63, 68, 73, 78], [42, 44, 46, 49, 52, 55, 59, 63, 68]),
  table('wt-cadet', 'WT 카뎃(12~14세)', `${WT} 5.5`, [33, 37, 41, 45, 49, 53, 57, 61, 65], [29, 33, 37, 41, 44, 47, 51, 55, 59]),
  table('wt-senior-8', 'WT 시니어 8체급(17세 이상)', `${WT} 5.1.1`, ...WT_SENIOR_8),
  table('wt-senior-6', 'WT 시니어 6체급', `${WT} 5.1.2`, [54, 60, 67, 74, 82], [46, 51, 57, 63, 70]),
  table('wt-olympic', 'WT 올림픽 4체급', `${WT} 5.2`, [58, 68, 80], [49, 57, 67]),
  table('wt-youth-olympic', 'WT 유스올림픽 5체급', `${WT} 5.4`, [48, 55, 63, 73], [44, 49, 55, 63]),
  table('kta-high', 'KTA 고등부', `${KTA} 2.2(L-웰터급 칸이 비어 10체급 — 확인 필요)`, [52, 56, 60, 64, 68, 72, 76, 80, 84], [45, 48, 51, 54, 57, 60, 64, 68, 72]),
  table('kta-middle', 'KTA 중등부', `${KTA} 2.2`, [41, 45, 49, 53, 57, 61, 65, 69, 73, 77], [40, 43, 46, 49, 52, 55, 58, 62, 66, 70]),
  table('kta-elem-high', 'KTA 초등부 5·6학년', `${KTA} 2.1`, [32, 34, 36, 39, 42, 45, 49, 53, 57, 61], [30, 32, 34, 37, 40, 43, 47, 51, 55, 59]),
  table('kta-elem-mid', 'KTA 초등부 3·4학년', `${KTA} 2.1(남녀 구분 없는 표 — 확인 필요)`, [28, 30, 32, 34, 36, 39, 42]),
  table('kta-elem-low', 'KTA 초등부 1·2학년', `${KTA} 2.1(남녀 구분 없는 표 — 확인 필요)`, [23, 25, 27, 29, 31, 33, 35]),
  table('kta-univ', 'KTA 대학·일반부(국제대회 8체급)', `${KTA} 2.3`, ...WT_SENIOR_8),
]);

/** 공식 체급표 하나 → 규칙 값의 weightClasses. */
export const officialClasses = (key) => {
  const t = OFFICIAL_TABLES.find((x) => x.key === key);
  return t ? { male: [...t.male], female: [...t.female] } : null;
};
