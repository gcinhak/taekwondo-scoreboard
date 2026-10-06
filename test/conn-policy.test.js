// 화면 연결 규칙(PRD §7.4, S-20, S-21) — 하트비트 판단과 닫힘 처리(계획 Task 24 — M5 리뷰 L8: conn.js 의 판단을 순수 모듈로).
import { describe, expect, it } from 'vitest';
import { CLOSE, CONNECT_TIMEOUT_MS, HEARTBEAT_MS, STALE_MS, closeAction, tickAction } from '../public/shared/conn-policy.js';

const at = (over) => ({ socket: 'open', now: 10_000, openedAt: 0, lastHeard: 10_000, lastBeat: 10_000, ...over });

describe('S-20 하트비트 판단(0.5초마다)', () => {
  it('열려 있고 소식이 있으면 beat 간격이 될 때까지 아무것도 하지 않는다', () => {
    expect(tickAction(at({ lastBeat: 10_000 - HEARTBEAT_MS + 1 }))).toBe('none');
  });

  it('beat 간격이 지나면 beat 를 보낸다', () => {
    expect(tickAction(at({ lastBeat: 10_000 - HEARTBEAT_MS }))).toBe('beat');
  });

  it('3초 넘게 아무것도 못 받으면 스스로 끊김으로 보고 버린다', () => {
    expect(tickAction(at({ lastHeard: 10_000 - STALE_MS - 1, lastBeat: 0 }))).toBe('drop');
    expect(tickAction(at({ lastHeard: 10_000 - STALE_MS }))).toBe('none');
  });

  it('S-21 연결 중에 4초 넘게 멈추면 버리고 다시 붙는다(응답 없는 공유기)', () => {
    expect(tickAction(at({ socket: 'connecting', openedAt: 10_000 - CONNECT_TIMEOUT_MS - 1 }))).toBe('drop');
    expect(tickAction(at({ socket: 'connecting', openedAt: 10_000 - CONNECT_TIMEOUT_MS, lastHeard: 0, lastBeat: 0 }))).toBe('none');
  });

  it('소켓이 없거나 닫히는 중이면 아무것도 하지 않는다(닫힘 처리가 맡는다)', () => {
    expect(tickAction(at({ socket: null }))).toBe('none');
    expect(tickAction(at({ socket: 'closing', lastHeard: 0, lastBeat: 0 }))).toBe('none');
  });
});

describe('닫힘 처리', () => {
  it.each([[CLOSE.replaced, '다른 창에서 열림'], [CLOSE.reissued, '재발급·대회 종료'], [CLOSE.unauthorized, '권한 없음']])(
    '서버가 %i(%s)로 닫으면 다시 붙지 않는다', (code) => {
      expect(closeAction(code)).toBe('final');
    },
  );

  it.each([1000, 1006, 1011, undefined])('그 밖(%s)이면 다시 붙는다', (code) => {
    expect(closeAction(code)).toBe('retry');
  });
});
