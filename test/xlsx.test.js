// 엑셀(.xlsx) 경기 목록 읽기(public/shared/xlsx.js) — PRD F-03(2026-12-02 사용자 요청: 경기 추가에 엑셀 파일 올리기), C-135.
// 시험용 xlsx 는 여기서 zip 을 직접 짜서 만든다(합성 이름만).
import { describe, expect, it } from 'vitest';
import { fileKind, readXlsx } from '../public/shared/xlsx.js';
import { writeBook, writeXlsx } from '../public/shared/xlsx-write.js';

const utf8 = (s) => new TextEncoder().encode(s);

async function deflate(data) {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}

/** 최소 zip(로컬 머리·중앙 목록·끝 기록). CRC 는 읽는 쪽이 보지 않으므로 0. */
async function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, text, compress = true } of files) {
    const raw = utf8(text);
    const data = compress ? await deflate(raw) : raw;
    const nameBytes = utf8(name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, compress ? 8 : 0, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, nameBytes.length, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(10, compress ? 8 : 0, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, raw.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  all.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
}

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="경기 목록" sheetId="2" r:id="rId5"/><sheet name="메모" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const RELS = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet9.xml"/></Relationships>`;
const STRINGS = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
<si><t>경기 번호</t></si><si><r><rPr><b/></rPr><t>합성 </t></r><r><t xml:space="preserve">청일</t></r></si>
<si><t>가상 &amp; 중 &lt;3반&gt; &#54633;</t><rPh sb="0" eb="1"><t>ふりがな</t></rPh></si><si><t/></si></sst>`;
const SHEET = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>부문</t></is></c></row>
<row r="3" spans="1:9"><c r="A3"><v>101</v></c><c r="B3" t="s"><v>1</v></c><c r="D3" t="s"><v>2</v></c><c r="E3" s="1"/>
<c r="F3" t="str"><f>"1"&amp;"코트"</f><v>1코트</v></c><c r="G3" t="b"><v>1</v></c><c r="H3"><v>2.5</v></c><c r="I3"><v>1E2</v></c></row>
<row r="4"><c r="A4" t="s"><v>3</v></c></row></sheetData></worksheet>`;
const DECOY = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>메모 시트</t></is></c></row></sheetData></worksheet>';

const book = (overrides = {}) => zip([
  { name: '[Content_Types].xml', text: '<Types/>', compress: false },
  { name: 'xl/workbook.xml', text: WORKBOOK },
  { name: 'xl/_rels/workbook.xml.rels', text: RELS },
  { name: 'xl/sharedStrings.xml', text: STRINGS },
  { name: 'xl/worksheets/sheet1.xml', text: DECOY },
  { name: 'xl/worksheets/sheet9.xml', text: overrides.sheet ?? SHEET, compress: overrides.compressSheet ?? true },
]);

describe('C-135 엑셀(.xlsx) 경기 목록 읽기', () => {
  it('통합 문서의 첫 시트를 행으로 — 공유 문자열·줄 안 문자열·서식 글자·글자 참조, 빈 칸과 빈 줄은 자리를 지킨다(줄 번호가 엑셀과 같게)', async () => {
    const rows = await readXlsx(await book());

    expect(rows).toEqual([
      ['경기 번호', '', '부문'],
      [],
      ['101', '합성 청일', '', '가상 & 중 <3반> 합', '', '1코트', 'TRUE', '2.5', '100'],
      [''],
    ]);
  });

  it('압축하지 않은 항목도 읽는다', async () => {
    expect((await readXlsx(await book({ compressSheet: false })))[0]).toEqual(['경기 번호', '', '부문']);
  });

  it('파일 종류 — xlsx(zip)·옛 xls·그 밖(CSV 로 읽는다)', async () => {
    expect(fileKind(await book())).toBe('xlsx');
    expect(fileKind(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]))).toBe('xls');
    expect(fileKind(utf8('경기 번호,코트\r\n'))).toBe('text');
  });

  it('통합 문서가 아니거나 깨진 zip 이면 알기 쉬운 오류', async () => {
    await expect(readXlsx(utf8('PK\u0003\u0004 깨진 파일'))).rejects.toThrow('엑셀 파일을 읽지 못했습니다');
    const noSheet = await zip([{ name: 'word/document.xml', text: '<w/>' }]);
    await expect(readXlsx(noSheet)).rejects.toThrow('엑셀 파일을 읽지 못했습니다');
  });

  it('거대한 행·열 번호는 멈추지 않고 알린다, 열은 앞 64칸까지만', async () => {
    await expect(readXlsx(await book({ sheet: '<worksheet><sheetData><row r="4000000000"><c r="A1"><v>1</v></c></row></sheetData></worksheet>' })))
      .rejects.toThrow('너무 큽니다');
    const wide = await readXlsx(await book({ sheet: '<worksheet><sheetData><row r="1"><c r="AAAAAAAAAAAA1"><v>9</v></c><c r="B1"><v>2</v></c></row></sheetData></worksheet>' }));
    expect(wide).toEqual([['', '2']]);
  });

  it('잘못된 문자 참조는 대체 글자로, 접두사 붙은 XML·작은따옴표 속성·_xHHHH_·자기닫힘 <t/>·긴 숫자를 읽는다', async () => {
    const sheet = `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>
<x:row r='1'><x:c r='A1' t='inlineStr'><x:is><x:t>가&#x110000;나&#0;</x:t></x:is></x:c><x:c r='B1' t='inlineStr'><x:is><x:t xml:space="preserve"/><x:t>줄_x000D_바꿈</x:t></x:is></x:c>
<x:c r='C1'><x:v>12345678901234567890</x:v></x:c><x:c r='AB1'><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
    const [row] = await readXlsx(await book({ sheet }));
    expect(row.slice(0, 3)).toEqual(['가\uFFFD나\uFFFD', '줄\r바꿈', '12345678901234567890']);
    expect(row[27]).toBe('7');
  });

  it('풀었을 때 너무 큰 시트(압축 폭탄)는 읽기를 멈춘다', async () => {
    const huge = `<worksheet><sheetData>${'<row r="1"><c r="A1"><v>1</v></c></row>'.repeat(600_000)}</sheetData></worksheet>`;
    await expect(readXlsx(await book({ sheet: huge }))).rejects.toThrow('너무 큽니다');
  });
});

