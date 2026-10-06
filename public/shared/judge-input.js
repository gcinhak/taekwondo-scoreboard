// 부심 입력 규칙(PRD F-41, F-46). 순수 모듈 — 부심 화면(public/js/judge-pad.js)이 쓰고 시험은 workerd 에서 한다.

export const COLORS = Object.freeze(['chung', 'hong']);
export const BUTTONS = Object.freeze(['head', 'body', 'punch', 'turn']);
/** 버튼 자리 이름 '색:버튼' — 여덟 개(F-40). */
export const SLOTS = Object.freeze(COLORS.flatMap((c) => BUTTONS.map((b) => `${c}:${b}`)));

/**
 * 기본 키 배치(KeyboardEvent.code — 자판 언어와 상관없이 같은 자리). 청은 왼손, 홍은 오른손 쪽.
 * 위에서 아래로 머리·몸통·주먹, 바깥쪽이 회전 — 화면의 버튼 배치(F-40)와 같은 모양이다.
 */
export const DEFAULT_KEYS = Object.freeze({
  'chung:turn': 'KeyA', 'chung:head': 'KeyW', 'chung:body': 'KeyS', 'chung:punch': 'KeyX',
  'hong:turn': 'Semicolon', 'hong:head': 'KeyO', 'hong:body': 'KeyL', 'hong:punch': 'Period',
});

/** 눌린 키(code)에 해당하는 버튼. 없으면 null. */
export function buttonForKey(keys, code) {
  const slot = SLOTS.find((s) => keys[s] === code);
  if (!slot) return null;
  const [color, button] = slot.split(':');
  return { color, button };
}

/** slot 의 키를 code 로 바꾼 새 배치. 다른 버튼이 그 키를 쓰고 있었으면 두 버튼의 키를 맞바꾼다(한 키 한 버튼). */
export function remapKey(keys, slot, code) {
  const holder = SLOTS.find((s) => s !== slot && keys[s] === code);
  return holder ? { ...keys, [slot]: code, [holder]: keys[slot] } : { ...keys, [slot]: code };
}

/** 저장된 배치를 검사한다 — 여덟 칸이 모두 글자이고 서로 다를 때만 쓰고, 아니면 기본 배치. */
export function normalizeKeys(saved) {
  if (!saved || typeof saved !== 'object') return { ...DEFAULT_KEYS };
  const keys = Object.fromEntries(SLOTS.map((s) => [s, saved[s] ?? DEFAULT_KEYS[s]]));
  const values = SLOTS.map((s) => keys[s]);
  const valid = values.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 32) && new Set(values).size === SLOTS.length;
  return valid ? keys : { ...DEFAULT_KEYS };
}

/**
 * 지금 입력을 받는지(F-41). input 은 서버가 보낸 { open, until }(until 은 정지 직후 유예가 끝나는 서버 시각, 시계가 가면 null).
 * 서버 시각은 '보기를 보낸 서버 시각 + 받은 뒤 흐른 기기 시간'으로 어림한다(경계 포함 — J-14).
 * @param {{open:boolean, until:number|null}|undefined} input
 * @param {{at:number, receivedAt:number}} meta
 * @param {number} now 기기 시각
 */
export function inputOpen(input, meta, now) {
  if (!input?.open) return false;
  if (input.until === null) return true;
  return meta.at + (now - meta.receivedAt) <= input.until;
}
