// 대회 관리 화면의 표시 규칙(PRD F-02, F-04~F-06, K19 ⑥). 순수 모듈 — 화면(public/js/admin*.js)이 쓰고 시험한다.
import { OFFICIAL_TABLES } from './weight-classes.js';
import { pointInRange, validatePreset } from './preset.js';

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
        // 전광판 키를 모를 때 — 보관하기 전에 발급했거나 서버에 보관 설정이 없을 때 링크를 바꾸지 않고 재발급한 코트(K25)
        steps: ['전광판 링크는 이 안내지에 없습니다(보관하기 전에 발급한 링크). 켜져 있는 전광판은 그대로 씁니다.',
          '전광판을 다시 열어야 하면 관리자가 접속 탭의 [PIN 재발급]에서 \'전광판 링크도 바꾸기\'를 골라 새 안내지를 뽑습니다.'],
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
 * 규칙(프리셋) 편집 칸(F-02, §5.6). path 는 규칙 값의 자리, scale 은 화면 단위 → 저장 단위(초 → ms), group 은 편집 창의 묶음(PRESET_GROUPS).
 * kind: number(숫자), gap(빈칸이면 사용 안 함 — R-30), bool(체크), text(이름). hint 는 칸 아래 한 줄 — 범위는 preset.js 의 검사 범위와 같다.
 */
export const PRESET_FIELDS = Object.freeze([
  { path: 'name', label: '이름', kind: 'text', hint: '40자까지, 같은 대회 안에서 겹치지 않게', placeholder: '예: 중등부 1분 30초' },
  { path: 'roundMs', label: '라운드 시간', unit: '초', scale: 1000, kind: 'number', group: 'time', hint: '30~180초, 10초 단위' },
  { path: 'restMs', label: '휴식 시간', unit: '초', scale: 1000, kind: 'number', group: 'time', hint: '20~120초, 10초 단위' },
  { path: 'kyeshiMs', label: '계시 시간', unit: '초', scale: 1000, kind: 'number', group: 'time', hint: '30~180초, 10초 단위' },
  { path: 'pointGap', label: '점수차승', unit: '점', scale: 1, kind: 'gap', group: 'decide', hint: '5~30점, 비우면 사용 안 함' },
  { path: 'penaltyLimit', label: '감점 한도', unit: '개', scale: 1, kind: 'number', group: 'decide', hint: '3~10개' },
  { path: 'passiveTwoPoints', label: '마지막 10초 소극적 행위 감점 2점', kind: 'bool', group: 'decide', hint: "켜면 라운드 마지막 10초에 기록원 화면에 '소극 감점(+2)'이 나옵니다(상대 2점)" },
  { path: 'points.punch', label: '주먹', unit: '점', scale: 1, kind: 'number', group: 'points', hint: '1~10점' },
  { path: 'points.body', label: '몸통', unit: '점', scale: 1, kind: 'number', group: 'points', hint: '1~10점' },
  { path: 'points.head', label: '머리', unit: '점', scale: 1, kind: 'number', group: 'points', hint: '1~10점' },
  { path: 'points.turnMultiplier', label: '회전 발차기 배수', unit: '배', scale: 1, kind: 'number', group: 'points', hint: '1~3배(정수), 몸통·머리 점수에 곱함' },
  { path: 'judges', label: '부심 수', unit: '명', scale: 1, kind: 'number', group: 'judging', hint: '2~4명' },
  { path: 'quorum', label: '득점 인정 인원', unit: '명', scale: 1, kind: 'number', group: 'judging', hint: '과반 이상, 부심 수 이하' },
  { path: 'windowMs', label: '득점 인정 시간', unit: '초', scale: 1000, kind: 'number', group: 'judging', hint: '0.5~2초, 0.1초 단위' },
  { path: 'turnWindowMs', label: '회전 인정 시간', unit: '초', scale: 1000, kind: 'number', group: 'judging', hint: '1~3초, 0.1초 단위' },
  { path: 'repeatMs', label: '같은 부심 연속 누름 무시', unit: '초', scale: 1000, kind: 'number', group: 'judging', hint: '0.15~1초, 0.05초 단위' },
]);

/**
 * 편집 창의 묶음(F-02) — 자주 고치는 경기 시간이 먼저, 보통 그대로 두는 부심 판정이 끝. 이름 칸은 묶음 위에 따로 둔다.
 * help 는 펼쳐 보는 설명(J-01·J-02 득점, J-03 회전, J-10 연속 누름).
 */
