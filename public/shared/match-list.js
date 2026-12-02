// 경기 목록 행 검사(PRD F-03, C-60). 화면(미리보기)과 서버(넣기 전에 다시 검사)가 같은 함수를 쓴다. 순수 모듈.
// 오류 문구는 칸 이름과 쓸 수 있는 이름(저장된 코트·규칙)만 알려 주고 입력값(선수 이름 등)을 되돌려 주지 않는다.

export const MATCH_COLUMNS = Object.freeze(['경기 번호', '코트', '부문', '청 이름', '청 소속', '홍 이름', '홍 소속', '규칙']);
export const MAX_ROWS = 1_000;
export const TEXT_MAX = 40;
const NUMBER_RE = /^[0-9A-Za-z-]{1,12}$/;
const AUTO_NUMBER_BASE = 100;   // 경기 번호를 비우면 1코트는 101, 102 …(WT 표기 관행)
const COLUMN = Object.freeze({ number: 0, court: 1, preset: 7 });
// [필드, CSV 열, 칸 이름]
const TEXT_FIELDS = Object.freeze([
  ['division', 2, '부문'], ['chungName', 3, '청 이름'], ['chungTeam', 4, '청 소속'], ['hongName', 5, '홍 이름'], ['hongTeam', 6, '홍 소속'],
]);

/** 글자 칸 다듬기. 없으면 '', 글자가 아니면 null(형식 오류). */
const clean = (v) => {
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? v.trim() : null;
};

/**
 * 경기 번호·부문·선수 칸 검사. 한 건 추가·수정(API)과 CSV 행이 함께 쓴다.
 * @returns {{value:{number:string, division:string, chungName:string, chungTeam:string, hongName:string, hongTeam:string}} | {message:string}}
 */
export function checkTexts(input) {
  const number = clean(input.number);
  const texts = TEXT_FIELDS.map(([key]) => [key, clean(input[key])]);
  if (number === null || texts.some(([, v]) => v === null)) return { message: '칸 내용이 올바르지 않습니다.' };
  if (number !== '' && !NUMBER_RE.test(number)) return { message: '경기 번호는 영문·숫자·- 12자까지입니다.' };
  const long = TEXT_FIELDS.find((_, i) => texts[i][1].length > TEXT_MAX);
  if (long) return { message: `${long[2]}은 ${TEXT_MAX}자까지입니다.` };
  return { value: { number, ...Object.fromEntries(texts) } };
}

/** 코트 번호로 자동 경기 번호 — 쓰지 않은 것 가운데 가장 작은 것(코트 번호 × 100 + 일련번호). */
export function nextNumber(courtPosition, used) {
  for (let k = 1; ; k += 1) {
    const candidate = String(courtPosition * AUTO_NUMBER_BASE + k);
    if (!used.has(candidate)) return candidate;
  }
}

const cellOf = (row, i) => (typeof row[i] === 'string' ? row[i].trim() : '');
const isBlankRow = (row) => row.every((c) => typeof c !== 'string' || c.trim() === '');

const GUIDE_MARK = '#';   // 이것으로 시작하는 줄은 안내 — 읽지 않는다(경기 번호는 영문·숫자·- 만이라 겹치지 않는다)
const NAMES_SHOWN = 10;   // 안내·오류 문구에 늘어놓는 이름 수(넘으면 '외 N개')
const isGuideRow = (row) => cellOf(row, 0).startsWith(GUIDE_MARK);

/** 규칙 탭에서 [사용]을 켠 규칙(C-151 — inUse 가 없는 옛 값은 켠 것으로 본다). 기본 규칙은 늘 켜져 있다. */
export const inUse = (p) => p.isDefault || p.inUse !== false;

/** 쓸 수 있는 규칙 이름 — 사용하는 것만, 기본 규칙이 먼저, 나머지는 받은 순서(양식·화면 안내·오류 문구가 함께 쓴다). */
export function ruleNames(presets) {
  const usable = presets.filter(inUse);
  return [...usable.filter((p) => p.isDefault), ...usable.filter((p) => !p.isDefault)].map((p) => p.name);
}

const listed = (names) => (names.length > NAMES_SHOWN
  ? `${names.slice(0, NAMES_SHOWN).join(', ')} 외 ${names.length - NAMES_SHOWN}개`
  : names.join(', '));
const defaultRuleName = (presets) => presets.find((p) => p.isDefault)?.name ?? '기본 규칙';
const SHEET_LISTS = '목록';
const columnLetter = (i) => String.fromCharCode(65 + i);   // 경기 목록 칸은 8개 — A~H
const listRange = (column, count) => `'${SHEET_LISTS}'!$${column}$2:$${column}$${Math.max(2, count + 1)}`;
const TEMPLATE_WIDTHS = Object.freeze([10, 12, 26, 14, 14, 14, 14, 18]);

