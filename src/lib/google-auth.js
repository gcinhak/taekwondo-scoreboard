// 출처: ~/dev/projects/gvcs-signage-cf 의 같은 파일(2026-10-06 사본, 형제 앱 보안 검토를 거침) — 로직을 바꾸면 원본과 맞출 것.
// src/lib/google-auth.js — Google ID 토큰(RS256) 검증. WebCrypto 만 쓴다.
// 출처: ~/dev/projects/gvcs-std-photo-cf/src/lib/google-auth.js(= textbook) 2026-09-30 사본 — 서비스 계정 함수는 뺐다.
// 원본과 다른 점(보안 검토 2026-09-30): hd 클레임 필수, clientId·허용 도메인이 비면 거부, 오류에 고정 code.
const te = new TextEncoder();
const td = new TextDecoder();
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

/* ---------- base64url ---------- */
export function b64urlFromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function bytesFromB64url(s) {
  let t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ---------- JWT 디코딩 ---------- */
export function decodeJwt(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('malformed_token');
  return {
    header: JSON.parse(td.decode(bytesFromB64url(parts[0]))),
    payload: JSON.parse(td.decode(bytesFromB64url(parts[1]))),
    signedInput: parts[0] + '.' + parts[1],
    signature: bytesFromB64url(parts[2]),
  };
}

/* ---------- 허용 도메인 파싱: 'a.org, b.org' 또는 배열 → 소문자 배열 ---------- */
export function parseDomains(allowed) {
  const list = Array.isArray(allowed) ? allowed : String(allowed || '').split(',');
  return list.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
}

/** 검증 실패 오류. message·code 는 고정 코드(로그에 그대로 적어도 된다), status 는 401·403·500. */
function tokenError(code, status = 401) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  return e;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 검증된 이메일의 도메인(소문자). 미검증이거나 형식이 틀리면 null. */
function verifiedEmailDomain(payload) {
  if (payload.email_verified !== true || typeof payload.email !== 'string') return null;
  return payload.email.toLowerCase().split('@')[1] || null;
}

/* ---------- Google ID 토큰 검증 ----------
 * opts: clientId(기대 aud) · allowedDomains(쉼표 문자열 또는 배열) · getJwk(kid) · nowSec(기준 시각, 초)
 * 성공 시 payload, 실패 시 Error throw — err.code(고정 코드) · err.status:
 *   401 토큰 문제 / 403 도메인 불허 / 500 서버 설정이 비어 있음(어떤 토큰도 통과시키지 않는다).
 * getJwk 가 던진 오류는 그대로 올라간다(공개키를 못 받은 것은 토큰 문제가 아니다).
 */
export async function verifyIdToken(token, opts) {
  // 설정이 비면 닫는다 — aud 없는 토큰이 빈 clientId 와 '같다'고 통과하면 안 된다.
  if (typeof opts.clientId !== 'string' || !opts.clientId) throw tokenError('no_client_id', 500);
  const domains = parseDomains(opts.allowedDomains);
  if (!domains.length) throw tokenError('no_allowed_domain', 500);

  let dec;
  try { dec = decodeJwt(token); } catch (_) { throw tokenError('malformed_token'); }
  const { header, payload } = dec;
  if (!isPlainObject(header) || !isPlainObject(payload)) throw tokenError('malformed_token');
  if (header.alg !== 'RS256') throw tokenError('bad_alg');

  const jwk = await opts.getJwk(header.kid);
  if (!jwk) throw tokenError('unknown_kid');

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, dec.signature, te.encode(dec.signedInput));
  if (!valid) throw tokenError('bad_signature');

  if (!ISSUERS.includes(payload.iss)) throw tokenError('bad_iss');
  if (payload.aud !== opts.clientId) throw tokenError('bad_aud');

  const now = opts.nowSec || Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= now) throw tokenError('expired');

  // hd(Workspace 조직 도메인)와 검증된 이메일 도메인이 모두 허용 목록에 있어야 한다.
  // hd 가 없는 토큰은 학교 Workspace 가 관리하지 않는 계정이다(학교 주소로 만든 개인 계정 등).
  const hd = typeof payload.hd === 'string' ? payload.hd.toLowerCase() : null;
  if (!domains.includes(hd) || !domains.includes(verifiedEmailDomain(payload))) throw tokenError('domain_not_allowed', 403);

  return payload;
}