export const PRESET_GROUPS = Object.freeze([
  { key: 'time', label: '경기 시간' },
  { key: 'decide', label: '승패와 감점' },
  { key: 'points', label: '기술별 점수' },
  {
    key: 'judging', label: '부심 판정', note: '보통 그대로 둡니다',
    help: [
      '득점 — 득점 인정 시간 안에 득점 인정 인원만큼의 부심이 같은 기술을 누르면 득점입니다.',
      '회전 — 첫 누름부터 회전 인정 시간 안에 득점 인정 인원만큼 회전을 누르면 몸통·머리 점수에 회전 발차기 배수를 곱합니다.',
      '연속 누름 — 같은 부심이 같은 단추를 이 시간 안에 다시 누르면 한 번으로 셉니다.',
      '부심 수·득점 인정 인원은 기록원 화면의 [부심 설정]에서도 바꿀 수 있습니다.',
    ],
  },
].map((g) => Object.freeze({ ...g, fields: PRESET_FIELDS.filter((f) => f.group === g.key) })));

const seconds = (ms) => `${ms / 1000}초`;

/** 규칙의 주요 값 여섯(F-02) — 규칙 탭 표의 한 줄 요약과 '규칙 만들기' 고르는 창의 꼬리표가 함께 쓴다. */
export function ruleFacts(r) {
  return [`라운드 ${seconds(r.roundMs)}`, `휴식 ${seconds(r.restMs)}`, r.pointGap === null ? '점수차승 없음' : `점수차승 ${r.pointGap}점`,
    `감점 한도 ${r.penaltyLimit}`, `부심 ${r.judges}명·인정 ${r.quorum}명`, r.passiveTwoPoints ? '마지막 10초 소극 감점 2점' : '마지막 10초 소극 감점 2점 없음', weightFact(r)];
}

const sameList = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);
const classCount = (limits) => (limits.length ? `${limits.length + 1}개` : '없음');

/** 체급 꼬리표(C-153) — 공식 체급표와 같으면 그 이름, 아니면 남·여 체급 수. */
function weightFact(r) {
  const male = r.weightClasses?.male ?? [];
  const female = r.weightClasses?.female ?? [];
  if (!male.length && !female.length) return '체급표 없음';
  const official = OFFICIAL_TABLES.find((t) => sameList(t.male, male) && sameList(t.female, female));
  return official ? `체급 ${official.name}` : `체급 남 ${classCount(male)}·여 ${classCount(female)}`;
}

/** 규칙 요약 한 줄(F-02) — 규칙 탭의 표. */
export const rulesSummary = (r) => ruleFacts(r).join(' · ');

/** 처음부터 만들기 — 이름 말고는 값이 없어 모든 칸이 빈칸으로 열린다(점수차승 빈칸 = 사용 안 함). */
const BLANK_START = Object.freeze({
  key: 'blank', label: '처음부터 만들기', summary: '모든 값을 직접 정합니다.', facts: Object.freeze([]), base: Object.freeze({ name: '' }),
});

/**
 * '규칙 만들기'에서 고를 출발점(F-02, D17) — 공식 규칙(기본 규칙이 먼저)의 값을 가져오거나 처음부터.
 * 공식 규칙마다 주요 값 꼬리표(facts)를 주고, 기본 규칙(diffFrom)과 다른 값은 differs 로 표시한다(KTA 2026 의 점수차승·소극 감점).
 * 직접 만든 규칙을 다시 쓰려면 표의 [복사해 만들기]를 쓴다.
 * @param {{ id: string, name: string, builtin: string|null, isDefault: boolean, rules: object }[]} presets
 * @returns {{ key: string, label: string, summary: string, facts: { text: string, differs: boolean }[], base: object, from?: string, diffFrom?: string }[]}
 *   from = 가져온 공식 규칙의 이름
 */
export function ruleStarts(presets) {
  const official = presets.filter((p) => p.builtin).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const reference = official[0];
  const referenceFacts = reference ? ruleFacts(reference.rules) : [];
  return [
    ...official.map((p) => ({
      key: p.id, from: p.name, label: `${p.name} 가져오기`, summary: rulesSummary(p.rules), base: { ...p.rules, name: `${p.name} 복사본` },
      diffFrom: reference.name,
      facts: ruleFacts(p.rules).map((text, i) => ({ text, differs: p !== reference && text !== referenceFacts[i] })),
    })),
    BLANK_START,
  ];
}

const getPath = (obj, path) => path.split('.').reduce((v, key) => v?.[key], obj);
const FLOAT_TOLERANCE = 1e-6;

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
  if (text === '') return Number.NaN;
  const scaled = Number(text) * field.scale;   // 단위 바꿈의 부동소수 오차(2.01초 → 2009.9999…)만 바로잡는다 — 1.5배·2.5점은 그대로 둬 검사에서 걸리게(몰래 반올림하지 않는다)
  const nearest = Math.round(scaled);
  return Math.abs(scaled - nearest) < FLOAT_TOLERANCE ? nearest : scaled;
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

/** 비어 있는 칸(칸 순서대로) — 점수차승(비우면 사용 안 함)과 체크칸은 비어도 된다. 처음부터 만들 때 무엇을 채울지 먼저 알린다. */
const emptyDefs = (values) => PRESET_FIELDS
  .filter((f) => f.kind !== 'bool' && f.kind !== 'gap' && String(values[f.path] ?? '').trim() === '');

