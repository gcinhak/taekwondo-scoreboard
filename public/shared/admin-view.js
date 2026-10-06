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
  ? `기록원 ${devices.operator} · 부심 ${devices.judge} · 전광판 ${devices.board}`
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

/**
 * 발급 인쇄물의 세 조각(F-05). 한 장을 점선대로 잘라 부심석·전광판 기기·운영자에게 나눠 준다.
 * 기록원(운영자) 조각은 맨 아래에 두고, 기록원 PIN 은 이 조각에만 적는다(부심이 보지 않게).
 * @param {string} origin 예: https://tkd.gvcs.site
 * @param {{ code: string, judgePin: string, operatorPin: string, boardKey?: string }} court
 * @returns {{ role: 'judge'|'board'|'operator', title: string, audience: string, steps: string[], qr: string|null,
 *   facts: { label: string, value: string, kind: 'pin'|'code'|'url' }[] }[]}
 */
export function courtSlips(origin, court) {
  const links = courtLinks(origin, court);
  const host = new URL(origin).host;
  const code = { label: '코트 코드', value: court.code, kind: 'code' };
  return [
    {
      role: 'judge', title: '부심', audience: '부심석에 둡니다', qr: links.judge,
      steps: ['휴대폰 카메라로 QR 을 찍고 부심 PIN 을 넣은 뒤 자기 자리를 고릅니다.',
        `QR 이 안 되면 ${host} 첫 화면에 코트 코드를 넣고 '부심으로 참여'를 누릅니다.`],
      facts: [{ label: '부심 PIN', value: court.judgePin, kind: 'pin' }, code],
    },
    links.board
      ? {
        role: 'board', title: '전광판', audience: '전광판 기기를 켜는 사람에게', qr: links.board,
        steps: ['TV 에 연결한 기기의 브라우저로 QR 이나 아래 주소를 엽니다. 로그인·PIN 은 없습니다.',
          '처음 한 번 \'시작\'을 눌러 소리와 전체 화면을 켭니다.'],
        facts: [{ label: '주소', value: links.board, kind: 'url' }],
      }
      : {
        role: 'board', title: '전광판', audience: '전광판 기기를 켜는 사람에게', qr: null,
        steps: ['이번 재발급에서 전광판 링크는 바꾸지 않았습니다. 이전에 받은 링크를 그대로 씁니다.'],
        facts: [],
      },
    {
      role: 'operator', title: '기록원', audience: '기록원에게만 줍니다', qr: links.operator,
      steps: ['노트북 브라우저로 아래 주소를 열고 기록원 PIN 을 넣습니다.',
        `${host} 첫 화면에 코트 코드를 넣고 '기록원으로 참여'를 눌러도 됩니다.`],
      facts: [{ label: '기록원 PIN', value: court.operatorPin, kind: 'pin' }, code, { label: '주소', value: links.operator, kind: 'url' }],
    },
  ];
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
 * 규칙(프리셋) 편집 칸(F-02, §5.6). path 는 규칙 값의 자리, scale 은 화면 단위 → 저장 단위(초 → ms).
 * kind: number(숫자), gap(빈칸이면 사용 안 함 — R-30), bool(체크), text(이름).
 */
export const PRESET_FIELDS = Object.freeze([   // hint 의 범위는 preset.js 의 검사 범위와 같다
  { path: 'name', label: '이름', kind: 'text', hint: '40자까지, 같은 대회 안에서 겹치지 않게' },
  { path: 'roundMs', label: '라운드 시간', unit: '초', scale: 1000, kind: 'number', hint: '30~180초, 10초 단위' },
  { path: 'restMs', label: '휴식 시간', unit: '초', scale: 1000, kind: 'number', hint: '20~120초, 10초 단위' },
  { path: 'kyeshiMs', label: '계시 시간', unit: '초', scale: 1000, kind: 'number', hint: '30~180초, 10초 단위' },
  { path: 'pointGap', label: '점수차승', unit: '점', scale: 1, kind: 'gap', hint: '5~30점, 비우면 사용 안 함' },
  { path: 'penaltyLimit', label: '감점 한도', unit: '개', scale: 1, kind: 'number', hint: '3~10개' },
  { path: 'passiveTwoPoints', label: '마지막 10초 소극적 행위 감점 2점', kind: 'bool' },
  { path: 'points.punch', label: '주먹', unit: '점', scale: 1, kind: 'number', hint: '1~10점' },
  { path: 'points.body', label: '몸통', unit: '점', scale: 1, kind: 'number', hint: '1~10점' },
  { path: 'points.head', label: '머리', unit: '점', scale: 1, kind: 'number', hint: '1~10점' },
  { path: 'points.turnMultiplier', label: '회전 발차기 배수', unit: '배', scale: 1, kind: 'number', hint: '몸통·머리 점수에 곱합니다. 1~3배' },
  { path: 'judges', label: '부심 수', unit: '명', scale: 1, kind: 'number', hint: '2~4명' },
  { path: 'quorum', label: '득점 인정 인원', unit: '명', scale: 1, kind: 'number', hint: '이만큼의 부심이 눌러야 득점. 과반 이상, 부심 수 이하' },
  { path: 'windowMs', label: '득점 인정 시간', unit: '초', scale: 1000, kind: 'number', hint: '부심들의 누름을 한 득점으로 묶는 시간. 0.5~2초, 0.1초 단위' },
  { path: 'turnWindowMs', label: '회전 인정 시간', unit: '초', scale: 1000, kind: 'number', hint: '발차기와 회전 표시를 한 득점으로 묶는 시간. 1~3초, 0.1초 단위' },
  { path: 'repeatMs', label: '같은 부심 연속 누름 무시', unit: '초', scale: 1000, kind: 'number', hint: '0.15~1초, 0.05초 단위' },
]);

const seconds = (ms) => `${ms / 1000}초`;

/** 규칙 요약 한 줄(F-02) — 규칙 탭의 표와 '규칙 만들기'의 고르는 창이 함께 쓴다. */
export function rulesSummary(r) {
  return [`라운드 ${seconds(r.roundMs)}`, `휴식 ${seconds(r.restMs)}`, r.pointGap === null ? '점수차승 없음' : `점수차승 ${r.pointGap}점`,
    `감점 한도 ${r.penaltyLimit}`, `부심 ${r.judges}명·인정 ${r.quorum}명`, r.passiveTwoPoints ? '마지막 10초 소극 감점 2점' : '마지막 10초 소극 감점 2점 없음'].join(' · ');
}

/** 처음부터 만들기 — 이름 말고는 값이 없어 모든 칸이 빈칸으로 열린다(점수차승 빈칸 = 사용 안 함). */
const BLANK_START = Object.freeze({ key: 'blank', label: '처음부터 만들기', summary: '모든 값을 직접 정합니다.', base: Object.freeze({ name: '' }) });

/**
 * '규칙 만들기'에서 고를 출발점(F-02, D17) — 공식 규칙(기본 규칙이 먼저)의 값을 가져오거나 처음부터.
 * 직접 만든 규칙을 다시 쓰려면 표의 [복사해 만들기]를 쓴다.
 * @param {{ id: string, name: string, builtin: string|null, isDefault: boolean, rules: object }[]} presets
 * @returns {{ key: string, label: string, summary: string, base: object, from?: string }[]} from = 가져온 공식 규칙의 이름
 */
export function ruleStarts(presets) {
  const official = presets.filter((p) => p.builtin).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  return [
    ...official.map((p) => ({ key: p.id, from: p.name, label: `${p.name} 가져오기`, summary: rulesSummary(p.rules), base: { ...p.rules, name: `${p.name} 복사본` } })),
    BLANK_START,
  ];
}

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

/** 비어 있는 칸의 이름(칸 순서대로) — 점수차승(비우면 사용 안 함)과 체크칸은 비어도 된다. 처음부터 만들 때 무엇을 채울지 먼저 알린다. */
export function emptyFields(values) {
  return PRESET_FIELDS
    .filter((f) => f.kind !== 'bool' && f.kind !== 'gap' && String(values[f.path] ?? '').trim() === '')
    .map((f) => f.label);
}
