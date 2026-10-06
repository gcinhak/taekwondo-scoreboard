// 출처: ~/dev/projects/gvcs-signage-cf 의 같은 파일(2026-10-06 사본, 형제 앱 보안 검토를 거침) — 로직을 바꾸면 원본과 맞출 것.
// src/lib/jwks.js — Google 공개키(JWKS) 캐시. 키 값만 모듈 상태로 요청 사이에 남긴다.
// 진행 중인 fetch(promise)는 공유하지 않는다 — Workers 에서는 다른 요청이 시작한 I/O 를 기다릴 수 없다.
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const FETCH_TIMEOUT_MS = 3000;
export const JWKS_RETRY_MS = 60 * 1000;             // 모르는 kid 로는 1분에 한 번만 다시 받는다
export const JWKS_MAX_AGE_MS = 6 * 60 * 60 * 1000;  // 이보다 오래된 키는 쓰지 않고 다시 받는다
export const JWKS_FAIL_BACKOFF_MS = 10 * 1000;      // 쓸 키가 없는데 받지 못했으면 이만큼 쉬고 다시 받는다

/** 공개키를 받지 못했다 — 로그인 정보가 아니라 서버 쪽 문제다. */
export class JwksError extends Error {
  constructor() {
    super('jwks_unavailable');
    this.name = 'JwksError';
    this.code = 'jwks_unavailable';
  }
}

/** @returns {Promise<Map<string, object>>} kid → JWK. 응답 오류·시간 초과·형식 오류·빈 목록은 JwksError. */
export async function fetchGoogleJwks() {
  try {
    const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new JwksError();
    const data = await res.json();
    const keys = Array.isArray(data && data.keys) ? data.keys : [];
    const byKid = new Map(keys.filter((k) => k && typeof k.kid === 'string').map((k) => [k.kid, k]));
    if (!byKid.size) throw new JwksError();
    return byKid;
  } catch (_) {
    throw new JwksError();
  }
}

/**
 * kid 로 공개키를 찾는 함수를 만든다.
 * - 쓸 수 있는 키가 있고 kid 를 알면 그대로 돌려준다.
 * - 키는 있는데 kid 를 모르면 1분에 한 번만 다시 받는다(임의 kid 로 Google 을 두드리지 못하게) — 실패해도 1분을 센다.
 * - 키가 없거나 6시간이 지났으면 받는다. 실패하면 던지고(오래된 키로 검증하지 않는다), 10초 동안은 다시 받지 않고
 *   바로 던진다(Google 장애 때 요청마다 두드리지 않게).
 * - 동시에 받은 두 응답 가운데 늦게 끝난 옛 응답이 더 새 키를 덮어쓰지 않는다.
 * @param {{ load?: () => Promise<Map<string, object>>, clock?: () => number }} [deps]
 * @returns {(kid: unknown) => Promise<object|null>}
 */
export function createJwksCache({ load = fetchGoogleJwks, clock = Date.now } = {}) {
  let cache = { byKid: new Map(), loadedAt: -Infinity, triedAt: -Infinity, failedAt: -Infinity };
  return async function getJwk(kid) {
    if (typeof kid !== 'string') return null;
    const now = clock();
    const usable = now - cache.loadedAt <= JWKS_MAX_AGE_MS;
    if (usable && cache.byKid.has(kid)) return cache.byKid.get(kid);
    if (usable && now - cache.triedAt <= JWKS_RETRY_MS) return null;
    if (!usable && now - cache.failedAt <= JWKS_FAIL_BACKOFF_MS) throw new JwksError();
    cache = { ...cache, triedAt: now };
    let byKid;
    try {
      byKid = await load();
    } catch (e) {
      cache = { ...cache, failedAt: now };
      throw e;
    }
    if (now >= cache.loadedAt) cache = { ...cache, byKid, loadedAt: now };
    return byKid.get(kid) || null;
  };
}

export const getJwk = createJwksCache();
