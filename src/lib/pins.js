// PIN(PRD §4.3, F-15) — 숫자 6자리. 서버 비밀(PIN_SECRET)로 코트·역할과 함께 HMAC 해 저장한다.
// 6자리는 경우의 수가 작아 해시만으로는 지킬 수 없으므로, 잠금(attemptPolicy)이 1차 방어다.
const PIN_SPACE = 1_000_000;
const PIN_RE = /^\d{6}$/;
const UINT32_RANGE = 0x1_0000_0000;
export const MAX_FAILURES = 5;
const MIN_SECRET_CHARS = 32;
const BASE_LOCK_MS = 60_000;          // 첫 잠금 1분
const MAX_LOCK_MS = 30 * 60_000;      // 되풀이되면 2배씩, 상한 30분

/** 치우침 없는 6자리 PIN. */
export function generatePin() {
  const limit = Math.floor(UINT32_RANGE / PIN_SPACE) * PIN_SPACE;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return String(buf[0] % PIN_SPACE).padStart(6, '0');
}

const toHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256Hex = async (text) => toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

/** 시간이 입력에 따라 달라지지 않는 문자열 비교. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 서버 비밀이 있고 충분히 긴지 — 짧으면 PIN 을 만들지도 확인하지도 않는다. */
export const pinSecretOk = (env) => typeof env.PIN_SECRET === 'string' && env.PIN_SECRET.length >= MIN_SECRET_CHARS;

export const hashPin = (pin, secret, courtId, role) => hmacHex(secret, `${courtId}:${role}:${pin}`);

export async function verifyPin(pin, hash, secret, courtId, role) {
  if (typeof pin !== 'string' || !PIN_RE.test(pin)) return false;
  return safeEqual(await hashPin(pin, secret, courtId, role), hash);
}

/** 잠금 횟수(1부터)에 따른 잠금 시간 — 1분에서 2배씩, 상한 30분. */
export const lockDuration = (lockouts) => Math.min(BASE_LOCK_MS * 2 ** (lockouts - 1), MAX_LOCK_MS);

/** 잠금 규칙(F-15, C-66) — pin_attempts 행을 받아 새 행을 돌려주는 순수 함수. 행이 없으면 null. */
export const attemptPolicy = Object.freeze({
  isLocked: (row, now) => Boolean(row) && now < row.locked_until,
  recordFailure(row, now) {
    const base = row ?? { failures: 0, lockouts: 0, locked_until: 0, updated_at: now };
    const failures = base.failures + 1;
    if (failures < MAX_FAILURES) return { ...base, failures, updated_at: now };
    const lockouts = base.lockouts + 1;
    return { failures: 0, lockouts, locked_until: now + lockDuration(lockouts), updated_at: now };
  },
});

/** PIN 틀린 횟수 기록(pin_attempts)의 열쇠 — 코트·역할 + 세는 단위(기기 표지·접속 주소, '*'=합산). 원문은 남기지 않는다(N-43). */
export const attemptKey = (courtId, role, subject) => sha256Hex(`${courtId}:${role}:${subject}`);
/** 코트·역할 합산 열쇠(C-66, C-168). PIN 을 재발급하면 지운다(C-169 — 옛 PIN 에 대한 시도는 새 PIN 과 상관없다). */
export const courtAttemptKey = (courtId, role) => attemptKey(courtId, role, '*');
