// 엑셀(.xlsx) 경기 목록 읽기(PRD F-03, C-135 — 2026-12-02 사용자 요청). 순수 모듈 — 화면이 파일을 행으로 바꿔 지금의 가져오기에 넘긴다.
// xlsx 는 zip 안의 XML 이다. 라이브러리 없이: zip 목록을 읽고, 압축은 DecompressionStream('deflate-raw')로 풀고(브라우저·workerd·Node),
// XML 은 DOMParser 없이 정규식으로 읽는다(workerd 시험에서도 돌게). 옛 형식 .xls 는 읽지 않는다(다시 저장하라고 알린다).

const SIG = Object.freeze({ local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 });
const END_MIN = 22;
const COMMENT_MAX = 0xffff;
const MAX_UNZIPPED_BYTES = 5 * 1024 * 1024;   // 항목 하나의 풀린 크기 상한 — 압축 폭탄을 막는다(경기 목록 시트는 1MB 도 안 된다)
const MAX_SHEET_ROWS = 5_000;                  // 행 번호 상한 — 거대한 r 값이 빈 줄을 끝없이 만들지 않게(가져오기는 1,000줄까지)
const MAX_COLUMNS = 64;                        // 앞 64칸만 읽는다(경기 목록은 8칸) — 거대한 열 번호가 칸을 끝없이 만들지 않게
const OLD_XLS = Object.freeze([0xd0, 0xcf, 0x11, 0xe0]);

export const XLSX_ERRORS = Object.freeze({
  unreadable: '엑셀 파일을 읽지 못했습니다 — 엑셀에서 다시 저장하거나 CSV 로 저장해 고르십시오.',
  oldXls: "옛 엑셀 형식(.xls)은 읽지 못합니다 — 엑셀에서 '다른 이름으로 저장 → Excel 통합 문서(.xlsx)'나 CSV 로 저장해 고르십시오.",
  tooBig: '엑셀 파일 안의 내용이 너무 큽니다.',
});

/** 파일 종류 — 'xlsx'(zip), 'xls'(옛 복합 문서), 'text'(CSV 로 읽는다). */
export function fileKind(bytes) {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'xlsx';
  if (OLD_XLS.every((b, i) => bytes[i] === b)) return 'xls';
  return 'text';
}

const fail = (message = XLSX_ERRORS.unreadable) => { throw new Error(message); };
const utf8 = new TextDecoder();

/** zip 중앙 목록 → 이름 → { method, size, offset }. */
function zipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stop = Math.max(0, bytes.length - END_MIN - COMMENT_MAX);
  let end = -1;
  for (let i = bytes.length - END_MIN; i >= stop && end < 0; i -= 1) if (view.getUint32(i, true) === SIG.end) end = i;
  if (end < 0) fail();
  const count = view.getUint16(end + 10, true);
  const entries = new Map();
  for (let i = 0, at = view.getUint32(end + 16, true); i < count; i += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== SIG.central) fail();
    const nameLen = view.getUint16(at + 28, true);
    const name = utf8.decode(bytes.subarray(at + 46, at + 46 + nameLen)).replaceAll('\\', '/');   // 옛 Windows 도구의 역슬래시
    entries.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return { view, entries };
}

/** 항목 하나를 글자로 — 풀린 크기를 세다가 상한을 넘으면 멈춘다. */
async function readEntry(bytes, zip, name) {
  const entry = zip.entries.get(name);
  if (!entry) return null;
  const at = entry.offset;
  if (at + 30 > bytes.length || zip.view.getUint32(at, true) !== SIG.local) fail();
  const start = at + 30 + zip.view.getUint16(at + 26, true) + zip.view.getUint16(at + 28, true);
  const data = bytes.subarray(start, start + entry.size);
  if (entry.method === 0) return utf8.decode(data);
  if (entry.method !== 8) fail();
  const chunks = [];
  let total = 0;
  try {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_UNZIPPED_BYTES) { await reader.cancel(); fail(XLSX_ERRORS.tooBig); }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof Error && err.message === XLSX_ERRORS.tooBig) throw err;
    fail();
  }
  const out = new Uint8Array(total);
  chunks.reduce((pos, c) => { out.set(c, pos); return pos + c.length; }, 0);
  return utf8.decode(out);
}

const ENTITIES = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" });
const REPLACEMENT = '\uFFFD';
const MAX_CODE_POINT = 0x10ffff;
const fromCode = (code) => (code > 0 && code <= MAX_CODE_POINT && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : REPLACEMENT);
/** XML 문자 참조를 푼다 — 범위 밖 코드는 대체 글자. 그다음 엑셀의 _xHHHH_ 이스케이프(줄바꿈 등)를 푼다. */
const unescapeXml = (s) => s
  .replace(/&(#x[0-9a-fA-F]{1,8}|#\d{1,10}|amp|lt|gt|quot|apos);/g, (_, e) => {
    if (e[0] !== '#') return ENTITIES[e];
    return fromCode(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  })
  .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => fromCode(parseInt(h, 16)));
