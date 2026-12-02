// 기록원 시작·정지 한 키(PRD F-52, F-62, C-160) — 다음 명령은 이 기기가 마지막으로 보낸 시계 명령의 반대.
// 서버 상태가 늦게 와도 정지로 누른 키가 다시 시작으로 나가지 않게 한다(2026-12-02 기록원 흐름 걸어 보기).
import { describe, expect, it } from 'vitest';
import { CLOCK_REPLY_MS, expireClock, nextClockCommand, sendingText, settleClock, settleOnView } from '../public/shared/clock-toggle.js';

describe('C-160 기록원 시작·정지 한 키 (F-52, F-62)', () => {
  it('기다리는 명령이 없으면 받은 상태의 반대를 보낸다', () => {
    expect(nextClockCommand(false, null)).toBe('start');
    expect(nextClockCommand(true, null)).toBe('stop');
  });

  it('시작을 보낸 뒤 받은 상태가 아직 멈춤이어도 다음 키는 정지다(시작이 두 번 나가지 않는다)', () => {
    expect(nextClockCommand(false, { type: 'start', id: 'c1' })).toBe('stop');
    expect(nextClockCommand(true, { type: 'stop', id: 'c2' })).toBe('start');
  });

  it('마지막으로 보낸 명령의 응답만 기다림을 푼다 — 앞 명령의 응답은 그대로 둔다', () => {
    const pending = { type: 'stop', id: 'c2' };

    expect(settleClock(pending, { id: 'c1', ok: true }, true)).toEqual({ pending, notice: null });
    expect(settleClock(pending, { id: 'c2', ok: true }, false)).toEqual({ pending: null, notice: null });
    expect(settleClock(null, { id: 'c2', ok: true }, false)).toEqual({ pending: null, notice: null });
  });

  it('거절되면 기다림을 풀어 다음 키가 받은 상태를 따른다(까닭은 거절 알림이 보인다)', () => {
    const refused = { id: 'c1', ok: false, error: { code: 'judges_missing' } };

    expect(settleClock({ type: 'start', id: 'c1' }, refused, false)).toEqual({ pending: null, notice: null });
  });

  it('응답이 받은 상태보다 앞서면(순번이 건너뛰어 전체 상태를 다시 받는 중) 판단을 미루고, 그 순번의 상태가 오면 판단한다', () => {
    const pending = { type: 'start', id: 'c1' };
    const waiting = settleClock(pending, { id: 'c1', ok: true, seq: 12 }, false, 10);

    expect(waiting).toEqual({ pending: { type: 'start', id: 'c1', ackSeq: 12 }, notice: null });
    expect(nextClockCommand(false, waiting.pending)).toBe('stop');   // 아직 늦은 상태 — 다음 키는 여전히 정지
    expect(settleOnView(waiting.pending, 11, false)).toEqual({ pending: waiting.pending, notice: null });
    expect(settleOnView(waiting.pending, 12, true)).toEqual({ pending: null, notice: null });
    expect(settleOnView(waiting.pending, 13, false)).toMatchObject({ pending: null, notice: expect.stringMatching(/시계가 멈춰 있습니다/) });
    expect(settleOnView(pending, 13, false)).toEqual({ pending, notice: null });   // 응답 전에는 상태만으로 풀지 않는다
    expect(settleOnView(null, 13, false)).toEqual({ pending: null, notice: null });
    expect(settleClock(pending, { id: 'c1', ok: true, seq: 12 }, true, 12)).toEqual({ pending: null, notice: null });
  });

  it('응답 뒤 시계가 보낸 명령과 다르면 알린다', () => {
    expect(settleClock({ type: 'start', id: 'c1' }, { id: 'c1', ok: true }, false)).toMatchObject({ pending: null, notice: expect.stringMatching(/시계가 멈춰 있습니다/) });
    expect(settleClock({ type: 'stop', id: 'c1' }, { id: 'c1', ok: true }, true)).toMatchObject({ pending: null, notice: expect.stringMatching(/시계가 가고 있습니다/) });
  });

  it('응답이 올 때까지 보내는 중이라고 보인다 — 받은 상태가 우연히 같아도(두 번 눌러 늦은 상태가 정지와 같을 때)', () => {
    expect(sendingText({ type: 'start', id: 'c1' })).toBe('시작을 보내는 중…');
    expect(sendingText({ type: 'stop', id: 'c2' })).toBe('정지를 보내는 중…');
    expect(sendingText(null)).toBe('');
  });

  it('응답이 5초 안에 없으면 기다림을 풀고, 받은 상태가 보낸 명령과 다를 때만 알린다', () => {
    expect(CLOCK_REPLY_MS).toBe(5_000);
    expect(expireClock({ type: 'start', id: 'c1' }, false)).toMatch(/응답이 없습니다/);
    expect(expireClock({ type: 'stop', id: 'c1' }, true)).toMatch(/응답이 없습니다/);
    expect(expireClock({ type: 'start', id: 'c1' }, true)).toBeNull();
    expect(expireClock(null, true)).toBeNull();
  });
});
