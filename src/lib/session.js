// 출처: ~/dev/projects/gvcs-signage-cf 의 같은 파일(2026-10-06 사본, 형제 앱 보안 검토를 거침) — 로직을 바꾸면 원본과 맞출 것.
/**
 * 세션 쿠키 값 — `<b64url(email)>.<exp>.<b64url(HMAC-SHA256(secret, "<b64url(email)>.<exp>"))>`
 * 순수 WebCrypto. Worker 와 Node(20+) 양쪽에서 동작한다.
 * 출처: ~/dev/projects/gvcs-std-photo-cf/src/lib/session.js(2026-09-30 사본) — 로직을 바꾸면 원본과 맞출 것.
 */
const te = new TextEncoder();

function b64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(out);
}
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, te.encode(data)));
}
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signSession(email, secret, ttlSec, nowSec) {
  const now = nowSec != null ? nowSec : Math.floor(Date.now() / 1000);
  const body = b64u(te.encode(String(email).trim().toLowerCase())) + '.' + (now + ttlSec);
  return body + '.' + (await hmac(secret, body));
}

export async function verifySession(value, secret, nowSec) {
  if (!value || typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const body = parts[0] + '.' + parts[1];
  let expected;
  try { expected = await hmac(secret, body); } catch (_) { return null; }
  if (!safeEqual(expected, parts[2])) return null;
  const exp = Number(parts[1]);
  const now = nowSec != null ? nowSec : Math.floor(Date.now() / 1000);
  if (!Number.isFinite(exp) || exp <= now) return null;
  try { return unb64u(parts[0]); } catch (_) { return null; }
}
