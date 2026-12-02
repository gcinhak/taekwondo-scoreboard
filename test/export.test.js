// 내보내기 행 만들기(public/shared/export.js) — 계획 Task 14, PRD F-70~F-72, C-79~C-81. 합성 이름만.
import { describe, expect, it } from 'vitest';
import { EVENT_HEADER, RESULT_HEADER, eventRows, kstDateTime, resultRow } from '../public/shared/export.js';

const T0 = Date.UTC(2026, 10, 7, 1, 2, 3, 45); // KST 2026-11-07 10:02:03.045
const cell = (header, row, name) => row[header.indexOf(name)];

const baseMatch = {
  number: '101', courtName: '1코트', division: '합성 부문',
  chungName: '합성선수 청', chungTeam: '가상중', hongName: '합성선수 홍', hongTeam: '가상고',
  status: 'done', extra: false, manual: false, startedAt: T0, endedAt: T0 + 600_000,
};
const round = (n, chung, hong, winner, reason, penalties = [0, 0]) => ({
  round: n, winner, reason, chung: { score: chung, penalties: penalties[0] }, hong: { score: hong, penalties: penalties[1] },
});

describe('시각 (KST)', () => {
  it('epoch ms 를 KST 날짜·시각으로 적는다', () => {
    expect(kstDateTime(T0)).toBe('2026-11-07 10:02:03.045');
    expect(kstDateTime(null)).toBe('');
  });
});

describe('C-80 결과 CSV 한 줄', () => {
  it('최종점수승 2:1 — 승자·코드·라운드별 점수·감점·승자·사유', () => {
    const result = { resultType: 'PTF', winner: 'chung', note: null, rounds: [round(1, 7, 3, 'chung', 'points', [1, 2]), round(2, 2, 17, 'hong', 'gap'), round(3, 5, 5, 'chung', 'tiebreak-turn')] };

    const row = resultRow({ ...baseMatch, result });

    expect(row).toHaveLength(RESULT_HEADER.length);
    expect(row.slice(0, 7)).toEqual(['101', '1코트', '합성 부문', '합성선수 청', '가상중', '합성선수 홍', '가상고']);
    expect([cell(RESULT_HEADER, row, '상태'), cell(RESULT_HEADER, row, '승자'), cell(RESULT_HEADER, row, '결과 코드'), cell(RESULT_HEADER, row, '결과')])
      .toEqual(['끝', '청', 'PTF', '최종점수승']);
    expect(['R1 청', 'R1 홍', 'R1 청 감점', 'R1 홍 감점', 'R1 승자', 'R1 사유'].map((h) => cell(RESULT_HEADER, row, h)))
      .toEqual([7, 3, 1, 2, '청', '점수']);
    expect(cell(RESULT_HEADER, row, 'R2 사유')).toBe('점수차');
    expect([cell(RESULT_HEADER, row, '시작'), cell(RESULT_HEADER, row, '끝')]).toEqual(['2026-11-07 10:02:03.045', '2026-11-07 10:12:03.045']);
  });

  it('2:0 이면 3라운드 칸은 비어 있다', () => {
    const result = { resultType: 'PTF', winner: 'hong', rounds: [round(1, 0, 3, 'hong', 'points'), round(2, 0, 3, 'hong', 'points')] };

    const row = resultRow({ ...baseMatch, result });

    expect(['R3 청', 'R3 홍', 'R3 승자'].map((h) => cell(RESULT_HEADER, row, h))).toEqual(['', '', '']);
  });

  it('R-44 양측 실격은 승자 없음·DDQ, 그 밖의 승자 없음은 코드 없이 메모로', () => {
    const ddq = resultRow({ ...baseMatch, result: { resultType: 'DDQ', winner: null, rounds: [] } });
    const none = resultRow({ ...baseMatch, result: { resultType: 'NONE', winner: null, note: '경기 무효 — 다시 치름', rounds: [] } });

    expect([cell(RESULT_HEADER, ddq, '승자'), cell(RESULT_HEADER, ddq, '결과 코드')]).toEqual(['없음', 'DDQ']);
    expect([cell(RESULT_HEADER, none, '결과 코드'), cell(RESULT_HEADER, none, '메모')]).toEqual(['', '경기 무효 — 다시 치름']);
  });

  it('C-79 수기 입력·번외·결과 수정을 구분한다', () => {
    const row = resultRow({ ...baseMatch, manual: true, extra: true, result: { resultType: 'DSQ', winner: 'hong', rounds: [], edits: [{ at: T0 }] } });

    expect(['수기 입력', '번외', '결과 수정'].map((h) => cell(RESULT_HEADER, row, h))).toEqual(['O', 'O', 'O']);
  });

  it('시작 전 경기는 결과 칸이 비어 있다', () => {
    const row = resultRow({ ...baseMatch, status: 'pending', result: null, startedAt: null, endedAt: null });

    expect([cell(RESULT_HEADER, row, '상태'), cell(RESULT_HEADER, row, '승자'), cell(RESULT_HEADER, row, 'R1 청')]).toEqual(['대기', '', '']);
  });
});

