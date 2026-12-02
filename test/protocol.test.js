import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_CHARS, parseClientMessage, viewFor } from '../public/shared/protocol.js';

const TOKEN = 'A'.repeat(43); // 32바이트 base64url 길이의 합성 토큰
const parse = (obj, role) => parseClientMessage(typeof obj === 'string' ? obj : JSON.stringify(obj), role);

describe('기기 → 서버 메시지 검사 (계획 Task 9, N-40)', () => {
  it('공통 메시지 hello·pong·resync 는 모든 역할이 보낼 수 있다', () => {
    for (const role of ['operator', 'judge', 'board']) {
      expect(parse({ type: 'hello', token: TOKEN, clientAt: 1.5 }, role)).toEqual({ ok: true, msg: { type: 'hello', token: TOKEN, clientAt: 1.5 } });
      expect(parse({ type: 'pong', t0: 10, clientAt: 20 }, role).ok).toBe(true);
      expect(parse({ type: 'resync' }, role).ok).toBe(true);
    }
  });

  it('부심은 누름·시험 누름·자리 고르기를 보낸다', () => {
    expect(parse({ type: 'press', id: 'p1', color: 'chung', button: 'turn', clientAt: 100 }, 'judge'))
      .toEqual({ ok: true, msg: { type: 'press', id: 'p1', color: 'chung', button: 'turn', clientAt: 100 } });
    expect(parse({ type: 'test-press', id: 't1', button: 'head' }, 'judge').ok).toBe(true);
    expect(parse({ type: 'claim', seat: 3 }, 'judge').ok).toBe(true);
  });

  it('C-164 부심은 [이 기기에서 나가기]를 알린다(자리를 바로 비우게) — 다른 역할은 보낼 수 없다', () => {
    expect(parse({ type: 'leave' }, 'judge')).toEqual({ ok: true, msg: { type: 'leave' } });
    expect(parse({ type: 'leave' }, 'operator')).toEqual({ ok: false, code: 'forbidden' });
  });

  it('C-92 역할에 없는 메시지는 거부한다 — 부심은 명령을, 운영자·전광판은 누름을 보낼 수 없다', () => {
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'start' } }, 'judge')).toEqual({ ok: false, code: 'forbidden' });
    expect(parse({ type: 'press', id: 'p1', color: 'chung', button: 'body', clientAt: 1 }, 'operator')).toEqual({ ok: false, code: 'forbidden' });
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'start' } }, 'board')).toEqual({ ok: false, code: 'forbidden' });
  });

  it('운영자 명령은 종류마다 정한 필드만 받아 새 객체로 돌려준다', () => {
    const r = parse({ type: 'cmd', id: 'c1', command: { type: 'quick', color: 'hong', tech: 'body', turn: false, delta: -1, reason: 'referee', round: 2 } }, 'operator');

    expect(r).toEqual({
      ok: true,
      msg: { type: 'cmd', id: 'c1', command: { type: 'quick', color: 'hong', tech: 'body', turn: false, delta: -1, reason: 'referee', round: 2 } },
    });
  });

  it('운영자 명령으로 부심 누름을 흉내 낼 수 없다', () => {
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'press', seat: 1, color: 'chung', button: 'body', pressedAt: 1, receivedAt: 1 } }, 'operator'))
      .toEqual({ ok: false, code: 'invalid' });
  });

  it.each([
    ['형식이 JSON 이 아님', '{not json'],
    ['배열', '[1,2]'],
    ['모르는 종류', { type: 'dance' }],
    ['모르는 필드', { type: 'resync', extra: 1 }],
    ['프로토타입 키', '{"type":"resync","__proto__":{"admin":true}}'],
    ['토큰 길이', { type: 'hello', token: 'short', clientAt: 1 }],
    ['시각이 문자열', { type: 'pong', t0: '10', clientAt: 20 }],
    ['시각이 무한', '{"type":"pong","t0":10,"clientAt":1e400}'],
    ['색', { type: 'press', id: 'p1', color: 'green', button: 'body', clientAt: 1 }],
    ['버튼', { type: 'press', id: 'p1', color: 'chung', button: 'kick', clientAt: 1 }],
    ['id 길이', { type: 'press', id: 'x'.repeat(65), color: 'chung', button: 'body', clientAt: 1 }],
    ['자리 범위', { type: 'claim', seat: 5 }],
    ['명령 필드 형', { type: 'cmd', id: 'c1', command: { type: 'adjust', remainingMs: '60000' } }],
    ['명령 모르는 필드', { type: 'cmd', id: 'c1', command: { type: 'start', force: true } }],
    ['명령 빠진 필드', { type: 'cmd', id: 'c1', command: { type: 'penalty' } }],
    ['명령 사유 길이', { type: 'cmd', id: 'c1', command: { type: 'cancel', eventId: 'm:1', reason: 'x'.repeat(201) } }],
    ['명령 객체 아님', { type: 'cmd', id: 'c1', command: 'start' }],
  ])('%s 은 거부한다', (_label, message) => {
    const role = ['press', 'claim'].includes(message.type) ? 'judge' : 'operator';

    expect(parse(message, role)).toEqual({ ok: false, code: 'invalid' });
  });

  it(`메시지가 ${MAX_MESSAGE_CHARS}자를 넘으면 읽지 않는다 (N-11)`, () => {
    const big = JSON.stringify({ type: 'resync', pad: 'x'.repeat(MAX_MESSAGE_CHARS) });

    expect(parseClientMessage(big, 'operator')).toEqual({ ok: false, code: 'too_large' });
  });

  it('선택 필드는 빠져도 되고, 승자 없음(null)을 받는다', () => {
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'confirm-round' } }, 'operator').ok).toBe(true);
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'confirm-round', winner: null } }, 'operator').msg.command)
      .toEqual({ type: 'confirm-round', winner: null });
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'confirm-match', resultType: 'NONE', winner: null, note: '합성 메모' } }, 'operator').ok).toBe(true);
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'penalty', color: 'hong', passive: true } }, 'operator').ok).toBe(true);
  });

  it('모르는 역할이면 거부한다', () => {
    expect(parse({ type: 'resync' }, 'admin')).toEqual({ ok: false, code: 'forbidden' });
  });
});

