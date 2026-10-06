// /api/login · /api/logout · /api/me — 대회 관리자 로그인(D1). 오류 문구는 계정·토큰 내용을 되돌려 주지 않는다.
import { SESSION_TTL_SEC, currentAdmin, isAdminEmail, sessionCookie, sessionSecretOk } from '../lib/admin-auth.js';
import { verifyIdToken } from '../lib/google-auth.js';
import { fail, json, readJson } from '../lib/http.js';
import { getJwk as defaultGetJwk } from '../lib/jwks.js';
import { signSession } from '../lib/session.js';

const MAX_BODY_BYTES = 8_192;

export async function login(request, env, { getJwk = defaultGetJwk } = {}) {
  if (!sessionSecretOk(env)) return fail('server_error');
  const { credential } = await readJson(request, MAX_BODY_BYTES);
  if (typeof credential !== 'string') return fail('invalid');
  let payload;
  try {
    payload = await verifyIdToken(credential, { clientId: env.GOOGLE_CLIENT_ID, allowedDomains: env.ALLOWED_DOMAIN, getJwk });
  } catch (err) {
    if (err?.code === 'jwks_unavailable' || err?.status === 500) return fail('server_error');
    return err?.status === 403 ? fail('forbidden', '학교 계정으로 로그인해 주십시오.') : fail('unauthorized');
  }
  if (!isAdminEmail(payload.email, env)) return fail('forbidden', '대회 관리자 명단에 없는 계정입니다.');
  const value = await signSession(payload.email, env.SESSION_SECRET, SESSION_TTL_SEC);
  return json({ email: payload.email.toLowerCase() }, 200, { 'set-cookie': sessionCookie(value, SESSION_TTL_SEC) });
}

export const logout = () => json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });

export async function me(request, env) {
  return json({ email: await currentAdmin(request, env) });
}
