// CSV 읽기·쓰기(public/shared/csv.js)와 경기 목록 행 검사(public/shared/match-list.js) — 계획 Task 13, PRD F-03, C-60.
import { describe, expect, it } from 'vitest';
import { decodeCsv, parseCsv, toCsv } from '../public/shared/csv.js';
import { MATCH_COLUMNS, checkMatchRows, ruleNames, templateBook, templateRows } from '../public/shared/match-list.js';

const bytes = (hex) => new Uint8Array(hex.split(' ').map((h) => parseInt(h, 16)));
const utf8 = (text) => new TextEncoder().encode(text);

describe('CSV 글자 판별 (엑셀 한글)', () => {
  it('UTF-8 은 그대로, 앞의 BOM 은 뗀다', () => {
    expect(decodeCsv(utf8('﻿경기 번호,코트'))).toBe('경기 번호,코트');
    expect(decodeCsv(utf8('합성선수'))).toBe('합성선수');
  });

  it('UTF-8 이 아니면 CP949(엑셀 한국어 기본)로 읽는다', () => {
    expect(decodeCsv(bytes('c7 d5 bc ba bc b1 bc f6'))).toBe('합성선수');
    expect(decodeCsv(bytes('b0 a1 bb f3 c1 df 2c 8c 63'))).toBe('가상중,똠'); // 똠은 CP949 확장 글자
  });
});

describe('CSV 읽기', () => {
  it('쉼표·따옴표·줄바꿈이 든 칸과 CRLF 를 읽는다', () => {
    expect(parseCsv('a,"b,c","d ""e"""\r\n"f\ng",h\n')).toEqual([['a', 'b,c', 'd "e"'], ['f\ng', 'h']]);
  });

  it('빈 칸과 끝 줄바꿈 없는 마지막 행', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([['a', '', 'c'], ['', '', '']]);
  });

  it('빈 문자열은 행이 없다', () => {
    expect(parseCsv('')).toEqual([]);
  });

  it('닫히지 않은 따옴표는 오류', () => {
    expect(() => parseCsv('a,"b\n')).toThrow();
  });
});

describe('CSV 쓰기', () => {
  it('필요한 칸만 따옴표로 감싸고 CRLF 로 잇는다', () => {
    expect(toCsv([['a', 'b,c'], ['d "e"', 'f\ng'], [1, null]])).toBe('a,"b,c"\r\n"d ""e""","f\ng"\r\n1,\r\n');
  });

  it('엑셀이 수식으로 읽을 칸(= + - @ 로 시작)은 앞에 작은따옴표를 붙인다', () => {
    expect(toCsv([['=1+1', '+82', '-3', '@a', '합성']])).toBe("'=1+1,'+82,'-3,'@a,합성\r\n");
  });

  it('숫자 음수는 그대로 둔다', () => {
    expect(toCsv([[-3]])).toBe('-3\r\n');
  });
});