describe('하트비트와 코트 명령', () => {
  it('beat 는 모든 역할이 보낸다 (S-20)', () => {
    for (const role of ['operator', 'judge', 'board']) expect(parse({ type: 'beat' }, role).ok).toBe(true);
  });

  it('전광판만 board(기기 id·소리 켜짐)를 보내고, 운영자만 전광판 좌우·버저 시험을 보낸다 (F-66)', () => {
    expect(parse({ type: 'board', id: 'board-a', sound: true }, 'board').ok).toBe(true);
    expect(parse({ type: 'board', id: 'board-a', sound: true }, 'judge')).toEqual({ ok: false, code: 'forbidden' });
    expect(parse({ type: 'board', id: 'board-a', sound: 'yes' }, 'board').ok).toBe(false);
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'board-flip', board: 'board-a', flipped: true } }, 'operator').ok).toBe(true);
    expect(parse({ type: 'cmd', id: 'c2', command: { type: 'board-buzz', board: 'board-a' } }, 'operator').ok).toBe(true);
    expect(parse({ type: 'cmd', id: 'c3', command: { type: 'board-flip', board: 'board-a' } }, 'operator').ok).toBe(false);
  });

  it('운영자는 경기 불러오기와 자리 비우기를 보낸다 (F-50, F-60)', () => {
    expect(parse({ type: 'cmd', id: 'c1', command: { type: 'load', matchId: 'm-1' } }, 'operator').ok).toBe(true);
    expect(parse({ type: 'cmd', id: 'c2', command: { type: 'free-seat', seat: 2 } }, 'operator').ok).toBe(true);
    expect(parse({ type: 'cmd', id: 'c3', command: { type: 'free-seat', seat: 9 } }, 'operator').ok).toBe(false);
  });
});

