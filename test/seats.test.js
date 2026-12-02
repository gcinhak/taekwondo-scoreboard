import { describe, expect, it } from 'vitest';
import { TAKEOVER_MS, claimSeat, connectedJudges, freeSeat, markConnected, markDisconnected, releaseDevice, seatLimit } from '../src/lib/seats.js';

const NOW = 1_780_000_000_000;

describe('부심 자리 규칙 (F-14, C-65)', () => {
  it('빈자리는 바로 앉고, 한 자리에는 한 기기만 앉는다', () => {
    const a = claimSeat({}, 1, 'devA', NOW);
    const b = claimSeat(a.seats, 1, 'devB', NOW + 100);

    expect(a).toMatchObject({ ok: true, seats: { 1: { device: 'devA', connected: true } } });
    expect(b).toMatchObject({ ok: false, reason: 'seat_taken' });
  });

  it('같은 기기는 자기 자리로 다시 앉을 수 있다(재접속 — F-13)', () => {
    const seated = claimSeat({}, 2, 'devA', NOW).seats;
    const away = markDisconnected(seated, 'devA', NOW + 1_000);

    expect(claimSeat(away, 2, 'devA', NOW + 60_000)).toMatchObject({ ok: true });
  });

  it('끊긴 지 10초가 지나야 다른 기기가 넘겨받고, 그 전에는 원래 기기를 위해 지킨다', () => {
    const away = markDisconnected(claimSeat({}, 1, 'devA', NOW).seats, 'devA', NOW);

    expect(claimSeat(away, 1, 'devB', NOW + TAKEOVER_MS - 1)).toMatchObject({ ok: false, reason: 'seat_reserved' });
    expect(claimSeat(away, 1, 'devB', NOW + TAKEOVER_MS)).toMatchObject({ ok: true, replaced: 'devA' });
  });

  it('운영자가 비운 자리는 바로 넘겨받을 수 있다', () => {
    const seated = claimSeat({}, 3, 'devA', NOW).seats;

    expect(claimSeat(freeSeat(seated, 3), 3, 'devB', NOW)).toMatchObject({ ok: true });
  });

  it('한 기기는 한 자리만 — 다른 자리를 고르면 앞 자리는 비워진다', () => {
    const first = claimSeat({}, 1, 'devA', NOW).seats;

    const moved = claimSeat(first, 2, 'devA', NOW + 10).seats;

    expect(moved).toEqual({ 2: { device: 'devA', connected: true, since: NOW + 10 } });
  });

  it('S-26 연결된 부심 수는 이 경기의 부심 수 안의 자리만 센다', () => {
    let seats = {};
    for (const [seat, dev] of [[1, 'a'], [2, 'b'], [4, 'd']]) seats = claimSeat(seats, seat, dev, NOW).seats;
    seats = markDisconnected(seats, 'b', NOW);

    expect(connectedJudges(seats, 3)).toBe(1);
    expect(connectedJudges(markConnected(seats, 'b', NOW), 4)).toBe(3);
  });

  it('입력 자리 표를 바꾸지 않는다', () => {
    const seats = Object.freeze({ 1: Object.freeze({ device: 'a', connected: true, since: NOW }) });

    markDisconnected(seats, 'a', NOW);
    claimSeat(seats, 2, 'a', NOW);

    expect(seats[1].connected).toBe(true);
  });
});

describe('C-161 부심이 고를 수 있는 자리 수 (F-14)', () => {
  const presets = [{ id: 'p3', judges: 3 }, { id: 'p4', judges: 4 }];

  it('불러온 경기가 있으면 그 경기의 부심 수(기록원이 바꾼 값)', () => {
    expect(seatLimit({ match: { settings: { judges: 2 } }, next: { presetId: 'p4' }, presets })).toBe(2);
  });

  it('불러온 경기가 없으면 다음 경기 규칙의 부심 수 — 규칙이 없거나 모르면 WT 2026-06 의 부심 수', () => {
    expect(seatLimit({ match: null, next: { presetId: 'p4' }, presets })).toBe(4);
    expect(seatLimit({ match: null, next: { presetId: null }, presets })).toBe(3);
    expect(seatLimit({ match: null, next: { presetId: 'gone' }, presets: [] })).toBe(3);
    expect(seatLimit({ match: null, next: { presetId: 'p4' }, presets: [{ id: 'p4' }] })).toBe(3);   // 부심 수를 모르는 옛 목록
  });

  it('다음 경기도 없으면 자리 넷 모두', () => {
    expect(seatLimit({ match: null, next: null, presets })).toBe(4);
  });
});

describe('C-164 스스로 나간 기기·지키는 자리의 남은 시간 (F-13, F-14)', () => {
  it('지키는 자리를 고르면 넘겨받을 수 있을 때까지 남은 시간을 함께 돌려준다', () => {
    const away = markDisconnected(claimSeat({}, 1, 'devA', NOW).seats, 'devA', NOW);

    expect(claimSeat(away, 1, 'devB', NOW + TAKEOVER_MS - 1_500)).toEqual({ ok: false, reason: 'seat_reserved', waitMs: 1_500 });
    expect(claimSeat(claimSeat({}, 1, 'devA', NOW).seats, 1, 'devB', NOW)).toEqual({ ok: false, reason: 'seat_taken' });
  });

  it('나간 기기의 자리는 지키지 않고 바로 비운다 — 다른 자리는 그대로', () => {
    const seats = claimSeat(claimSeat({}, 1, 'devA', NOW).seats, 2, 'devB', NOW).seats;

    expect(releaseDevice(seats, 'devA')).toEqual({ 2: seats[2] });
    expect(releaseDevice(seats, 'devC')).toEqual(seats);
  });
});