describe('경기 목록 행 검사 (F-03, C-60)', () => {
  const CTX = Object.freeze({
    courts: [{ id: 'c1', name: '1코트', position: 1 }, { id: 'c2', name: '2코트', position: 2 }],
    presets: [{ id: 'p-wt', name: 'WT 2026-06', isDefault: true }, { id: 'p-mid', name: '중등부', isDefault: false }],
    usedNumbers: ['101'],
  });
  const HEADER = [...MATCH_COLUMNS];
  const row = (number, court, preset = '') => [number, court, '합성 부문', '합성선수 청', '가상중', '합성선수 홍', '가상고', preset];

  it('머리글을 건너뛰고 정상 행을 경기로 바꾼다', () => {
    const { matches, errors } = checkMatchRows([HEADER, row('201', '2코트', '중등부')], CTX);

    expect(errors).toEqual([]);
    expect(matches).toEqual([{
      line: 2, number: '201', courtId: 'c2', division: '합성 부문',
      chungName: '합성선수 청', chungTeam: '가상중', hongName: '합성선수 홍', hongTeam: '가상고', presetId: 'p-mid',
    }]);
  });

  it('코트는 이름이나 번호로, 프리셋이 비면 기본 프리셋', () => {
    const { matches } = checkMatchRows([row('201', '2'), row('202', '1코트')], CTX);

    expect(matches.map((m) => [m.courtId, m.presetId])).toEqual([['c2', 'p-wt'], ['c1', 'p-wt']]);
  });

  it('경기 번호가 비면 코트 번호 + 일련번호로 매기고, 이미 쓴 번호는 건너뛴다', () => {
    const { matches } = checkMatchRows([row('', '1코트'), row('', '1코트'), row('102', '2코트'), row('', '2코트')], CTX);

    expect(matches.map((m) => m.number)).toEqual(['103', '104', '102', '201']);
  });

  it('C-60 오류 행(빈 코트, 없는 코트·프리셋, 번호 중복, 이미 있는 번호)은 행 번호와 함께 따로 모은다', () => {
    const { matches, errors } = checkMatchRows([
      HEADER,
      row('301', ''), row('302', '9코트'), row('303', '1코트', '없는 프리셋'),
      row('304', '1코트'), row('304', '2코트'), row('101', '1코트'), row('305', '2코트'),
    ], CTX);

    expect(matches.map((m) => m.number)).toEqual(['305']);
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(errors.every((e) => typeof e.message === 'string' && e.message.length > 0)).toBe(true);
  });

  it('오류 문구에 입력값(선수 이름 등)을 되돌려 주지 않는다', () => {
    const { errors } = checkMatchRows([['', '1코트', '', '합성선수'.repeat(20), '', '', '', '']], CTX);

    expect(errors).toHaveLength(1);
    expect(errors[0].message).not.toContain('합성선수');
  });

  it('선수 칸은 비워 둘 수 있고, 모든 칸이 빈 행은 조용히 건너뛴다', () => {
    const { matches, errors } = checkMatchRows([['', '1코트', '', '', '', '', '', ''], ['', '', '', '', '', '', '', ''], []], CTX);

    expect(errors).toEqual([]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ chungName: '', hongName: '' });
  });

  it('번호 형식이 틀리면 오류', () => {
    const { errors } = checkMatchRows([row('1 0 1', '1코트'), row('x'.repeat(13), '1코트')], CTX);

    expect(errors.map((e) => e.line)).toEqual([1, 2]);
  });

  it('행이 너무 많으면 아무것도 받지 않는다', () => {
    const rows = Array.from({ length: 1_001 }, () => row('', '1코트'));

    const { matches, errors } = checkMatchRows(rows, CTX);

    expect(matches).toEqual([]);
    expect(errors).toEqual([{ line: null, message: expect.any(String) }]);
  });
});

describe('경기 목록 양식의 규칙·코트 안내 (F-03 — 사용자 요청 2026-10-06)', () => {
  const CTX = Object.freeze({
    courts: [{ id: 'c1', name: '1코트', position: 1 }, { id: 'c2', name: '2코트', position: 2 }],
    presets: [{ id: 'p-kta', name: 'KTA 2026', isDefault: false }, { id: 'p-wt', name: 'WT 2026-06', isDefault: true }, { id: 'p-mid', name: '중등부', isDefault: false }],
    usedNumbers: [],
  });
  const row = (number, court, preset = '') => [number, court, '합성 부문', '합성선수 청', '가상중', '합성선수 홍', '가상고', preset];

  it('쓸 수 있는 규칙 이름 — 기본 규칙이 먼저, 나머지는 그대로', () => {
    expect(ruleNames(CTX.presets)).toEqual(['WT 2026-06', 'KTA 2026', '중등부']);
  });

  it('양식: 머리글 다음에 # 안내 줄 — 규칙·코트 이름을 칸마다 하나씩(복사해 붙이기 쉽게)과 설명', () => {
    const rows = templateRows(CTX);

    expect(rows[0]).toEqual([...MATCH_COLUMNS]);
    expect(rows[1]).toEqual(['# 쓸 수 있는 규칙', 'WT 2026-06', 'KTA 2026', '중등부']);
    expect(rows[2]).toEqual(['# 쓸 수 있는 코트', '1코트', '2코트']);
    expect(rows[3][0]).toMatch(/^# .*읽지 않습니다.*기본 규칙\(WT 2026-06\)/);
    expect(rows).toHaveLength(4);
  });

  it('# 로 시작하는 줄은 건너뛴다 — 받은 양식을 그대로 채워 넣어도 안내 줄은 경기가 되지 않고, 줄 번호는 엑셀과 같다', () => {
    const { matches, errors } = checkMatchRows([...templateRows(CTX), row('201', '2코트', '중등부'), ['  # 메모', '1코트']], CTX);

    expect(errors).toEqual([]);
    expect(matches.map((m) => [m.line, m.number, m.presetId])).toEqual([[5, '201', 'p-mid']]);
  });

  it('1000줄 한도에 # 안내 줄은 세지 않는다', () => {
    const rows = [...templateRows(CTX), ...Array.from({ length: 1_000 }, () => row('', '1코트'))];

    expect(checkMatchRows(rows, CTX).matches).toHaveLength(1_000);
  });

  it('없는 규칙·코트 오류는 쓸 수 있는 이름을 알려 준다 — 적은 값은 되돌려 주지 않는다', () => {
    const { errors } = checkMatchRows([row('201', '9코트'), row('202', '1코트', '합성 잘못된 규칙')], CTX);

    expect(errors[0].message).toBe('없는 코트입니다. 쓸 수 있는 코트: 1코트, 2코트(번호로 적어도 됩니다).');
    expect(errors[1].message).toBe('없는 규칙입니다. 쓸 수 있는 규칙: WT 2026-06, KTA 2026, 중등부(비우면 WT 2026-06).');
    expect(errors.map((e) => e.message).join(' ')).not.toContain('합성 잘못된 규칙');
  });

  it('이름이 10개를 넘으면 앞의 10개와 남은 수만', () => {
    const presets = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `합성 규칙 ${i + 1}`, isDefault: i === 0 }));
    const { errors } = checkMatchRows([row('201', '1코트', '없음')], { ...CTX, presets });

    expect(errors[0].message).toContain('합성 규칙 10 외 2개');
    expect(errors[0].message).not.toContain('합성 규칙 11');
  });
});

