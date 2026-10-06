// 경기 시계(PRD §6, T-11) — 라운드·휴식·계시 시계가 모두 이 꼴이다.
// 상태는 { remainingMs, runningSince }(밀리초 정수, runningSince 는 서버 시각 또는 null).
// 시각은 인자로 받는다. 정지와 재개를 되풀이해도 1초 미만을 버리지 않고, 0 아래로 내려가지 않는다.

const SECOND_MS = 1_000;
const SECONDS_PER_MINUTE = 60;

/** @typedef {{remainingMs:number, runningSince:number|null}} Timer */

/** @returns {Timer} */
export const createTimer = (ms) => ({ remainingMs: ms, runningSince: null });

export const isRunning = (t) => t.runningSince !== null;

/** 그 시각의 남은 시간. 기기 시각이 시작보다 앞서도 늘지 않는다. */
export function remainingAt(t, now) {
  if (!isRunning(t)) return t.remainingMs;
  return Math.max(0, t.remainingMs - Math.max(0, now - t.runningSince));
}

/** 가는 시계·다 된 시계는 그대로 돌려준다(조작이 겹쳐도 한 번만 — F-62). */
export function startTimer(t, now) {
  if (isRunning(t) || t.remainingMs <= 0) return t;
  return { remainingMs: t.remainingMs, runningSince: now };
}

export function stopTimer(t, now) {
  if (!isRunning(t)) return t;
  return { remainingMs: remainingAt(t, now), runningSince: null };
}

/** 보정(T-08) — 멈춘 시계만 고친다. */
export function setRemaining(t, ms) {
  if (isRunning(t) || !Number.isFinite(ms)) return t;
  return { remainingMs: Math.max(0, Math.round(ms)), runningSince: null };
}

/** 가는 시계가 0이 되는 서버 시각(알람용). 멈춘 시계는 null. */
export const expiresAt = (t) => (isRunning(t) ? t.runningSince + t.remainingMs : null);

/** 분:초 표시. 남은 초를 올림한다(구현 결정 K4) — 0:00 은 다 된 때만 보인다. */
export function clockLabel(ms) {
  const totalSeconds = Math.ceil(Math.max(0, ms) / SECOND_MS);
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