/** 검사 오류(validatePreset 의 키)에 걸린 칸 — 기술별 점수는 오류가 'points' 하나라서 기술마다 범위를 다시 재 어느 칸인지 가린다. */
const invalidDefs = (errors, rules) => PRESET_FIELDS.filter((f) => (f.path.startsWith('points.')
  ? Object.hasOwn(errors, 'points') && !pointInRange(f.path.slice('points.'.length), getPath(rules, f.path))
  : Object.hasOwn(errors, f.path)));

const failure = (defs, lead) => ({ ok: false, paths: defs.map((f) => f.path), message: `${lead}: ${defs.map((f) => f.label).join(', ')}` });

/**
 * 편집 창 검사(F-02) — 빈 칸이 있으면 범위보다 먼저 빈 칸만, 없으면 범위를 벗어난 칸을 칸 순서대로 돌려준다(화면이 칸마다 표시한다).
 * 보내기 전 화면 검사이고 서버도 다시 검사한다.
 * @param {object} base 원래 규칙(가져온 공식 규칙·복사할 규칙, 처음부터면 이름뿐)
 * @param {Record<string, string|boolean>} values 입력칸 값들(path → 값)
 * @returns {{ ok: true, value: object } | { ok: false, paths: string[], message: string }}
 */
export function checkRuleForm(base, values) {
  const empty = emptyDefs(values);
  if (empty.length) return failure(empty, '빈 칸을 채우십시오');
  const rules = rulesFromForm(base, values);
  const checked = validatePreset(rules);
  if (checked.ok) return checked;
  const invalid = invalidDefs(checked.errors, rules);
  return invalid.length
    ? failure(invalid, '빨갛게 표시한 칸을 고치십시오')
    : { ok: false, paths: [], message: Object.values(checked.errors).join(' ') };   // 칸에 없는 값(식별 정보 등)의 오류
}

/**
 * 서버가 거절한 규칙에서 표시할 칸 — 같은 이름(409 conflict)은 이름 칸, 칸별 오류(400 fields — validatePreset 의 키)는 그 칸.
 * 기술별 점수는 서버 오류가 'points' 하나라 네 칸을 모두 표시한다. 연결 오류 등은 칸 없음(문구만).
 * @param {{ code?: string, fields?: Record<string, string> }|undefined} err
 */
export function serverErrorPaths(err) {
  if (err?.code === 'conflict') return ['name'];
  const keys = Object.keys(err?.fields ?? {});
  return PRESET_FIELDS
    .filter((f) => keys.includes(f.path) || (f.path.startsWith('points.') && keys.includes('points')))
    .map((f) => f.path);
}

/** 원래 값과 달라진 칸(칸 순서대로, 이름은 빼고) — 편집 창이 '바뀜'을 붙인다. 같은 수를 다르게 적은 것(60 과 60.0)은 같다. */
export function changedPaths(base, values) {
  const next = rulesFromForm(base, values);
  return PRESET_FIELDS
    .filter((f) => f.kind !== 'text' && Object.hasOwn(values, f.path) && !Object.is(getPath(next, f.path), getPath(base, f.path)))
    .map((f) => f.path);
}

/** 경기 칸에 보이는 선수 글의 최대 글자 수 — 넘으면 뒤를 '..'으로 줄인다(목록 칸·대진표 상자가 넓어지지 않게). */
export const NAME_SHOWN_MAX = 12;

const NAME_KEEP_MIN = 2;   // 소속이 길어도 이름은 이만큼은 보인다
const CLASS_TEAM = /^(\d+)\s*학년\s*(\d+)\s*반$/;

/** 소속 'N학년 M반' → 'N-M'(학교 대회 명단 — 2026-12-02 사용자 요청). 그 밖의 소속은 그대로. */
export const shortTeam = (team) => (team ?? '').trim().replace(CLASS_TEAM, '$1-$2');

/**
 * 경기 칸의 선수 표시(2026-12-02 사용자 요청) — '이름(소속)', 소속이 없으면 이름만. 최대 글자 수를 넘으면 괄호 안 소속은 그대로 두고
 * 이름만 줄여 '이름..(소속)'. full 은 줄이지 않은 글 — 화면은 title 로 마우스를 올리면 보인다.
 * @returns {{ full: string, shown: string }}
 */
export function playerLabel(name, team, max = NAME_SHOWN_MAX) {
  if (!name) return { full: '', shown: '' };
  const tail = shortTeam(team) ? `(${shortTeam(team)})` : '';
  const full = `${name}${tail}`;
  const chars = Array.from(name);
  const room = Math.max(NAME_KEEP_MIN, max - Array.from(tail).length);
  return { full, shown: chars.length > room ? `${chars.slice(0, room).join('')}..${tail}` : full };
}