describe('C-151 C-152 사용하지 않는 규칙과 엑셀 양식의 드롭다운 (F-03 — 사용자 요청 2026-12-02)', () => {
  const CTX = Object.freeze({
    courts: [{ id: 'c1', name: '1코트', position: 1 }, { id: 'c2', name: '2코트', position: 2 }, { id: 'c3', name: '3코트', position: 3 }],
    presets: [
      { id: 'p-wt', name: 'WT 2026-06', isDefault: false, inUse: true },
      { id: 'p-kta', name: 'KTA 2026', isDefault: false, inUse: false },
      { id: 'p-mid', name: '중등부', isDefault: true, inUse: true },
    ],
    usedNumbers: [],
  });
  const row = (number, preset) => [number, '1코트', '합성 부문', '합성선수 청', '', '합성선수 홍', '', preset];

  it('쓸 수 있는 규칙은 사용을 켠 것만 — 기본 규칙이 먼저', () => {
    expect(ruleNames(CTX.presets)).toEqual(['중등부', 'WT 2026-06']);
  });

  it('사용하지 않는 규칙을 적은 줄은 오류 — 규칙 탭에서 사용을 켜라고 알린다', () => {
    const { matches, errors } = checkMatchRows([row('101', 'KTA 2026'), row('102', '')], CTX);

    expect(errors).toEqual([{ line: 1, message: '사용하지 않는 규칙입니다. 규칙 탭에서 [사용]을 켜거나 쓸 수 있는 규칙을 적으십시오: 중등부, WT 2026-06(비우면 중등부).' }]);
    expect(matches.map((m) => m.presetId)).toEqual(['p-mid']);   // 비우면 기본 규칙
  });

  it('엑셀 양식 — 첫 시트는 머리글만, 코트·규칙 칸에 둘째 시트 목록의 드롭다운(코트탭의 코트, 사용하는 규칙만)', () => {
    const [main, lists] = templateBook(CTX);

    expect(main).toMatchObject({ name: '경기 목록', rows: [[...MATCH_COLUMNS]] });
    expect(main.validations).toEqual([
      { sqref: 'B2:B1001', source: "'목록'!$A$2:$A$4", error: '코트 탭에 있는 코트만 고를 수 있습니다.' },
      { sqref: 'H2:H1001', source: "'목록'!$B$2:$B$3", error: '규칙 탭에서 사용하는 규칙만 고를 수 있습니다(비우면 기본 규칙).' },
    ]);
    expect(lists.name).toBe('목록');
    expect(lists.rows.slice(0, 4).map((r) => r.slice(0, 2))).toEqual([['코트', '규칙'], ['1코트', '중등부'], ['2코트', 'WT 2026-06'], ['3코트', '']]);
    expect(lists.rows.slice(4).every((r) => r[0] === '' && r[1] === '')).toBe(true);   // 그 아래는 안내 칸만
    expect(lists.rows.map((r) => r[2]).join(' ')).toContain('비우면 기본 규칙(중등부)');
  });
});