const attr = (tag, name) => { const m = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`).exec(tag); return m ? (m[1] ?? m[2]) : null; };
const P = '(?:[A-Za-z][\\w.-]*:)?';   // 요소 이름 접두사(x:row 처럼 쓰는 도구가 있다)
/** 한 요소 안의 <t> 글자를 이어 붙인다 — 발음(<rPh>)은 뺀다. */
const PHONETIC = new RegExp(`<${P}rPh\\b[\\s\\S]*?<\\/${P}rPh>`, 'g');
const TEXT = new RegExp(`<${P}t(?:\\s[^>]*[^/>])?>([\\s\\S]*?)<\\/${P}t>`, 'g');   // 자기닫힘 <t .../> 는 빈 글자
const textOf = (xml) => [...xml.replace(PHONETIC, '').matchAll(TEXT)].map((m) => unescapeXml(m[1])).join('');

/** 첫 시트의 경로 — 통합 문서의 시트 순서(r:id → rels). 못 찾으면 sheet1. */
function firstSheetPath(workbook, rels) {
  const sheet = SHEET_TAG.exec(workbook ?? '')?.[0];
  const id = sheet && (attr(sheet, 'r:id') ?? attr(sheet, '[a-zA-Z0-9]+:id'));
  const rel = id && [...(rels ?? '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, 'Id') === id);
  const target = rel && attr(rel, 'Target');
  if (!target) return 'xl/worksheets/sheet1.xml';
  const path = (target.startsWith('/') ? target.slice(1) : `xl/${target}`).replaceAll('\\', '/');
  return path.split('/').reduce((parts, seg) => (seg === '..' ? parts.slice(0, -1) : seg === '.' || seg === '' ? parts : [...parts, seg]), []).join('/');
}

const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const VALUE = new RegExp(`<${P}v>([\\s\\S]*?)<\\/${P}v>`);
const ROW = new RegExp(`<${P}row\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${P}row>)`, 'g');
const CELL = new RegExp(`<${P}c\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${P}c>)`, 'g');
const SHEET_TAG = new RegExp(`<${P}sheet\\b[^>]*>`);
const SHARED = new RegExp(`<${P}si>([\\s\\S]*?)<\\/${P}si>|<${P}si\\/>`, 'g');
/** 'AB12' → 27. 엑셀 열은 3글자(XFD)까지 — 더 길면 읽지 않을 칸으로 본다. */
function columnIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
  if (letters.length > 3) return MAX_COLUMNS;
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

/** 셀 하나 → 글자. 공유 문자열·줄 안 문자열·수식 글자·참거짓·숫자(정수면 정수 글자). */
function cellText(tag, body, strings) {
  const type = attr(tag, 't');
  const value = VALUE.exec(body)?.[1];
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'inlineStr') return textOf(body);
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  if (value === undefined) return '';
  const text = unescapeXml(value);
  if (type === 'str' || !NUMBER.test(text)) return text;
  const number = Number(text);
  return Number.isFinite(number) && (!/^-?\d+$/.test(text) || Number.isSafeInteger(number)) ? String(number) : text;   // 긴 정수(학번 등)는 글자 그대로
}

/** 시트 XML → 행. 행·칸은 r 번호 자리에 둬서 빈 줄·빈 칸을 지킨다(오류 줄 번호가 엑셀과 같게). */
function sheetRows(xml, strings) {
  const rows = [];
  for (const row of xml.matchAll(ROW)) {
    const index = Number(attr(row[1], 'r') ?? rows.length + 1) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= MAX_SHEET_ROWS) fail(XLSX_ERRORS.tooBig);
    const cells = [];
    for (const cell of (row[2] ?? '').matchAll(CELL)) {
      const ref = attr(cell[1], 'r');
      const col = ref ? columnIndex(ref) : cells.length;
      if (col >= MAX_COLUMNS) continue;
      while (cells.length < col) cells.push('');
      cells[col] = cellText(cell[1], cell[2] ?? '', strings);
    }
    while (rows.length < index) rows.push([]);
    rows[index] = cells;
  }
  return rows;
}

/**
 * xlsx 바이트 → 첫 시트의 행(글자 칸). 못 읽으면 화면에 그대로 보일 문구로 던진다.
 * @param {Uint8Array} bytes
 * @returns {Promise<string[][]>}
 */
export async function readXlsx(bytes) {
  try {
    return await readBook(bytes);
  } catch (err) {
    fail(err instanceof Error && Object.values(XLSX_ERRORS).includes(err.message) ? err.message : XLSX_ERRORS.unreadable);   // 영어 내부 오류는 보이지 않는다
  }
  return [];
}

async function readBook(bytes) {
  if (fileKind(bytes) === 'xls') fail(XLSX_ERRORS.oldXls);
  if (fileKind(bytes) !== 'xlsx') fail();
  const zip = zipEntries(bytes);
  const [workbook, rels, shared] = await Promise.all(['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].map((n) => readEntry(bytes, zip, n)));
  if (!workbook) fail();
  const sheet = await readEntry(bytes, zip, firstSheetPath(workbook, rels));
  if (sheet === null) fail();
  const strings = shared ? [...shared.matchAll(SHARED)].map((m) => textOf(m[1] ?? '')) : [];
  return sheetRows(sheet, strings);
}
