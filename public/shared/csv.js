// CSV 읽기·쓰기(PRD F-03, F-72). 순수 모듈 — 화면(파일 고르기·미리보기)과 Worker(내보내기)가 함께 쓴다.
// 엑셀 한글: 엑셀은 'CSV UTF-8'이면 BOM 붙은 UTF-8, 그냥 'CSV'면 CP949 로 저장한다. UTF-8 로 먼저 엄격하게 읽고, 실패하면 CP949 로 읽는다.

const BOM = '﻿';
const NEEDS_QUOTES = /[",\r\n]/;
const FORMULA_START = /^[=+\-@\t\r]/; // 엑셀이 수식으로 읽는 첫 글자(CSV 수식 주입)

/** 파일 바이트 → 글자. UTF-8(BOM 은 뗀다)이 아니면 CP949. WHATWG 의 'euc-kr' 디코더가 CP949 확장 글자까지 읽는다. */
export function decodeCsv(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('euc-kr').decode(bytes);
  }
  return text.startsWith(BOM) ? text.slice(BOM.length) : text;
}

/**
 * RFC 4180 CSV → 행 배열. 따옴표 안의 쉼표·줄바꿈·"" 를 읽고, 줄바꿈은 CRLF·LF·CR 모두 받는다.
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; }
      else inQuotes = false;
    } else if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new Error('unclosed_quote');
  return cell !== '' || row.length > 0 ? [...rows, [...row, cell]] : rows;
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 행 배열 → CSV(CRLF). 글자 칸이 수식처럼 시작하면 앞에 ' 를 붙인다. BOM 은 부르는 쪽이 붙인다. */
export const toCsv = (rows) => rows.map((r) => r.map(cellText).join(',')).join('\r\n') + '\r\n';
