// 측정 기록(public/shared/metrics.js) — 계획 Task 20, PRD F-74, §7.2, §12, C-83, C-117.
import { describe, expect, it } from 'vitest';
import {
  MAX_SAMPLES, createMetrics, mergeMetrics, metricLines, observeLink, observeOutcome, observePress, report, summarize, toStored,
} from '../public/shared/metrics.js';

const T = 1_000_000;
const press = (seat, at, extra = {}) => ({ seat, color: 'chung', button: 'body', pressedAt: at, receivedAt: at + 40, ...extra });
const scored = (seats) => ({ type: 'event', event: { kind: 'score', source: 'judges', color: 'chung', tech: 'body', seats } });

describe('표본 요약', () => {
  it('개수·중앙값·p95·p99·최대를 낸다(표본이 없으면 개수 0)', () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(summarize(samples)).toEqual({ count: 100, p50: 50, p95: 95, p99: 99, max: 100 });
    expect(summarize([])).toEqual({ count: 0, p50: null, p95: null, p99: null, max: null });
  });
});

describe('F-74 경기 단위 측정', () => {
  it('누름마다 입력→서버 수신 지연을, 같은 부심이 1초 안에 다시 누르면 재입력 간격을 남긴다', () => {
    let m = createMetrics();
    m = observePress(m, press(1, T));
    m = observePress(m, press(1, T + 300));
    m = observePress(m, press(1, T + 5_000));   // 1초 넘게 지난 다음 누름은 재입력이 아니다

    const r = report(m);
    expect(r.presses).toBe(3);
    expect(r.pressLatency).toMatchObject({ count: 3, max: 40 });
    expect(r.repress).toMatchObject({ count: 1, max: 300 });
  });

  it('정족수로 인정되면 마지막 누름→방송 지연과 그 묶음 부심들의 누름 간격을 남긴다', () => {
    let m = createMetrics();
    m = observePress(m, press(1, T));
    m = observePress(m, press(2, T + 180));

    m = observeOutcome(m, { out: [scored([1, 2])], pressedAt: T + 180, now: T + 230 });

    const r = report(m);
    expect(r.recognized).toBe(1);
    expect(r.quorumDelay).toMatchObject({ count: 1, max: 50 });
    expect(r.spread).toMatchObject({ count: 1, max: 180 });
  });

  it('미인정 입력 비율과 늦어서 버린 입력 수를 센다', () => {
    let m = createMetrics();
    m = observeOutcome(m, { out: [scored([1, 2])], now: T });
    m = observeOutcome(m, { out: [{ type: 'event', event: { kind: 'unrecognized', seats: [3] } }], now: T });
    m = observeOutcome(m, { out: [{ type: 'notify', reason: 'late', seat: 2 }], now: T });

    const r = report(m);
    expect([r.recognized, r.unrecognized, r.late]).toEqual([1, 1, 1]);
    expect(r.unrecognizedRatio).toBe(0.5);
  });

  it('끊김 횟수·시간과 5초 안에 돌아온 비율(§12)을 낸다', () => {
    let m = createMetrics();
    m = observeLink(m, { seat: 1, connected: false, now: T });
    m = observeLink(m, { seat: 1, connected: true, now: T + 2_000 });
    m = observeLink(m, { seat: 2, connected: false, now: T });
    m = observeLink(m, { seat: 2, connected: true, now: T + 9_000 });
    m = observeLink(m, { seat: 3, connected: true, now: T });   // 끊긴 적 없이 붙은 것은 세지 않는다

    const r = report(m);
    expect(r.disconnects).toBe(2);
    expect(r.downMs).toMatchObject({ count: 2, max: 9_000 });
    expect(r.recoveredWithin5s).toBe(0.5);
  });

  it('표본은 MAX_SAMPLES 개까지만 둔다(코트 저장소를 작게)', () => {
    let m = createMetrics();
    for (let i = 0; i < MAX_SAMPLES + 50; i += 1) m = observePress(m, press(1 + (i % 3), T + i * 2_000));
    expect(report(m).pressLatency.count).toBe(MAX_SAMPLES);
    expect(report(m).presses).toBe(MAX_SAMPLES + 50);
  });

  it('입력을 바꾸지 않는다(새 객체를 돌려준다)', () => {
    const m = Object.freeze(createMetrics());
    expect(() => observePress(m, press(1, T))).not.toThrow();
    expect(m.presses).toBe(0);
  });
});

describe('C-131 보고를 화면 줄로', () => {
  it('구간별 p95·p99 와 비율을 사람이 읽는 줄로 만든다(값이 없으면 —)', () => {
    let m = observePress(observePress(createMetrics(), press(1, T)), press(2, T + 100));
    m = observeOutcome(m, { out: [scored([1, 2])], pressedAt: T + 100, now: T + 160 });
    const lines = Object.fromEntries(metricLines(report(m)));

    expect(lines['입력→서버 수신']).toBe('p95 40ms · p99 40ms (2건)');
    expect(lines['정족수 마지막 누름→방송(서버)']).toBe('p95 60ms · p99 60ms (1건)');
    expect(lines['미인정 입력 비율']).toBe('0% (인정 1 · 미인정 0)');
    expect(lines['끊김 뒤 5초 안 복구']).toBe('—');
  });
});

describe('C-83 대회 단위로 합치기, 이름 없음', () => {
  it('경기들의 기록을 합쳐 같은 모양의 보고를 낸다', () => {
    const one = observePress(createMetrics(), press(1, T));
    const two = observePress(observePress(createMetrics(), press(2, T)), press(2, T + 200));

    const r = report(mergeMetrics([one, two]));
    expect(r.presses).toBe(3);
    expect(r.pressLatency.count).toBe(3);
    expect(r.repress.count).toBe(1);
  });

  it('D1 에 남기는 모양은 개수와 표본만이고, 다시 합칠 수 있다', () => {
    const m = observeLink(observePress(createMetrics(), press(1, T)), { seat: 2, connected: false, now: T });
    const stored = toStored(m);

    expect(Object.keys(stored)).not.toContain('recent');
    expect(Object.keys(stored)).not.toContain('downSince');
    expect(report(mergeMetrics([JSON.parse(JSON.stringify(stored))]))).toMatchObject({ presses: 1, disconnects: 1 });
  });

  it('보고에는 숫자만 있다 — 선수 이름·PIN·키·토큰이 들어갈 칸이 없다', () => {
    const r = report(observePress(createMetrics(), press(1, T)));
    const leaves = JSON.stringify(r).match(/"[^"]+":/g).map((k) => k.slice(1, -2));
    expect(leaves.every((k) => !/name|team|pin|key|token|email/i.test(k))).toBe(true);
    expect(Object.values(r).every((v) => v === null || typeof v === 'number' || (typeof v === 'object' && Object.values(v).every((x) => x === null || typeof x === 'number')))).toBe(true);
  });
});
