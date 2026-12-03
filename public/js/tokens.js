// 기기 토큰과 기기별 설정을 localStorage 에 둔다(F-13 — 새로고침·브라우저 재시작 뒤에도 PIN 없이 돌아온다).
// 저장소가 막힌 브라우저(사생활 보호 모드 등)에서도 화면은 돌아가야 하므로 모든 접근을 try/catch 로 감싼다 — 그때는 이번 창에서만 기억한다.
import { isDeviceTag, newDeviceTag } from '/shared/device-tag.js';

const memory = new Map();

function read(key) {
  try { return localStorage.getItem(key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; }
}
function write(key, value) {
  memory.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* 이번 창에서만 */ }
}
function remove(key) {
  memory.delete(key);
  try { localStorage.removeItem(key); } catch { /* 없음 */ }
}

const tokenKey = (role, code) => `tkd:token:${role}:${code}`;

/** @param {'judge'|'operator'} role @param {string} code 코트 코드 */
export const loadToken = (role, code) => read(tokenKey(role, code));
export const saveToken = (role, code, token) => write(tokenKey(role, code), token);
export const forgetToken = (role, code) => remove(tokenKey(role, code));

/** 기기별 설정(JSON) — 부심의 좌우·키 배치, 전광판의 기기 id 같은 것. 읽지 못하면 fallback. */
export function loadSetting(name, fallback) {
  const raw = read(`tkd:setting:${name}`);
  if (raw === null) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}
export const saveSetting = (name, value) => write(`tkd:setting:${name}`, JSON.stringify(value));

const DEVICE_TAG_SETTING = 'device-tag';
/**
 * 이 브라우저의 기기 표지(F-15, C-168) — PIN 틀린 횟수를 기기마다 세는 데만 쓴다. 처음 부를 때 만들어 두고 계속 쓴다.
 * 저장소가 막힌 브라우저에서는 이번 창에서만 기억한다(다시 열면 새 기기로 센다 — 코트 합산 한도는 그대로 막는다).
 * @returns {string}
 */
export function deviceTag() {
  const saved = loadSetting(DEVICE_TAG_SETTING, null);
  if (isDeviceTag(saved)) return saved;
  const tag = newDeviceTag();
  saveSetting(DEVICE_TAG_SETTING, tag);
  return tag;
}