describe('C-140 엑셀(.xlsx) 쓰기 — 대진을 경기 목록 양식으로 내려받기', () => {
  it('쓴 파일을 다시 읽으면 같은 행이다(빈 칸·특수 문자·긴 숫자 포함)', async () => {
    const rows = [['경기 번호', '코트', '부문'], ['101', '1코트', '합성 <부문> & "결승" (청 = 101 승자)'], ['', '', ''], ['0012345678901234567', '2코트', '줄\n바꿈']];

    const bytes = writeXlsx(rows);

    expect(fileKind(bytes)).toBe('xlsx');
    expect(await readXlsx(bytes)).toEqual([rows[0], rows[1], [], rows[3]]);
  });

  it('zip 항목마다 CRC-32 가 맞다(엑셀이 손상 파일로 보지 않게)', () => {
    const bytes = writeXlsx([['합성']]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const crcOf = (data) => {
      let c = ~0;
      for (const b of data) { c ^= b; for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
      return ~c >>> 0;
    };
    let at = 0;
    let checked = 0;
    while (view.getUint32(at, true) === 0x04034b50) {
      const size = view.getUint32(at + 18, true);
      const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
      expect(view.getUint32(at + 14, true)).toBe(crcOf(bytes.subarray(start, start + size)));
      at = start + size;
      checked += 1;
    }
    expect(checked).toBe(5);
  });
});

describe('C-152 엑셀 쓰기 — 시트 여럿과 드롭다운(목록 검사)', () => {
  const text = (bytes) => new TextDecoder().decode(bytes);   // 압축하지 않은 zip 이라 XML 이 그대로 보인다

  it('첫 시트의 칸 범위에 다른 시트 목록을 고르는 드롭다운을 걸고, 읽기는 첫 시트만 본다', async () => {
    const bytes = writeBook([
      { name: '경기 목록', rows: [['경기 번호', '코트']], widths: [10, 12], validations: [{ sqref: 'B2:B1001', source: "'목록'!$A$2:$A$3", error: '목록에서 고르십시오.' }] },
      { name: '목록', rows: [['코트'], ['1코트'], ['2코트']] },
    ]);

    expect(await readXlsx(bytes)).toEqual([['경기 번호', '코트']]);
    const xml = text(bytes);
    expect(xml).toContain('<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="고를 수 없는 값" error="목록에서 고르십시오." sqref="B2:B1001"><formula1>\'목록\'!$A$2:$A$3</formula1></dataValidation>');
    expect(xml).toContain('<sheet name="목록" sheetId="2" r:id="rId2"/>');
    expect(xml).toContain('<col min="2" max="2" width="12" customWidth="1"/>');
  });

  it('writeXlsx(시트 하나)는 그대로 — 드롭다운 없음', async () => {
    const bytes = writeXlsx([['a', 'b']]);

    expect(await readXlsx(bytes)).toEqual([['a', 'b']]);
    expect(text(bytes)).not.toContain('dataValidation');
  });
});
