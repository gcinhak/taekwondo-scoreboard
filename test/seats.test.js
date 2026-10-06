import { describe, expect, it } from 'vitest';
import { TAKEOVER_MS, claimSeat, connectedJudges, freeSeat, markConnected, markDisconnected } from '../src/lib/seats.js';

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