/**
 * 옛 CSV 양식의 줄(2026-12-02 까지 [양식 받기]가 내려 주던 것 — 지금은 templateBook 의 엑셀 양식). 그때 받은 양식을 그대로 채워
 * 올려도 되도록 '#' 안내 줄 건너뛰기를 지키는 시험이 쓴다. — 머리글, 쓸 수 있는 규칙·코트(칸마다 이름 하나 — 엑셀에서 복사해 붙이기 쉽게), 설명.
 * '#' 줄은 가져올 때 건너뛴다(checkMatchRows). 양식을 받는 때의 이름이라 규칙을 더 만들면 양식을 다시 받는다.
 * @param {{ courts: {name:string}[], presets: {name:string, isDefault:boolean}[] }} p
 */
export function templateRows({ courts, presets }) {
  return [
    [...MATCH_COLUMNS],
    [`${GUIDE_MARK} 쓸 수 있는 규칙`, ...ruleNames(presets)],
    [`${GUIDE_MARK} 쓸 수 있는 코트`, ...courts.map((c) => c.name)],
    [`${GUIDE_MARK} #으로 시작하는 줄은 읽지 않습니다. 한 줄에 한 경기씩 적고, 규칙을 비우면 기본 규칙(${defaultRuleName(presets)}), 코트는 번호(1·2…)로 적어도 됩니다.`],
  ];
}

/**
 * 엑셀 경기 목록 양식(C-152 — 2026-12-02 사용자 요청: 코트는 코트 탭의 코트만, 규칙은 사용하는 규칙만 드롭다운으로).
 * 첫 시트 '경기 목록'은 머리글만 두고 코트·규칙 칸(2~1001행)에 둘째 시트 '목록'의 범위를 고르는 목록 검사를 건다. '목록' 시트에는
 * 코트·규칙 이름과 안내. 가져오기는 첫 시트만 읽는다. 받는 때의 이름이라 코트·규칙을 바꾸면 양식을 다시 받는다.
 * @param {{ courts: {name:string}[], presets: {name:string, isDefault:boolean, inUse?:boolean}[] }} p
 * @returns {{ name: string, rows: string[][], widths?: number[], validations?: {sqref:string, source:string, error:string}[] }[]} xlsx-write.js 의 writeBook 입력
 */
export function templateBook({ courts, presets }) {
  const rules = ruleNames(presets);
  const notes = [
    '안내',
    "'경기 목록' 시트에 한 줄에 한 경기씩 적습니다.",
    '코트·규칙 칸은 칸을 누르면 나오는 목록에서 고릅니다.',
    `규칙을 비우면 기본 규칙(${defaultRuleName(presets)})입니다.`,
    '경기 번호를 비우면 코트 번호 + 일련번호(1코트는 101, 102 …)입니다.',
    '코트를 늘리거나 규칙의 [사용]을 바꿨으면 양식을 다시 받으십시오.',
  ];
  const height = Math.max(courts.length, rules.length, notes.length - 1) + 1;
  const lists = Array.from({ length: height }, (_, r) => (r === 0
    ? ['코트', '규칙', notes[0]]
    : [courts[r - 1]?.name ?? '', rules[r - 1] ?? '', notes[r] ?? '']));
  const last = MAX_ROWS + 1;
  return [
    {
      name: '경기 목록', rows: [[...MATCH_COLUMNS]], widths: [...TEMPLATE_WIDTHS],
      validations: [
        { sqref: `${columnLetter(COLUMN.court)}2:${columnLetter(COLUMN.court)}${last}`, source: listRange('A', courts.length), error: '코트 탭에 있는 코트만 고를 수 있습니다.' },
        { sqref: `${columnLetter(COLUMN.preset)}2:${columnLetter(COLUMN.preset)}${last}`, source: listRange('B', rules.length), error: '규칙 탭에서 사용하는 규칙만 고를 수 있습니다(비우면 기본 규칙).' },
      ],
    },
    { name: SHEET_LISTS, rows: lists },
  ];
}

function findCourt(courts, text) {
  return courts.find((c) => c.name === text) ?? (/^\d+$/.test(text) ? courts.find((c) => c.position === Number(text)) : undefined);
}

