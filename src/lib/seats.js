// 부심 자리 규칙(PRD F-13, F-14). 자리 표 { [자리]: { device, connected, since } } 를 받아 새 표를 돌려주는 순수 함수.
// 한 자리 한 기기, 한 기기 한 자리. 끊긴 자리는 10초 동안 원래 기기를 위해 지키고(끊김 표시 3초와 따로),
// 그 뒤에는 PIN 을 아는 다른 기기가 넘겨받을 수 있다. 연결 중인 자리는 운영자가 비워 줘야 넘겨받는다.
import { WT_2026_06 } from '../../public/shared/preset.js';

export const TAKEOVER_MS = 10_000;
const MAX_SEATS = 4;

const withoutDevice = (seats, device) =>
  Object.fromEntries(Object.entries(seats).filter(([, s]) => s.device !== device));

/**
 * 지키는 자리(seat_reserved)면 넘겨받을 수 있을 때까지 남은 시간(waitMs)도 돌려준다 — 부심 화면이 알리고 그때 다시 고른다(C-164).
 * @returns {{ok:true, seats:object, replaced?:string} | {ok:false, reason:'seat_taken'} | {ok:false, reason:'seat_reserved', waitMs:number}}
 */
export function claimSeat(seats, seat, device, now) {
  const current = seats[seat];
  const free = !current || current.device === device;
  const abandoned = current && !current.connected && now - current.since >= TAKEOVER_MS;
  if (!free && !abandoned) {
    if (current.connected) return { ok: false, reason: 'seat_taken' };
    return { ok: false, reason: 'seat_reserved', waitMs: TAKEOVER_MS - (now - current.since) };
  }
  const next = { ...withoutDevice(seats, device), [seat]: { device, connected: true, since: now } };
  return abandoned && current.device !== device ? { ok: true, seats: next, replaced: current.device } : { ok: true, seats: next };
}

const setConnected = (seats, device, connected, now) => Object.fromEntries(
  Object.entries(seats).map(([seat, s]) => [seat, s.device === device ? { ...s, connected, since: now } : s]),
);

export const markConnected = (seats, device, now) => setConnected(seats, device, true, now);
export const markDisconnected = (seats, device, now) => setConnected(seats, device, false, now);

/** 기기가 스스로 나갔다(C-164) — 돌아오지 않으므로(토큰을 지운다) 자리를 지키지 않고 바로 비운다. */
export const releaseDevice = (seats, device) => withoutDevice(seats, device);

export function freeSeat(seats, seat) {
  return Object.fromEntries(Object.entries(seats).filter(([key]) => Number(key) !== seat));
}

/** 이 경기의 부심 수 안에서 연결된 자리 수(S-26). */
export function connectedJudges(seats, judges) {
  return Object.entries(seats).filter(([seat, s]) => Number(seat) <= judges && s.connected).length;
}

/** 기기가 앉은 자리(없으면 null). */
export function seatOf(seats, device) {
  const hit = Object.entries(seats).find(([, s]) => s.device === device);
  return hit ? Number(hit[0]) : null;
}

/**
 * 부심이 고를 수 있는 자리 수(F-14, C-161) — 불러온 경기의 부심 수(기록원이 바꾼 값), 불러온 경기가 없으면 다음 경기 규칙의 부심 수
 * (규칙이 없거나 모르면 경기를 불러올 때와 같은 WT 2026-06), 다음 경기도 없으면 넷 모두.
 * @param {{match:object|null, next:{presetId:string|null}|null, presets:{id:string, judges?:number}[]}} p
 */
export function seatLimit({ match, next, presets }) {
  if (match) return match.settings.judges;
  if (!next) return MAX_SEATS;
  return presets.find((p) => p.id === next.presetId)?.judges ?? WT_2026_06.judges;
}
