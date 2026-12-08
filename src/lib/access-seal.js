// 접속 안내지 보관본(PRD F-05, 구현 결정 K25) — 운영자·부심 PIN 과 전광판 키를 코트마다 암호화해 두고, 관리자가 안내지를 다시 인쇄할 때만 연다.
// 열쇠는 서버 비밀값 ACCESS_SECRET 에서 HKDF-SHA256 으로 뽑은 AES-256-GCM. 추가 인증 자료에 코트 id 를 넣어 다른 코트 칸에 옮겨 붙이면 열리지 않는다.
// 참여 확인은 이것을 쓰지 않는다 — PIN 은 지금처럼 PIN_SECRET 해시로 확인한다(pins.js).
const VERSION = 'v1';
const IV_BYTES = 12;
const MIN_SECRET_CHARS = 32;
const SEALED_RE = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22,})$/;   // 12바이트 초기값 → 16자, 암호문 + 16바이트 인증 꼬리
const PIN_RE = /^\d{6}$/;
const BOARD_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const KEY_INFO = new TextEncoder().encode('tkd access sheet v1');

const encode = (text) => new TextEncoder().encode(text);
const toBase64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromBase64Url = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** 비밀값이 있고 충분히 긴지 — 없으면 보관본을 두지 않는다(발급은 된다). */
export const accessSecretOk = (env) => typeof env.ACCESS_SECRET === 'string' && env.ACCESS_SECRET.length >= MIN_SECRET_CHARS;

async function sealKey(secret) {
  const base = await crypto.subtle.importKey('raw', encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: KEY_INFO }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/**
 * @param {string} secret ACCESS_SECRET
 * @param {string} courtId
 * @param {{ operatorPin: string, judgePin: string, boardKey?: string }} plain
 * @returns {Promise<string>} 'v1.<초기값>.<암호문>'
 */
export async function sealAccess(secret, courtId, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode(courtId) }, await sealKey(secret), encode(JSON.stringify(plain)));
  return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipher))}`;
}

const validPlain = (v) => v !== null && typeof v === 'object' && PIN_RE.test(v.operatorPin) && PIN_RE.test(v.judgePin)
  && (v.boardKey === undefined || BOARD_KEY_RE.test(v.boardKey));

/** 보관본을 연다. 없거나, 꼴이 다르거나, 다른 코트·다른 비밀값이거나, 바뀌었으면 null. */
export async function openAccess(secret, courtId, sealed) {
  const parts = typeof sealed === 'string' ? SEALED_RE.exec(sealed) : null;
  if (!parts) return null;
  try {
    const plainBytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64Url(parts[1]), additionalData: encode(courtId) }, await sealKey(secret), fromBase64Url(parts[2]),
    );
    const value = JSON.parse(new TextDecoder().decode(plainBytes));
    if (!validPlain(value)) return null;
    return { operatorPin: value.operatorPin, judgePin: value.judgePin, ...(value.boardKey ? { boardKey: value.boardKey } : {}) };
  } catch {
    return null;   // 인증 꼬리가 맞지 않음(다른 코트·비밀값·바뀐 글) — 다시 인쇄할 수 없다고 알리고 재발급하게 한다
  }
}
