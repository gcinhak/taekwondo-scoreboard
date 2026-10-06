import { describe, expect, it } from 'vitest';
import { addSample, createSync, isReliable, offsetOf, toServerTime } from '../public/shared/clock-sync.js';

const T0 = 1_780_000_000_000;
const FIVE_MINUTES = 5 * 60_000;

/** 서버가 보낸 시각, 기기가 받은 시각(기기 시계), 서버가 답을 받은 시각으로 표본 하나를 만든다. */
const sample = (sentAt, { offset, up, down }) => ({
  serverSent: sentAt,
  clientAt: sentAt + up + offset,
  serverReceived: sentAt + up + down,
});
const feed = (sync, specs, from = T0) => specs.reduce((s, spec, i) => addSample(s, sample(from + i * 1_000, spec)), sync);
const repeat = (n, spec) => Array.from({ length: n }, () => spec);

describe('기기-서버 시각 보정 (S-04, J-12)', () => {
  it('C-33 C-45 기기 시계가 5분 틀려도 서버 시각으로 바르게 바뀐다', () => {
    const sync = feed(createSync(), repeat(4, { offset: FIVE_MINUTES, up: 20, down: 20 }));

    const result = toServerTime(sync, T0 + 10_000 + FIVE_MINUTES, T0 + 10_050);

    expect(offsetOf(sync)).toBe(FIVE_MINUTES);
    expect(result).toEqual({ at: T0 + 10_000, reliable: true });
  });

  it('왕복 지연이 비대칭으로 흔들려도 지연이 가장 작은 표본을 쓰고 믿을 수 있다', () => {
    const sync = feed(createSync(), [
      { offset: 0, up: 300, down: 20 },  // 추정 +140, 왕복 320
      { offset: 0, up: 10, down: 10 },   // 추정 0 — 왕복이 가장 짧다
      { offset: 0, up: 20, down: 200 },  // 추정 −90, 왕복 220
      { offset: 0, up: 12, down: 12 },
    ]);

    expect(offsetOf(sync)).toBe(0);
    expect(isReliable(sync)).toBe(true);
  });

  it('K5 표본의 시각 차가 왕복의 절반 + 50ms 넘게 어긋나면 믿을 수 없다고 보고 받은 시각을 쓴다', () => {
    const sync = feed(createSync(), [
      { offset: 0, up: 10, down: 10 }, { offset: 200, up: 10, down: 10 },
      { offset: -150, up: 10, down: 10 }, { offset: 90, up: 10, down: 10 },
    ]);

    expect(isReliable(sync)).toBe(false);
    expect(toServerTime(sync, T0, T0 + 80)).toEqual({ at: T0 + 80, reliable: false });
  });

  it('표본이 3개보다 적으면 믿을 수 없다', () => {
    const sync = feed(createSync(), repeat(2, { offset: 0, up: 10, down: 10 }));

    expect(isReliable(sync)).toBe(false);
    expect(offsetOf(createSync())).toBeNull();
  });

  it('계산된 누른 시각이 받은 시각보다 뒤면 받은 시각을 쓴다', () => {
    const sync = feed(createSync(), repeat(3, { offset: 0, up: 10, down: 10 }));

    expect(toServerTime(sync, T0 + 500, T0 + 100)).toEqual({ at: T0 + 100, reliable: true });
  });

  it('기기 시계가 도중에 바뀌면 믿을 수 없게 되고, 표본이 바뀐 값으로 다 차면 다시 믿는다', () => {
    const before = feed(createSync(), repeat(8, { offset: 0, up: 10, down: 10 }));
    const jump = { offset: 60_000, up: 12, down: 12 };

    const during = feed(before, repeat(3, jump), T0 + 20_000);
    const after = feed(during, repeat(8, jump), T0 + 40_000);

    expect(isReliable(during)).toBe(false);
    expect(isReliable(after)).toBe(true);
    expect(offsetOf(after)).toBe(60_000);
  });

  it('누른 시각이 숫자가 아니면 받은 시각을 쓴다', () => {
    const sync = feed(createSync(), repeat(3, { offset: 0, up: 10, down: 10 }));

    expect(toServerTime(sync, Number.NaN, T0 + 100)).toEqual({ at: T0 + 100, reliable: false });
  });

  it('왕복 시간이 음수인 표본(서버 시각 오류)은 버린다', () => {
    const bad = { serverSent: T0, clientAt: T0, serverReceived: T0 - 1 };

    expect(addSample(createSync(), bad).samples).toEqual([]);
  });

  it('입력 상태를 바꾸지 않는다', () => {
    const sync = createSync();

    addSample(sync, sample(T0, { offset: 0, up: 10, down: 10 }));

    expect(sync.samples).toEqual([]);
  });
});