/** CSV 한 행 → { entry } | { message }. 번호가 비어 있으면 아직 매기지 않는다. */
function readRow(row, ctx) {
  const courtText = cellOf(row, COLUMN.court);
  if (courtText === '') return { message: '코트 칸이 비어 있습니다.' };
  const court = findCourt(ctx.courts, courtText);
  if (!court) return { message: `없는 코트입니다. 쓸 수 있는 코트: ${listed(ctx.courts.map((c) => c.name))}(번호로 적어도 됩니다).` };
  const presetText = cellOf(row, COLUMN.preset);
  const preset = presetText === '' ? ctx.presets.find((p) => p.isDefault) : ctx.presets.find((p) => p.name === presetText);
  if (preset && !inUse(preset)) {
    return { message: `사용하지 않는 규칙입니다. 규칙 탭에서 [사용]을 켜거나 쓸 수 있는 규칙을 적으십시오: ${listed(ruleNames(ctx.presets))}(비우면 ${defaultRuleName(ctx.presets)}).` };
  }
  if (!preset) return { message: `없는 규칙입니다. 쓸 수 있는 규칙: ${listed(ruleNames(ctx.presets))}(비우면 ${defaultRuleName(ctx.presets)}).` };
  const fields = Object.fromEntries(TEXT_FIELDS.map(([key, col]) => [key, cellOf(row, col)]));
  const checked = checkTexts({ number: cellOf(row, COLUMN.number), ...fields });
  if (checked.message) return { message: checked.message };
  return { entry: { ...checked.value, courtId: court.id, courtPosition: court.position, presetId: preset.id } };
}

/** 번호가 겹치는 행을 오류로 돌린다 — 이미 있는 번호, 그리고 파일 안에서 두 번 이상 나온 번호(모두). */
function splitDuplicates(read, usedNumbers) {
  const used = new Set(usedNumbers);
  const counts = read.reduce((m, r) => (r.entry?.number ? m.set(r.entry.number, (m.get(r.entry.number) ?? 0) + 1) : m), new Map());
  return read.map((r) => {
    if (!r.entry?.number) return r;
    if (used.has(r.entry.number)) return { line: r.line, message: '이미 있는 경기 번호입니다.' };
    return counts.get(r.entry.number) > 1 ? { line: r.line, message: '파일 안에서 경기 번호가 겹칩니다.' } : r;
  });
}

/** 비어 있는 번호를 매긴다. 이미 있는 번호와 파일에 적힌 번호를 피한다. */
function assignNumbers(entries, usedNumbers) {
  const used = new Set([...usedNumbers, ...entries.map((e) => e.number).filter(Boolean)]);
  return entries.map((e) => {
    if (e.number) return e;
    const number = nextNumber(e.courtPosition, used);
    used.add(number);
    return { ...e, number };
  });
}

/**
 * CSV 행(머리글 있어도 됨)을 검사해 넣을 경기와 오류 행으로 나눈다. 모든 칸이 빈 행은 건너뛴다.
 * @param {string[][]} rows
 * @param {{courts:{id:string,name:string,position:number}[], presets:{id:string,name:string,isDefault:boolean}[], usedNumbers:string[]}} ctx
 * @returns {{matches:object[], errors:{line:number|null, message:string}[]}} line 은 CSV 레코드 번호(1부터, 머리글 포함) —
 *   엑셀에 보이는 행 번호와 같다. 따옴표 안 줄바꿈이 있으면 텍스트 편집기의 줄 번호와는 다를 수 있다.
 */
export function checkMatchRows(rows, ctx) {
  const hasHeader = rows.length > 0 && cellOf(rows[0], 0) === MATCH_COLUMNS[0];
  const body = hasHeader ? rows.slice(1) : rows;
  if (body.filter((row) => !isGuideRow(row)).length > MAX_ROWS) return { matches: [], errors: [{ line: null, message: `한 번에 ${MAX_ROWS}줄까지 넣을 수 있습니다.` }] };
  const firstLine = hasHeader ? 2 : 1;
  const read = body
    .map((row, i) => ({ line: i + firstLine, row }))
    .filter(({ row }) => !isBlankRow(row) && !isGuideRow(row))   // 빈 줄과 '#' 안내 줄은 건너뛴다(줄 번호는 그대로)
    .map(({ line, row }) => ({ line, ...readRow(row, ctx) }));
  const checked = splitDuplicates(read, ctx.usedNumbers);
  const lines = checked.filter((r) => r.entry).map((r) => r.line);
  const numbered = assignNumbers(checked.filter((r) => r.entry).map((r) => r.entry), ctx.usedNumbers);
  return {
    matches: numbered.map(({ courtPosition, ...m }, i) => ({ line: lines[i], ...m })),
    errors: checked.filter((r) => r.message).map(({ line, message }) => ({ line, message })),
  };
}
