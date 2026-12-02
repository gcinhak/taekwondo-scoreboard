// 부심 채점 패드(PRD F-40~F-47). 여덟 버튼 — 색마다 머리·몸통·주먹과 회전.
// - 손이 닿는 순간(pointerdown) 처리하고 click 은 듣지 않는다 — 누름 한 번이 입력 한 번(F-44, C-120). 손가락마다 따로 들어간다.
// - 누르면 즉시 번쩍이고(진동 지원 기기는 진동), 서버 확인(ack)이 오면 '전송됨', 1초 안에 없으면 '전송 실패'(F-42, C-124).
// - 받지 않는 시간·끊긴 동안에는 꺼진 모습이고 누른 것은 버린다(F-41, F-47, D10). 꺼진 동안 누르면 까닭을 알리고, 기록원 직접 입력
//   중이면 패드 위에 크게 보인다(C-162). 다시 붙으면 확인 못 받은 입력 가운데
//   누른 지 1초가 안 된 것만 같은 번호로 다시 보낸다(서버도 1초 넘은 것은 버린다 — J-13).
import { BUTTONS, COLORS, SOLO_NOTICE, buttonForKey, inputOpen, padClosedReason } from '/shared/judge-input.js';
import { clientNow } from './conn.js';
import { el, replace } from './dom.js';

const ACK_TIMEOUT_MS = 1_000;
const RESEND_WITHIN_MS = 1_000;
const FLASH_MS = 180;
const NOTE_MS = 1_500;
const VIBRATE_MS = 30;
const LABEL = Object.freeze({ head: '머리', body: '몸통', punch: '주먹', turn: '회전' });
const COLOR_LABEL = Object.freeze({ chung: '청', hong: '홍' });
const REJECTED = Object.freeze({
  late: '늦게 도착해 반영되지 않았습니다.',
  closed: '입력 시간이 아니어서 반영되지 않았습니다.',
  no_seat: '자리가 없습니다. 자리를 다시 고르세요.',
  invalid_seat: '이 경기에 쓰지 않는 자리입니다 — 자리를 다시 고르세요.',
  rate_limited: '너무 빨리 눌렀습니다.',
});

let counter = 0;
const newPressId = () => `p${Date.now().toString(36)}${(counter += 1).toString(36)}`;

/**
 * @param {{ send: (msg: object) => boolean, keys: () => Record<string,string>, flipped: () => boolean, capturing: () => boolean }} deps
 */
