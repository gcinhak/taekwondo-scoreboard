// 부심 입력 규칙(PRD F-40, F-41, F-46). 순수 모듈 — 부심 화면(public/js/judge-pad.js)이 쓰고 시험은 workerd 에서 한다.
import { RULE } from './preset.js';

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

/** 회전이 붙는 발차기 버튼. */
export const TURN_KICKS = Object.freeze(['head', 'body']);
const KICK_BUTTONS = new Set(TURN_KICKS);
/** 회전이 꺼져 있고 기억한 발차기도 없는 상태. */
export const TURN_OFF = Object.freeze({ armed: false, kickAt: null });
/** 발차기 뒤 이 간격 안에 누른 회전은 함께 누른 것으로 본다(경계 포함) — 서버가 회전을 먼저 누른 것으로 보는 간격과 같다(J-03). */
export const TURN_WITH_KICK_MS = RULE.TURN_PREPRESS_MS;

/**
 * 부심 화면의 회전 토글(F-40, C-175 — 2026-12-03 사용자 요청). 회전을 누르면 켜지고(다시 누르면 꺼짐), 켜진 채 누른 발차기(머리·몸통)는
 * 발차기와 회전 표시를 차례로 보낸 뒤 꺼진다 — 서버는 회전 표시를 그 부심의 바로 앞 발차기에 붙인다(J-03). 주먹에는 붙지 않고 꺼진다.
 * 발차기 바로 뒤(TURN_WITH_KICK_MS 안) 누른 회전은 여러 손가락으로 함께 누른 것으로 보고(F-44) 그 발차기에 붙게 바로 보낸다.
 * @param {{armed:boolean, kickAt:number|null}} turn 이 색의 회전 상태 — kickAt 은 회전 없이 보낸 마지막 발차기의 기기 시각
 * @param {'head'|'body'|'punch'|'turn'} button
 * @param {number} now 기기 시각(ms)
 * @returns {{ send: string[], turn: {armed:boolean, kickAt:number|null} }} 보낼 버튼(차례대로)과 다음 상태
 */
export function turnToggle(turn, button, now) {
  if (button === 'turn') {
    if (turn.armed) return { send: [], turn: TURN_OFF };
    const together = turn.kickAt !== null && now - turn.kickAt <= TURN_WITH_KICK_MS;
    return together ? { send: ['turn'], turn: TURN_OFF } : { send: [], turn: { armed: true, kickAt: null } };
  }
  if (!KICK_BUTTONS.has(button)) return { send: [button], turn: TURN_OFF };
  return turn.armed ? { send: [button, 'turn'], turn: TURN_OFF } : { send: [button], turn: { armed: false, kickAt: now } };
}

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

/**
 * 자리가 부심 수 밖인가(F-14, C-161) — 기록원이 부심 수를 줄였거나 부심 수가 적은 경기를 불러왔다. 서버는 자리를 지켜 두므로
 * (부심 수가 다시 늘면 돌아간다) 화면이 까닭을 알리고 자리 화면을 보인다. 밖이 아니면 빈 글.
 * @param {{seat?:number|null, judges?:number}|null} view 부심 보기
 */
export function unusedSeatNotice(view) {
  const { seat, judges } = view ?? {};
  if (!Number.isInteger(seat) || !Number.isInteger(judges) || seat <= judges) return '';
  return `부심 수가 ${judges}명이라 부심 ${seat} 자리는 쓰지 않습니다. 부심 1~${judges} 가운데 비어 있는 자리를 고르세요.`;
}

const CLOSED_BY_PHASE = Object.freeze({
  ready: '라운드 시작 전입니다 — 시계가 가면 받습니다.',
  round: '시계가 멈춰 있습니다 — 시계가 가면 받습니다.',
  'round-end': '라운드가 끝났습니다 — 다음 라운드에 받습니다.',
  rest: '휴식 중입니다 — 다음 라운드에 받습니다.',
  'match-end': '경기가 끝났습니다.',
});
export const SOLO_NOTICE = '기록원이 직접 입력하는 중입니다 — 부심 입력은 받지 않습니다.';

/**
 * 패드가 꺼진 까닭(F-41, C-162) — 꺼진 동안 누르면 알리고, 기록원 직접 입력 중이면 패드 위에 크게 보인다.
 * @param {{solo?:boolean, phase?:string}|null} view 부심 보기
 */
export function padClosedReason(view) {
  if (view?.solo) return SOLO_NOTICE;
  return CLOSED_BY_PHASE[view?.phase] ?? '지금은 입력을 받지 않습니다.';
}

const MAX_SEATS = 4;
const MS_PER_SECOND = 1_000;
const seatsFull = (view) => {
  const count = Math.min(view?.judges ?? MAX_SEATS, MAX_SEATS);
  return Array.from({ length: count }, (_, i) => view?.seats?.[i + 1]).every((s) => s?.connected === true);
};

/**
 * 자리 화면의 안내(F-14, C-161·C-164·C-165) — 부심 수 밖이 된 자리, 잃은 자리(끊긴 사이 넘겨받김·기록원이 비움), 남는 기기.
 * @param {{seat?:number|null, judges?:number, seats?:object}|null} view 부심 보기
 * @param {number|null} lostSeat 이 기기가 앉아 있던 자리(지금은 없음) — 모르면 null
 */
export function seatNotice(view, lostSeat) {
  const unused = unusedSeatNotice(view);
  if (unused) return unused;
  const lost = Number.isInteger(lostSeat) && view?.seat === null
    ? `부심 ${lostSeat} 자리를 잃었습니다 — 연결이 끊긴 사이 다른 기기가 넘겨받았거나 기록원이 비웠습니다.` : '';
  if (seatsFull(view)) return [lost, '모든 자리가 차 있습니다 — 이 기기는 쓰지 않아도 됩니다. 자리가 비면 고를 수 있습니다.'].filter(Boolean).join(' ');
  return lost ? `${lost} 비어 있는 자리를 고르세요.` : '';
}

/** 끊긴 기기를 위해 지키는 자리를 골랐다(C-164) — 남은 초를 알리고 그때 다시 고른다. 남은 시간을 모르면 10초 뒤 다시 고르라고. */
export function reservedNotice(waitMs) {
  if (!Number.isFinite(waitMs)) return '끊긴 기기를 위해 잠시 지키는 자리입니다. 10초 뒤 다시 고르세요.';
  return `끊긴 기기를 위해 잠시 지키는 자리입니다 — ${Math.max(1, Math.ceil(waitMs / MS_PER_SECOND))}초 뒤 다시 고릅니다.`;
}
