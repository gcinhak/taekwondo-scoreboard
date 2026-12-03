// 참여(PRD F-10, F-11, F-15): 코트 코드 + 역할 + PIN → 기기 토큰. 토큰은 이 응답에서만 보인다.
// 잠금(C-66, C-168): PIN 확인은 코트의 Durable Object 안에서 하나씩 줄을 세워 한다 — '잠금 읽기 → 확인 → 기록'이
// 원자적이어서, 동시에 보낸 틀린 PIN 도 한도를 넘지 못한다.
// 두 단계로 센다: 기기별(5번 틀리면 1분, 되풀이되면 2배씩 — 브라우저가 만든 기기 표지로 센다, 계획 K24) + 코트·역할 합산
// (표지를 바꿔 가며 두드리는 것 대비 — 30번이면 그 코트·역할의 참여를 모두 잠근다). 그래서 학교 와이파이처럼 여러 기기가
// 한 접속 주소를 써도 한 기기의 실수가 다른 기기를 잠그지 않는다. 표지가 없거나 꼴이 다른 요청(예전 화면·스크립트)은
// 접속 주소로 센다. 표지·주소는 해시로만 남기고(N-43), IPv6 는 /64 로 묶는다.
import { isDeviceTag } from '../../public/shared/device-tag.js';
import { findCourtByCode } from '../lib/courts.js';
import { issueDevice } from '../lib/devices.js';
import { fail, json, readJson } from '../lib/http.js';
import { attemptKey, attemptPolicy, courtAttemptKey, lockDuration, pinSecretOk, verifyPin } from '../lib/pins.js';

const ROLES = new Set(['operator', 'judge']);
const MAX_BODY_BYTES = 1_024;
const COURT_MAX_FAILURES = 30;        // 코트·역할 합산 — 틀린 시도 30번이면 잠근다
const IPV6_PREFIX_GROUPS = 4;         // /64
const MS_PER_SECOND = 1_000;

// 잠김 글 — 이 기기가 틀려 잠겼는지, 여러 기기의 틀린 시도가 쌓여 코트·역할이 잠겼는지(C-168 — 틀린 적 없는 기기가 헷갈리지 않게)
const LOCK_TEXT = Object.freeze({
  mine: (seconds) => `PIN을 여러 번 틀려 잠겼습니다 — ${seconds}초 뒤 다시 시도하세요.`,
  court: (seconds) => `이 코트에 틀린 PIN이 많이 들어와 잠시 잠겼습니다 — ${seconds}초 뒤 다시 시도하세요.`,
});
/** 잠김 — 남은 시간을 글과 Retry-After 로 알린다(C-66 — 몇 초 뒤 다시 시도할지). */
function LOCKED(lockedUntil, now, scope) {
  const seconds = Math.max(1, Math.ceil((lockedUntil - now) / MS_PER_SECOND));
  return fail('locked', LOCK_TEXT[scope](seconds), { 'Retry-After': String(seconds) });
}
const lockedUntil = (rows, now) => Math.max(0, ...rows.filter((row) => attemptPolicy.isLocked(row, now)).map((row) => row.locked_until));

export function clientBucket(ip) {
  if (typeof ip !== 'string' || ip === '') return 'unknown';
  return ip.includes(':') ? ip.split(':').slice(0, IPV6_PREFIX_GROUPS).join(':') : ip;
}

/** 틀린 횟수를 세는 단위(C-168) — 기기 표지가 있으면 그 기기, 없으면 접속 주소. 코트·역할 합산은 따로 센다. */
const attemptSubject = (device, ip) => (isDeviceTag(device) ? `device:${device}` : `ip:${ip}`);

/** Worker 쪽: 형식을 보고 코트를 찾은 뒤, 확인은 그 코트의 DO 에 맡긴다. 기기 표지는 꼴이 맞을 때만 넘긴다. */
export async function join(request, env) {
  if (!pinSecretOk(env)) return fail('server_error');
  const { code, role, pin, device } = await readJson(request, MAX_BODY_BYTES);
  if (!ROLES.has(role) || typeof pin !== 'string') return fail('invalid');
  const court = await findCourtByCode(env.DB, code);
  if (!court) return fail('not_found', '코트를 찾을 수 없습니다.');
  const body = JSON.stringify({
    courtId: court.id, role, pin, ip: clientBucket(request.headers.get('cf-connecting-ip')),
    ...(isDeviceTag(device) ? { device } : {}),
  });
  return env.COURT.get(env.COURT.idFromName(court.id)).fetch('https://court/join', { method: 'POST', body });
}

const readAttempt = (db, key) =>
  db.prepare('SELECT failures, lockouts, locked_until, updated_at FROM pin_attempts WHERE key = ?').bind(key).first();

const writeAttempt = (db, key, row) => db.prepare(
  `INSERT INTO pin_attempts (key, failures, lockouts, locked_until, updated_at) VALUES (?, ?, ?, ?, ?)
   ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, lockouts = excluded.lockouts,
     locked_until = excluded.locked_until, updated_at = excluded.updated_at`,
).bind(key, row.failures, row.lockouts, row.locked_until, row.updated_at);

function courtFailure(row, now) {
  const base = row ?? { failures: 0, lockouts: 0, locked_until: 0, updated_at: now };
  const failures = base.failures + 1;
  if (failures < COURT_MAX_FAILURES) return { ...base, failures, updated_at: now };
  const lockouts = base.lockouts + 1;
  return { failures: 0, lockouts, locked_until: now + lockDuration(lockouts), updated_at: now };
}

/**
 * DO 쪽(줄을 세워 하나씩): 잠금 확인 → PIN 확인 → 기록 → 토큰.
 * 맞히면 이 기기(또는 주소)의 기록만 지운다 — 코트·역할 합산은 지우지 않는다(다른 기기가 맞혀도 두드리는 쪽의 한도가 늘지 않게).
 */
export async function verifyJoin(env, { courtId, role, pin, ip, device }, now) {
  const court = await env.DB.prepare('SELECT id, tournament_id, operator_pin_hash, judge_pin_hash FROM courts WHERE id = ?').bind(courtId).first();
  if (!court || !ROLES.has(role)) return fail('not_found', '코트를 찾을 수 없습니다.');
  const mineKey = await attemptKey(court.id, role, attemptSubject(device, ip));
  const courtKey = await courtAttemptKey(court.id, role);
  const [mineRow, courtRow] = await Promise.all([readAttempt(env.DB, mineKey), readAttempt(env.DB, courtKey)]);
  const until = lockedUntil([mineRow, courtRow], now);
  if (until > now) return LOCKED(until, now, attemptPolicy.isLocked(mineRow, now) ? 'mine' : 'court');
  const hash = role === 'operator' ? court.operator_pin_hash : court.judge_pin_hash;
  if (!(await verifyPin(pin, hash, env.PIN_SECRET, court.id, role))) {
    await env.DB.batch([
      writeAttempt(env.DB, mineKey, attemptPolicy.recordFailure(mineRow, now)),
      writeAttempt(env.DB, courtKey, courtFailure(courtRow, now)),
    ]);
    return fail('forbidden', 'PIN이 맞지 않습니다.');
  }
  if (mineRow) await env.DB.prepare('DELETE FROM pin_attempts WHERE key = ?').bind(mineKey).run();
  const token = await issueDevice(env.DB, { tournamentId: court.tournament_id, courtId: court.id, role, now });
  return json({ token, courtId: court.id, role });
}