describe('역할별 보기 (D8, F-43, C-125)', () => {
  const view = {
    id: 'm1', phase: 'round', round: 2, running: true, remainingMs: 60_000, settings: { solo: false, judges: 3, quorum: 2 },
    chung: { score: 7, penalties: 1, wins: 1 }, hong: { score: 3, penalties: 0, wins: 0 },
    suggestion: null, rounds: [{ round: 1, winner: 'chung' }], result: null,
  };
  const meta = { number: '101', division: '합성 부문', chung: { name: '합성선수 청1', team: '가상중' }, hong: { name: '합성선수 홍1', team: '가상고' } };

  const court = { name: '1코트', tournament: '합성 대회' };
  const next = { id: 'm2', number: '102', division: '합성 부문', chung: { name: '합성선수 청2', team: '가상중' }, hong: { name: '합성선수 홍2', team: '가상고' } };
  const seats = { 1: { connected: true, since: 5 }, 3: { connected: false, since: 9 } };

  it('부심 보기에는 점수·감점·라운드 결과·제시가 없다', () => {
    const v = viewFor('judge', view, { meta, court, next, seats, seat: 2, input: { open: true, until: null } });

    expect(v).toEqual({
      match: meta, court, next, phase: 'round', round: 2, running: true, seat: 2,
      seats: { 1: { connected: true }, 3: { connected: false } }, judges: 3, solo: false, input: { open: true, until: null },
    });
    expect(JSON.stringify(v)).not.toMatch(/score|penalt|wins|winner|suggestion/);
  });

  it('전광판 보기에는 점수·경기 정보·다음 경기가 있고 운영 정보(자리·대기 목록)는 없다', () => {
    const v = viewFor('board', view, { meta, court, next, seats: { 1: {} }, queue: [{}] });

    expect(v).toMatchObject({ match: meta, court, next, chung: { score: 7 }, hong: { score: 3 }, rounds: [{ winner: 'chung' }] });
    expect(v).not.toHaveProperty('seats');
    expect(v).not.toHaveProperty('queue');
  });

  it('운영자 보기에는 자리와 대기 목록까지 있다', () => {
    const v = viewFor('operator', view, { meta, court, next, seats: { 1: { connected: true } }, queue: [{ id: 'm2' }] });

    expect(v).toMatchObject({ court, chung: { score: 7 }, seats: { 1: { connected: true } }, queue: [{ id: 'm2' }] });
  });

  it('C-127 경기가 없으면 점수 없이 대기 상태와 다음 경기만 보낸다', () => {
    expect(viewFor('judge', null, { meta: null, court, next, seats: {}, seat: null }))
      .toEqual({ match: null, court, next, phase: 'idle', seat: null, seats: {} });
    expect(viewFor('board', null, { meta: null })).toEqual({ match: null, court: null, next: null, phase: 'idle', flipped: false });
    expect(viewFor('board', null, { meta: null, flipped: true }).flipped).toBe(true);
    expect(viewFor('operator', null, { meta: null, boards: [{ id: 'b' }] }).boards).toEqual([{ id: 'b' }]);
  });
  it('C-146 대진표는 전광판에만(보이기를 켰을 때), 기록원에게는 켜짐 여부와 대진이 있는지만, 부심에게는 없다', () => {
    const bracket = { focus: 'm1', matches: [{ id: 'm1' }] };
    expect(viewFor('board', null, { meta: null, bracket, bracketShow: true }).bracket).toEqual(bracket);
    expect(viewFor('board', null, { meta: null, bracket, bracketShow: false })).not.toHaveProperty('bracket');
    expect(viewFor('board', null, { meta: null, bracket: null, bracketShow: true })).not.toHaveProperty('bracket');
    expect(viewFor('judge', null, { meta: null, bracket, bracketShow: true })).not.toHaveProperty('bracket');
    expect(viewFor('operator', null, { meta: null, bracket, bracketShow: true })).toMatchObject({ bracketShow: true, hasBracket: true });
    expect(viewFor('operator', null, { meta: null, bracket })).not.toHaveProperty('bracket');
  });
});

describe('C-161 고를 수 있는 자리 수 (F-14)', () => {
  const court = { name: '1코트', tournament: '합성 대회' };

  it('경기를 불러오기 전에도 부심 보기에 자리 수(judges)가 있다 — 다음 경기 규칙의 부심 수', () => {
    const v = viewFor('judge', null, { meta: null, court, next: null, seats: {}, seat: null, seatLimit: 3 });

    expect(v).toMatchObject({ phase: 'idle', seat: null, judges: 3 });
  });

  it('기록원 보기에는 seatLimit 이 있다(경기 전에도)', () => {
    expect(viewFor('operator', null, { meta: null, court, seats: {}, queue: [], seatLimit: 4 })).toMatchObject({ phase: 'idle', seatLimit: 4 });
  });
});
