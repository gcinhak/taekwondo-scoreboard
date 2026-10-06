// 대회 관리자(PRD D1, Q16) — 학교 Google 계정 + 허용 명단 ADMIN_EMAILS. 교직원 표는 두지 않는다.
// 로그인 때 한 번 ID 토큰을 검증하고 HMAC 서명 쿠키(7일)를 준다. 요청마다 명단을 다시 보므로 명단에서 빠지면 바로 막힌다.
import { HttpError } from './http.js';
import { verifySession } from './session.js';

export const SESSION_COOKIE = '__Host-tkd_session';
export const SESSION_TTL_SEC = 7 * 24 * 60 * 60;
const STUDENT_RE = /^mg\d+@/i;        // 학생 계정 mg<학번>@ — 명단에 있어도 막는다
const MIN_SECRET_CHARS = 32;

export const parseEmails = (s) => String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

export function isAdminEmail(email, env) {
  const e = String(email || '').trim().toLowerCase();
  const domain = String(env.ALLOWED_DOMAIN || '').trim().toLowerCase();
  if (!domain || e.slice(e.lastIndexOf('@') + 1) !== domain || STUDENT_RE.test(e)) return false;
  return parseEmails(env.ADMIN_EMAILS).includes(e);
}

export const sessionCookie = (value, maxAgeSec) =>
  `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;

export function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  const hit = header.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}

export const sessionSecretOk = (env) => typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= MIN_SECRET_CHARS;

/** 요청한 관리자의 이메일. 없으면 401, 명단 밖이면 403, 서버 설정이 비면 500(HttpError). */
export async function currentAdmin(request, env, nowSec) {
  if (!sessionSecretOk(env)) throw new HttpError('server_error');
  const email = await verifySession(readCookie(request, SESSION_COOKIE), env.SESSION_SECRET, nowSec);
  if (!email) throw new HttpError('unauthorized');
  if (!isAdminEmail(email, env)) throw new HttpError('forbidden');
  return email;
}
