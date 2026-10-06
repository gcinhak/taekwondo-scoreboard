// 응답·오류 형식({ error: { code, message } }), 본문 읽기(크기 한도), 상태 변경 요청 검사(CSRF).
// 형제 앱 gvcs-signage-cf src/lib/http.js 에서 HTML·업로드 부분을 뺀 것. 오류 문구는 입력값을 되돌려 주지 않는다.
export const CODE_STATUS = Object.freeze({
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  invalid: 400,
  too_large: 413,
  locked: 429,
  server_error: 500,
});

export const MESSAGES = Object.freeze({
  unauthorized: '로그인이 필요합니다.',
  forbidden: '권한이 없습니다.',
  not_found: '찾을 수 없습니다.',
  conflict: '다른 변경과 겹쳤습니다. 화면을 새로 고친 뒤 다시 시도하세요.',
  invalid: '입력을 확인하세요.',
  too_large: '크기가 너무 큽니다.',
  locked: '잠시 뒤에 다시 시도하세요.',
  server_error: '일시적인 오류가 발생했습니다. 잠시 뒤 다시 시도하세요.',
});

const JSON_TYPE = 'application/json; charset=utf-8';
const MAX_JSON_BYTES = 65_536;
export const FORM_BODY_BYTES = 16_384; // 관리 화면의 입력 한 건(대회·코트·프리셋·경기·결과)
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const OWN_ORIGIN_SITES = new Set(['same-origin', 'none']); // none = 사용자가 직접 연 요청(주소창·북마크)
const BAD_FORMAT = '요청 형식이 올바르지 않습니다.';
const HSTS = 'max-age=31536000'; // 이 호스트만 — includeSubDomains 는 gvcs.site 의 다른 앱까지 묶는다
export const BASE_HEADERS = Object.freeze({ 'x-content-type-options': 'nosniff', 'strict-transport-security': HSTS });

export class HttpError extends Error {
  /** fields: 칸별 오류 문구(입력 검사 — 예: 프리셋 범위). 입력값은 담지 않는다. */
  constructor(code, message, fields) {
    super(code);
    this.code = code;
    this.userMessage = message;
    this.fields = fields;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': JSON_TYPE, 'cache-control': 'no-store', ...BASE_HEADERS, ...headers },
  });
}

export function fail(code, message, headers, fields) {
  const status = CODE_STATUS[code] ?? 500;
  const error = { code, message: message || MESSAGES[code] || MESSAGES.server_error, ...(fields ? { fields } : {}) };
  return json({ error }, status, headers);
}

const mediaType = (request) => (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();

/**
 * 상태 변경 요청 검사(CSRF) — 인증보다 먼저 한다. 읽기 메서드만 건너뛴다.
 * ① 브라우저가 알려 주는 출처(Sec-Fetch-Site)가 다른 사이트거나 같은 사이트의 다른 출처면 거부한다.
 * ② 본문은 JSON 만 — 교차 출처 폼 전송으로는 만들 수 없는 형식이다.
 */
export function guardMutation(request) {
  if (SAFE_METHODS.has(request.method)) return null;
  const site = request.headers.get('sec-fetch-site');
  if (site && !OWN_ORIGIN_SITES.has(site)) return fail('invalid', BAD_FORMAT);
  return mediaType(request) === 'application/json' ? null : fail('invalid', BAD_FORMAT);
}

/** 본문을 maxBytes 까지만 읽는다. Content-Length 를 믿지 않고 읽으면서 세어 한도에서 끊는다. 초과는 413. */
async function readBytes(request, maxBytes) {
  if (Number(request.headers.get('content-length') || 0) > maxBytes) throw new HttpError('too_large');
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new HttpError('invalid', BAD_FORMAT); });
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError('too_large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  chunks.reduce((offset, chunk) => { bytes.set(chunk, offset); return offset + chunk.byteLength; }, 0);
  return bytes;
}

/** 본문 JSON 객체를 읽는다. 크기 초과는 413, 형식 오류·객체 아님은 400. */
export async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  if (mediaType(request) !== 'application/json') throw new HttpError('invalid', BAD_FORMAT);
  const text = new TextDecoder().decode(await readBytes(request, maxBytes));
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError('invalid', BAD_FORMAT);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new HttpError('invalid', BAD_FORMAT);
  return value;
}
