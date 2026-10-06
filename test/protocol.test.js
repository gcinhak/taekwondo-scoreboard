import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_CHARS, parseClientMessage } from '../public/shared/protocol.js';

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
