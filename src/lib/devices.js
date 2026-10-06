// 기기 토큰(PRD F-13, §4.3) — PIN 으로 한 번 들어온 기기는 토큰으로 같은 역할에 돌아온다.
// 토큰은 무작위 32바이트(base64url 43자)이고 D1 에는 SHA-256 만 둔다. 토큰은 코트의 PIN 판에 묶여,
// 재발급하면(판이 오르면) 이전 토큰이 모두 무효가 된다(C-62). 대회 종료 처리 뒤에도 무효다.
const TOKEN_BYTES = 32;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const toBase64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toHex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const newToken = () => toBase64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));

export async function hashToken(token) {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
}

/**
 * 기기를 등록하고 토큰을 돌려준다(토큰은 이 응답에서만 보인다). 코트가 그 대회에 없으면 오류.
 * @param {D1Database} db
 * @param {{tournamentId:string, courtId:string, role:'operator'|'judge', now:number}} p
 */
export async function issueDevice(db, { tournamentId, courtId, role, now }) {
  const token = newToken();
  const result = await db.prepare(
    `INSERT INTO devices (token_hash, tournament_id, court_id, role, pin_version, created_at, last_seen)
     SELECT ?, ?, ?, ?, pin_version, ?, ? FROM courts WHERE id = ? AND tournament_id = ?`,
  ).bind(await hashToken(token), tournamentId, courtId, role, now, now, courtId, tournamentId).run();
  if (result.meta.changes !== 1) throw new Error('court_not_found');
  return token;
}

/** 토큰으로 기기를 찾는다. 모르거나 무효면 null. */
export async function findDevice(db, token, now) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  const row = await db.prepare(
    `SELECT d.tournament_id, d.court_id, d.role FROM devices d
     JOIN courts c ON c.id = d.court_id AND c.pin_version = d.pin_version
     JOIN tournaments t ON t.id = d.tournament_id AND (t.closed_at IS NULL OR t.closed_at > ?)
     WHERE d.token_hash = ?`,
  ).bind(now, await hashToken(token)).first();
  return row ? { tournamentId: row.tournament_id, courtId: row.court_id, role: row.role } : null;
}