describe('C-81 이벤트 CSV', () => {
  const ev = (seq, fields) => ({ seq, event: { id: `m:${seq}`, at: T0 + seq * 1_000, round: 1, ...fields } });
  const events = [
    ev(1, { kind: 'clock', action: 'start', remainingMs: 120_000 }),
    ev(2, { kind: 'score', color: 'chung', tech: 'body', turn: false, source: 'judges', seats: [1, 3] }),
    ev(3, { kind: 'turn', color: 'chung', scoreId: 'm:2', source: 'judges', seats: [1, 3] }),
    ev(4, { kind: 'unrecognized', color: 'hong', button: 'head', seats: [2] }),
    ev(5, { kind: 'penalty', color: 'hong', passive: true }),
    ev(6, { kind: 'cancel', targetId: 'm:3', reason: '부심 소집 정정' }),
    ev(7, { kind: 'score', color: 'hong', tech: 'punch', turn: false, source: 'manual', reason: '주심 지시' }),
    ev(8, { kind: 'score', color: 'hong', tech: 'head', turn: false, source: 'accepted', from: 'm:4', reason: '영상 판독' }),
    ev(9, { kind: 'match', resultType: 'PTF', winner: 'chung', note: null }),
  ];
  const rows = eventRows('101', events);
  const col = (r, name) => r[EVENT_HEADER.indexOf(name)];

  it('모든 이벤트가 순번대로 한 줄씩, 시각은 KST', () => {
    expect(rows.map((r) => col(r, '순번'))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(rows.every((r) => r.length === EVENT_HEADER.length && col(r, '경기 번호') === '101')).toBe(true);
    expect(col(rows[0], '시각')).toBe('2026-11-07 10:02:04.045');
  });

  it('득점·회전·감점·결과에 WT 코드, 부심은 J1~J4', () => {
    expect(rows.map((r) => col(r, '코드'))).toEqual(['', 'BK', 'TBK', 'HK', 'GJ', 'TBK', 'P', 'HK', 'PTF']);
    expect(col(rows[1], '부심')).toBe('J1 J3');
    expect(col(rows[1], '색')).toBe('청');
  });

  it('정정은 AD(점수 추가)·SU(점수 삭제)이고 사유를 남긴다', () => {
    expect(rows.map((r) => col(r, '정정'))).toEqual(['', '', '', '', '', 'SU', 'AD', 'AD', '']);
    expect([col(rows[5], '사유'), col(rows[6], '사유')]).toEqual(['부심 소집 정정', '주심 지시']);
  });

  it('라운드 확정·설정 변경·되돌리기도 한 줄씩 나온다', () => {
    const more = eventRows('102', [
      ev(1, { kind: 'settings', judges: 2, quorum: 2, solo: true }),
      ev(2, { kind: 'round', winner: 'hong', reason: 'gap' }),
      ev(3, { kind: 'round', action: 'undo' }),
      ev(4, { kind: 'match', action: 'undo' }),
      ev(5, { kind: 'cancel', targetId: 'm:99', reason: 'undo' }),
    ]);

    expect(more.map((r) => col(r, '내용'))).toEqual(['부심 2명, 인정 2명, 기록원 직접 입력', '승자 홍', '되돌리기', '되돌리기', '']);
    expect(more.map((r) => col(r, '사유'))).toEqual(['', '점수차', '', '', '되돌리기']);
  });

  it('미인정 입력·시계 조작도 종류와 함께 나온다', () => {
    expect(rows.map((r) => col(r, '종류'))).toEqual(['시계', '득점', '회전 추가 득점', '미인정 누름', '감점', '취소', '득점', '득점', '경기 확정']);
    expect(col(rows[0], '내용')).toContain('시작');
    expect(col(rows[4], '내용')).toContain('소극');
  });

  it('계시 조작도 우리말 이름으로 나온다 — 코드(kyeshi-start 등)가 그대로 보이지 않는다(2026-12-02 기록원 걸어 보기)', () => {
    const kyeshi = eventRows('103', [
      ev(1, { kind: 'clock', action: 'kyeshi-start', remainingMs: 60_000 }),
      ev(2, { kind: 'clock', action: 'kyeshi-stop', remainingMs: 41_000 }),
      ev(3, { kind: 'clock', action: 'kyeshi-add', remainingMs: 101_000 }),
      ev(4, { kind: 'clock', action: 'kyeshi-end', remainingMs: null }),
    ]);

    expect(kyeshi.map((r) => col(r, '내용'))).toEqual(['계시 시작 1:00.0', '계시 정지 0:41.0', '계시 연장 1:41.0', '계시 끝']);
  });
});