export function createPad({ send, keys, flipped, capturing }) {
  const pending = new Map();         // id → { msg, timer }
  const buttons = new Map();         // 'color:button' → element
  let view = null;
  let meta = null;
  let online = false;
  let closeTimer = null;

  const note = el('p', { className: 'pad-note', attrs: { role: 'status' } });
  const failure = el('div', { className: 'pad-failure', attrs: { role: 'alert' } });
  failure.hidden = true;
  const banner = el('div', { className: 'pad-banner', attrs: { role: 'status' } });   // 기록원 직접 입력 중(C-162)
  banner.hidden = true;
  const root = el('div', { className: 'pad' });

  const isOpen = () => online && view !== null && meta !== null && inputOpen(view.input, meta, clientNow());

  function showNote(text, tone = '') {
    note.textContent = text;
    note.className = `pad-note ${tone}`;
    clearTimeout(showNote.timer);
    showNote.timer = setTimeout(() => { note.textContent = ''; note.className = 'pad-note'; }, NOTE_MS);
  }

  function showFailure(text) {
    failure.textContent = text;
    failure.hidden = false;
    clearTimeout(showFailure.timer);
    showFailure.timer = setTimeout(() => { failure.hidden = true; }, NOTE_MS * 2);
  }

  function flash(node, cls) {
    node.classList.add(cls);
    setTimeout(() => node.classList.remove(cls), FLASH_MS);
  }

  function press(color, button) {
    const node = buttons.get(`${color}:${button}`);
    if (!isOpen()) {                                         // 받지 않는 시간 — 보내지 않고 까닭을 알린다(D10, C-162)
      flash(node, 'refused');
      if (online) showNote(padClosedReason(view), 'bad');     // 끊긴 동안은 화면 전체의 끊김 경고가 까닭이다
      return;
    }
    const msg = { type: 'press', id: newPressId(), color, button, clientAt: Date.now() };
    flash(node, 'hit');
    navigator.vibrate?.(VIBRATE_MS);
    if (!send(msg)) { showFailure('전송 실패 — 연결을 확인하세요.'); return; }
    pending.set(msg.id, { msg, timer: ackTimer(msg.id) });
  }

  /** 확인(ack)을 기다리는 시간 — 넘으면 실패로 알린다. 다시 보낼 때도 새로 건다. */
  function ackTimer(id) {
    return setTimeout(() => { pending.delete(id); showFailure('전송 실패 — 응답이 없습니다. 연결을 확인하세요.'); }, ACK_TIMEOUT_MS);
  }

  function buttonFor(color, button) {
    const node = el('button', {
      className: `pad-btn ${button}`, text: LABEL[button], attrs: { type: 'button', 'aria-label': `${COLOR_LABEL[color]} ${LABEL[button]}` },
    });
    node.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (e.pointerType === 'mouse' && e.button !== 0) return;   // 마우스 오른쪽·가운데 단추는 입력이 아니다
      press(color, button);
    });
    node.addEventListener('contextmenu', (e) => e.preventDefault());
    buttons.set(`${color}:${button}`, node);
    return node;
  }

  /** 한 색의 버튼 묶음. 회전은 화면 바깥쪽(왼쪽 묶음은 왼쪽 끝, 오른쪽 묶음은 오른쪽 끝 — F-40 배치). */
  function side(color, position) {
    const parts = el('div', { className: 'parts' }, BUTTONS.filter((b) => b !== 'turn').map((b) => buttonFor(color, b)));
    const turn = buttonFor(color, 'turn');
    const body = position === 'left' ? [turn, parts] : [parts, turn];
    return el('section', { className: `side ${color} ${position}` }, [el('h2', { text: COLOR_LABEL[color] }), el('div', { className: 'side-body' }, body)]);
  }

  function render() {
    const order = flipped() ? [...COLORS].reverse() : COLORS;     // 좌우를 바꿔도 색과 글자가 함께 옮겨 간다(C-126)
    buttons.clear();
    replace(root, el('div', { className: 'sides' }, order.map((color, i) => side(color, i === 0 ? 'left' : 'right'))), note, failure, banner);
    refresh();
  }

  /** 받는 시간인지 다시 보고 모습을 바꾼다. 유예가 끝나는 때에 맞춰 한 번 더 본다. */
  function refresh() {
    root.classList.toggle('closed', !isOpen());
    const solo = view?.solo === true;
    if (banner.hidden === solo) { banner.textContent = solo ? SOLO_NOTICE : ''; banner.hidden = !solo; }
    clearTimeout(closeTimer);
    const until = view?.input?.until;
    if (isOpen() && until !== null && until !== undefined) {
      closeTimer = setTimeout(refresh, Math.max(0, until - (meta.at + (clientNow() - meta.receivedAt))) + 1);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || capturing() || !root.isConnected) return;
    const hit = buttonForKey(keys(), e.code);
    if (!hit) return;
    e.preventDefault();
    press(hit.color, hit.button);
  });

  return {
    root,
    render,
    update(nextView, nextMeta) { view = nextView; meta = nextMeta; refresh(); },
    setOnline(value) { online = value; refresh(); },
    /** 서버 확인(F-42). */
    onAck(msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) showNote('전송됨 ✓', 'ok');
      else showFailure(REJECTED[msg.error?.code] ?? '반영되지 않았습니다.');
    },
    /** 서버가 누름을 버렸다는 알림(late·closed). */
    onNotify(msg) { if (REJECTED[msg.reason]) showNote(REJECTED[msg.reason], 'bad'); },
    /** 다시 붙은 뒤 — 확인 못 받은 입력 가운데 1초가 안 된 것만 같은 번호로 다시 보낸다. */
    resend() {
      for (const [id, entry] of pending) {
        clearTimeout(entry.timer);
        if (Date.now() - entry.msg.clientAt < RESEND_WITHIN_MS && send(entry.msg)) pending.set(id, { msg: entry.msg, timer: ackTimer(id) });
        else pending.delete(id);
      }
    },
  };
}
