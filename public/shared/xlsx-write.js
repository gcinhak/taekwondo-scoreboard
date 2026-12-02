// 엑셀(.xlsx) 쓰기(PRD F-09, C-140 — 2026-12-02 사용자 요청: 대진을 경기 목록 양식으로 내려받기). 순수 모듈, 라이브러리 없이.
// 2026-12-02: 시트 여럿과 목록 검사(드롭다운)도 — 경기 목록 양식의 코트·규칙 칸(C-152). 칸은 모두 글자(inlineStr — sharedStrings 없이). zip 은 압축하지 않고(stored) 항목마다 CRC-32 를 적는다 — CRC 가 틀리면
// 엑셀이 손상된 파일로 본다. 읽기는 xlsx.js(readXlsx)가 하고, 시험은 쓴 것을 다시 읽어 본다.

const SIG = Object.freeze({ local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 });
const ZIP_VERSION = 20;
const DOS_DATE_1980_01_01 = (1 << 5) | 1;
const WIDTH_MIN = 8;
const WIDTH_MAX = 60;
const NS = 'http://schemas.openxmlformats.org';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** XML 글자 — 특수 문자를 바꾸고, XML 에 쓸 수 없는 제어 문자는 뺀다. */
const escapeXml = (text) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** 0 → 'A', 26 → 'AA'. */
function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** 열 너비 — 가장 긴 칸에 맞춘다(한글은 두 칸). */
function columnWidths(rows) {
  const widths = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      const w = [...String(cell ?? '')].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0) + 2;
      widths[i] = Math.min(WIDTH_MAX, Math.max(widths[i] ?? WIDTH_MIN, w));
    });
  }
  return widths;
}

/** 목록 검사(드롭다운) — source 는 다른 시트의 범위 수식("'목록'!$A$2:$A$3"). 목록에 없는 값은 막는다. */
function validationsXml(validations) {
  if (!validations?.length) return '';
  const one = (v) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="고를 수 없는 값" error="${escapeXml(v.error ?? '')}" sqref="${v.sqref}">`
    + `<formula1>${escapeXml(v.source)}</formula1></dataValidation>`;
  return `<dataValidations count="${validations.length}">${validations.map(one).join('')}</dataValidations>`;
}

function sheetXml({ rows, widths: fixed, validations }) {
  const widths = fixed ?? columnWidths(rows);
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const body = rows.map((row, r) => {
    const cells = row.map((cell, c) => [c, String(cell ?? '')]).filter(([, text]) => text !== '')
      .map(([c, text]) => `<c r="${columnName(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`);
    return cells.length ? `<row r="${r + 1}">${cells.join('')}</row>` : '';
  }).join('');
  return `${XML_HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main">${cols}<sheetData>${body}</sheetData>${validationsXml(validations)}</worksheet>`;
}

function bookFiles(sheets) {
  const rel = `${NS}/officeDocument/2006/relationships`;
  const n = sheets.map((_, i) => i + 1);
  return [
    ['[Content_Types].xml', `${XML_HEAD}<Types xmlns="${NS}/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>'],
    ['_rels/.rels', `${XML_HEAD}<Relationships xmlns="${NS}/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML_HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${rel}">`
      + `<sheets>${sheets.map((sh, i) => `<sheet name="${escapeXml(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML_HEAD}<Relationships xmlns="${NS}/package/2006/relationships">`
      + n.map((i) => `<Relationship Id="rId${i}" Type="${rel}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('') + '</Relationships>'],
    ...sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh)]),
  ];
}

/** 압축하지 않은 zip — 로컬 머리 + 내용, 중앙 목록, 끝 기록. */
function zipStored(files) {
  const encoder = new TextEncoder();
  const entries = files.map(([name, text]) => ({ name: encoder.encode(name), data: encoder.encode(text) }));
  const localSize = entries.reduce((n, e) => n + 30 + e.name.length + e.data.length, 0);
  const centralSize = entries.reduce((n, e) => n + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  const common = (at, e) => {
    view.setUint16(at, ZIP_VERSION, true);
    view.setUint16(at + 2, 0, true);                 // 플래그
    view.setUint16(at + 4, 0, true);                 // 저장(압축 없음)
    view.setUint16(at + 6, 0, true);                 // 시각
    view.setUint16(at + 8, DOS_DATE_1980_01_01, true);
    view.setUint32(at + 10, e.crc, true);
    view.setUint32(at + 14, e.data.length, true);
    view.setUint32(at + 18, e.data.length, true);
    view.setUint16(at + 22, e.name.length, true);
  };
  let at = 0;
  const placed = entries.map((e) => {
    const entry = { ...e, crc: crc32(e.data), offset: at };
    view.setUint32(at, SIG.local, true);
    common(at + 4, entry);
    out.set(e.name, at + 30);
    out.set(e.data, at + 30 + e.name.length);
    at += 30 + e.name.length + e.data.length;
    return entry;
  });
  for (const e of placed) {
    view.setUint32(at, SIG.central, true);
    view.setUint16(at + 4, ZIP_VERSION, true);       // 만든 판
    common(at + 6, e);
    view.setUint32(at + 42, e.offset, true);
    out.set(e.name, at + 46);
    at += 46 + e.name.length;
  }
  view.setUint32(at, SIG.end, true);
  view.setUint16(at + 8, placed.length, true);
  view.setUint16(at + 10, placed.length, true);
  view.setUint32(at + 12, centralSize, true);
  view.setUint32(at + 16, localSize, true);
  return out;
}

/**
 * 행(글자 칸) → xlsx 바이트. 빈 칸은 쓰지 않는다.
 * @param {string[][]} rows
 * @param {{ sheetName?: string }} [options]
 * @returns {Uint8Array}
 */
export function writeXlsx(rows, { sheetName = '경기 목록' } = {}) {
  return writeBook([{ name: sheetName, rows }]);
}

/**
 * 시트 여럿 → xlsx 바이트. 첫 시트가 엑셀에서 처음 열리는 시트이고 읽기(readXlsx)도 첫 시트만 본다.
 * @param {{ name: string, rows: string[][], widths?: number[], validations?: { sqref: string, source: string, error?: string }[] }[]} sheets
 * @returns {Uint8Array}
 */
export function writeBook(sheets) {
  return zipStored(bookFiles(sheets));
}
