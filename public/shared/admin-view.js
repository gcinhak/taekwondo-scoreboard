// 대회 관리 화면의 표시 규칙(PRD F-02, F-04~F-06, K19 ⑥). 순수 모듈 — 화면(public/js/admin*.js)이 쓰고 시험한다.

const PHASE_LABEL = Object.freeze({
  idle: '대기', ready: '대기', round: '진행', 'round-end': '진행', rest: '휴식', 'match-end': '종료', final: '종료',
});
const MATCH_STATUS_LABEL = Object.freeze({ pending: '대기', live: '진행', done: '끝' });
const UNKNOWN = '알 수 없음';

/** 한 대회의 코트 수 한도(F-01 — 서버 tournaments.js 와 같다). */
export const MAX_COURTS = 8;

/** 코트 DO 의 경기 단계 → 대기·진행·휴식·종료(K19 ⑥). 코트에 닿지 않았으면(null) 알 수 없음. */
export const phaseLabel = (phase) => PHASE_LABEL[phase] ?? UNKNOWN;

/** 경기 목록의 상태 → 대기·진행·끝. */
export const matchStatusLabel = (status) => MATCH_STATUS_LABEL[status] ?? UNKNOWN;

/** 연결된 기기 수(F-06). 코트에 닿지 않았으면 알 수 없음. */
export const deviceSummary = (devices) => (devices
  ? `운영자 ${devices.operator} · 부심 ${devices.judge} · 전광판 ${devices.board}`
  : UNKNOWN);

/**
 * 코트의 접속 주소(F-05). 전광판 키는 발급·재발급 응답에만 있으므로, 없으면 전광판 링크도 null.
 * @param {string} origin 예: https://tkd.gvcs.site
 * @param {{ code: string, boardKey?: string }} court
 */
export function courtLinks(origin, { code, boardKey }) {
  const c = encodeURIComponent(code);
  return {
    judge: `${origin}/c/${c}`, operator: `${origin}/op/${c}`,
    board: boardKey ? `${origin}/b/${encodeURIComponent(boardKey)}` : null,
  };
}

/** 한 칸 옮긴 새 배열(F-04 순서 바꾸기). 끝을 넘으면 그대로. */
export function moveItem(list, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/**
 * 프리셋 편집 칸(F-02, §5.6). path 는 규칙 값의 자리, scale 은 화면 단위 → 저장 단위(초 → ms).
 * kind: number(숫자), gap(빈칸이면 사용 안 함 — R-30), bool(체크), text(이름).
 */
export const PRESET_FIELDS = Object.freeze([   // hint 의 범위는 preset.js 의 검사 범위와 같다
  { path: 'name', label: '이름', kind: 'text', hint: '40자까지, 같은 대회 안에서 겹치지 않게' },
  { path: 'roundMs', label: '라운드 시간', unit: '초', scale: 1000, kind: 'number', hint: '30~180초, 10초 단위' },
  { path: 'restMs', label: '휴식 시간', unit: '초', scale: 1000, kind: 'number', hint: '20~120초, 10초 단위' },
  { path: 'kyeshiMs', label: '계시 시간', unit: '초', scale: 1000, kind: 'number', hint: '30~180초, 10초 단위' },
  { path: 'pointGap', label: '점수차 승', unit: '점', scale: 1, kind: 'gap', hint: '5~30점, 비우면 사용 안 함' },
  { path: 'penaltyLimit', label: '감점 한도', unit: '개', scale: 1, kind: 'number', hint: '3~10개' },
  { path: 'passiveTwoPoints', label: '마지막 10초 2점 규정', kind: 'bool' },
  { path: 'points.punch', label: '주먹', unit: '점', scale: 1, kind: 'number', hint: '1~10점' },
  { path: 'points.body', label: '몸통', unit: '점', scale: 1, kind: 'number', hint: '1~10점' },
  { path: 'points.head', label: '머리', unit: '점', scale: 1, kind: 'number', hint: '1~10점' },
  { path: 'points.turnMultiplier', label: '회전 배수', unit: '배', scale: 1, kind: 'number', hint: '1~3배' },
  { path: 'judges', label: '부심 수', unit: '명', scale: 1, kind: 'number', hint: '2~4명' },
  { path: 'quorum', label: '정족수', unit: '명', scale: 1, kind: 'number', hint: '과반 이상, 부심 수 이하' },
  { path: 'windowMs', label: '판정 인정 창', unit: '초', scale: 1000, kind: 'number', hint: '0.5~2초, 0.1초 단위' },
  { path: 'turnWindowMs', label: '회전 인정 창', unit: '초', scale: 1000, kind: 'number', hint: '1~3초, 0.1초 단위' },
  { path: 'repeatMs', label: '연속 입력 무시 간격', unit: '초', scale: 1000, kind: 'number', hint: '0.15~1초, 0.05초 단위' },
]);

const getPath = (obj, path) => path.split('.').reduce((v, key) => v?.[key], obj);

/** 한 자리만 바꾼 새 객체(중첩 포함 — 원본은 그대로). */
function setPath(obj, path, value) {
  const [head, ...rest] = path.split('.');
  return { ...obj, [head]: rest.length ? setPath(obj[head] ?? {}, rest.join('.'), value) : value };
}

/** 규칙 값 → 입력칸의 값(글자 또는 체크 여부). */
export function fieldValue(rules, field) {
  const v = getPath(rules, field.path);
  if (field.kind === 'bool') return v === true;
  if (field.kind === 'text') return String(v ?? '');
  if (v === null || v === undefined) return '';
  return String(v / field.scale);
}

/** 입력칸 하나 → 규칙 값. 숫자가 아니면 NaN 을 그대로 둬서 validatePreset 이 걸러 내게 한다. */
function parseField(field, raw) {
  if (field.kind === 'bool') return raw === true;
  if (field.kind === 'text') return String(raw ?? '');
  const text = String(raw ?? '').trim();
  if (field.kind === 'gap' && text === '') return null;
  return text === '' ? Number.NaN : Math.round(Number(text) * field.scale);
}

/**
 * 입력칸 값들(path → 값)로 새 규칙 객체를 만든다. 없는 칸은 원래 값 그대로.
 * @param {object} base 원래 규칙(복사할 프리셋의 rules)
 * @param {Record<string, string|boolean>} values
 */
export function rulesFromForm(base, values) {
  return PRESET_FIELDS
    .filter((f) => Object.hasOwn(values, f.path))
    .reduce((rules, f) => setPath(rules, f.path, parseField(f, values[f.path])), base);
}
