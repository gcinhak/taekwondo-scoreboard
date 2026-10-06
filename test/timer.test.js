import { describe, expect, it } from 'vitest';
import {
  clockLabel, createTimer, expiresAt, isRunning, remainingAt, setRemaining, startTimer, stopTimer,
} from '../public/shared/timer.js';

const T0 = 1_780_000_000_000; // 임의의 서버 시각(epoch ms)

describe('시계 (PRD §6, T-11)', () => {
  it('만든 시계는 멈춰 있고 남은 시간이 그대로다', () => {
    const t = createTimer(120_000);

    expect(isRunning(t)).toBe(false);
    expect(remainingAt(t, T0 + 5_000)).toBe(120_000);
    expect(expiresAt(t)).toBeNull();
  });

  it('가는 동안 남은 시간은 서버 시각으로 계산한다', () => {
    const t = startTimer(createTimer(120_000), T0);

    expect(remainingAt(t, T0 + 1_500)).toBe(118_500);
    expect(expiresAt(t)).toBe(T0 + 120_000);
  });

  it('C-40 시작·정지를 20번 되풀이해도 1초 미만이 버려지지 않는다', () => {
    // 준비
    let t = createTimer(120_000);
    let now = T0;

    // 실행 — 333ms 가고 77ms 쉬기를 20번
    for (let i = 0; i < 20; i += 1) {
      t = startTimer(t, now);
      now += 333;
      t = stopTimer(t, now);
      now += 77;
    }

    // 확인
    expect(remainingAt(t, now)).toBe(120_000 - 20 * 333);
  });

  it('C-48 0:00 아래로 내려가지 않는다', () => {
    const t = startTimer(createTimer(3_000), T0);

    expect(remainingAt(t, T0 + 10_000)).toBe(0);
    expect(stopTimer(t, T0 + 10_000).remainingMs).toBe(0);
  });

  it('C-48 도중에 멈췄다 다시 가도 처음으로 돌아가지 않는다', () => {
    const stopped = stopTimer(startTimer(createTimer(120_000), T0), T0 + 30_000);

    const resumed = startTimer(stopped, T0 + 40_000);

    expect(remainingAt(resumed, T0 + 40_000)).toBe(90_000);
  });

  it('이미 가는 시계를 다시 시작하거나 멈춘 시계를 다시 멈춰도 그대로다 (F-62)', () => {
    const running = startTimer(createTimer(120_000), T0);
    const stopped = createTimer(120_000);

    expect(startTimer(running, T0 + 5_000)).toBe(running);
    expect(stopTimer(stopped, T0 + 5_000)).toBe(stopped);
  });

  it('다 된 시계는 시작되지 않는다', () => {
    const done = createTimer(0);

    expect(isRunning(startTimer(done, T0))).toBe(false);
  });

  it('기기 시각이 시작 시각보다 앞서 들어와도 남은 시간이 늘지 않는다', () => {
    const t = startTimer(createTimer(120_000), T0);

    expect(remainingAt(t, T0 - 500)).toBe(120_000);
  });

  it('입력 객체를 바꾸지 않는다', () => {
    const t = createTimer(120_000);

    startTimer(t, T0);

    expect(t).toEqual({ remainingMs: 120_000, runningSince: null });
  });
});

describe('보정 (T-08)', () => {
  it('멈춘 시계의 남은 시간을 고친다', () => {
    expect(setRemaining(createTimer(120_000), 45_000).remainingMs).toBe(45_000);
  });

  it('가는 시계는 고치지 않는다', () => {
    const running = startTimer(createTimer(120_000), T0);

    expect(setRemaining(running, 45_000)).toBe(running);
  });

  it('숫자가 아니면 고치지 않는다', () => {
    const t = createTimer(120_000);

    expect(setRemaining(t, Number.NaN)).toBe(t);
  });

  it('음수는 0으로, 소수는 정수 밀리초로 맞춘다', () => {
    expect(setRemaining(createTimer(1), -5).remainingMs).toBe(0);
    expect(setRemaining(createTimer(1), 1_234.6).remainingMs).toBe(1_235);
  });
});

describe('표시 (T-10, 구현 결정 K4 — 남은 초를 올림)', () => {
  it.each([
    [120_000, '2:00'], [119_001, '2:00'], [119_000, '1:59'], [61_000, '1:01'],
    [60_000, '1:00'], [10_000, '0:10'], [1, '0:01'], [0, '0:00'], [600_000, '10:00'],
  ])('%sms → %s', (ms, label) => {
    expect(clockLabel(ms)).toBe(label);
  });
});
