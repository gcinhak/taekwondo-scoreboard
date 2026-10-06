// 경기 목록 행 검사(PRD F-03, C-60). 화면(미리보기)과 서버(넣기 전에 다시 검사)가 같은 함수를 쓴다. 순수 모듈.
// 오류 문구는 칸 이름만 알려 주고 입력값(선수 이름 등)을 되돌려 주지 않는다.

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

function findCourt(courts, text) {
  return courts.find((c) => c.name === text) ?? (/^\d+$/.test(text) ? courts.find((c) => c.position === Number(text)) : undefined);
}

/** CSV 한 행 → { entry } | { message }. 번호가 비어 있으면 아직 매기지 않는다. */
function readRow(row, ctx) {
  const courtText = cellOf(row, COLUMN.court);
  if (courtText === '') return { message: '코트 칸이 비어 있습니다.' };
  const court = findCourt(ctx.courts, courtText);
  if (!court) return { message: '없는 코트입니다.' };
  const presetText = cellOf(row, COLUMN.preset);
  const preset = presetText === '' ? ctx.presets.find((p) => p.isDefault) : ctx.presets.find((p) => p.name === presetText);
  if (!preset) return { message: '없는 규칙입니다. 규칙 탭의 이름과 같게 적으십시오.' };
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
  if (body.length > MAX_ROWS) return { matches: [], errors: [{ line: null, message: `한 번에 ${MAX_ROWS}줄까지 넣을 수 있습니다.` }] };
  const firstLine = hasHeader ? 2 : 1;
  const read = body
    .map((row, i) => ({ line: i + firstLine, row }))
    .filter(({ row }) => !isBlankRow(row))
    .map(({ line, row }) => ({ line, ...readRow(row, ctx) }));
  const checked = splitDuplicates(read, ctx.usedNumbers);
  const lines = checked.filter((r) => r.entry).map((r) => r.line);
  const numbered = assignNumbers(checked.filter((r) => r.entry).map((r) => r.entry), ctx.usedNumbers);
  return {
    matches: numbered.map(({ courtPosition, ...m }, i) => ({ line: lines[i], ...m })),
    errors: checked.filter((r) => r.message).map(({ line, message }) => ({ line, message })),
  };
}
