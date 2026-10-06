// 부심 화면(PRD F-10, F-13~F-16, F-40~F-48). 흐름: 코트 확인 → PIN → 자리 → 대기(시험 입력) ↔ 채점.
// 한 번 들어온 기기는 토큰으로 PIN 없이 같은 자리에 돌아온다(F-13). 재발급·대회 종료면 토큰을 지우고 PIN 을 다시 받는다.
import { DEFAULT_KEYS, normalizeKeys, remapKey } from '/shared/judge-input.js';
import { CLOSE, connect } from './conn.js';
import { $, api, el, replace } from './dom.js';
import { createPad } from './judge-pad.js';
import { joinView, seatView, settingsView, statusBar, waitView } from './judge-views.js';
import { forgetToken, loadSetting, loadToken, saveSetting, saveToken } from './tokens.js';

const courtCode = decodeURIComponent(location.pathname.split('/')[2] ?? '');
const app = $('app');
const PIN_RE = /^\d{6}$/;
const SCORING_PHASES = new Set(['ready', 'round', 'round-end', 'rest', 'match-end']);
const SEAT_ERRORS = Object.freeze({
  seat_taken: '다른 기기가 쓰고 있는 자리입니다.',
  seat_reserved: '끊긴 기기를 위해 잠시 지키는 자리입니다. 10초 뒤 다시 고르세요.',
});
const DOWN_VIBRATION = [120, 60, 120];

const state = {
  token: loadToken('judge', courtCode), view: null, meta: null, status: 'connecting',
  seatError: '', testResult: '', settingsOpen: false, capturing: null,
  flipped: loadSetting('judge-flipped', false) === true, keys: normalizeKeys(loadSetting('judge-keys', null)),
};
let conn = null;
let testCounter = 0;
const tests = new Map();   // 시험 입력 id → 보낸 때(performance.now)

const pad = createPad({
  send: (m) => conn?.send(m) ?? false, keys: () => state.keys, flipped: () => state.flipped,
  capturing: () => state.settingsOpen || state.capturing !== null,
});

function screenOf() {
  const v = state.view;
  if (!v) return 'loading';
  if (v.seat === null) return 'seat';
  return v.match && SCORING_PHASES.has(v.phase) ? 'pad' : 'wait';
}

function bodyOf(screen) {
  if (screen === 'pad') return pad.root;
  if (screen === 'seat') {
    return seatView({ seats: state.view.seats, judges: state.view.judges, error: state.seatError, onClaim: (seat) => conn?.send({ type: 'claim', seat }) });
  }
  if (screen === 'wait') return waitView({ view: state.view, testResult: state.testResult, onTest: sendTest });
  return el('p', { className: 'loading', text: '연결하고 있습니다.' });
}

/** 끊김(F-47) — 화면 전체를 경고로 덮고 입력을 받지 않는다. */
const offline = () => el('div', { className: 'offline', attrs: { role: 'alert' } }, [
  el('strong', { text: '연결이 끊겼습니다' }), el('span', { text: '입력을 받지 않습니다. 다시 연결하는 중입니다…' }),
]);

function render() {
  const screen = screenOf();
  const children = [statusBar(state.view, state.status, openSettings), bodyOf(screen)];
  if (state.status !== 'open' && screen !== 'loading') children.push(offline());
  if (state.settingsOpen) children.push(settings());
  replace(app, ...children);
  app.className = `app screen-${screen}`;
}

function settings() {
  return settingsView({
    flipped: state.flipped, keys: state.keys, capturing: state.capturing,
    onFlip: () => { state.flipped = !state.flipped; saveSetting('judge-flipped', state.flipped); pad.render(); render(); },
    onCapture: (slot) => { state.capturing = slot; render(); },
    onReset: () => { state.keys = { ...DEFAULT_KEYS }; saveSetting('judge-keys', state.keys); render(); },
    onLeave: leave,
    onClose: () => { state.settingsOpen = false; state.capturing = null; render(); },
  });
}

function openSettings() { state.settingsOpen = true; render(); }

function leave() {
  if (!window.confirm('이 기기에서 나가면 PIN 을 다시 넣어야 합니다. 나갈까요?')) return;
  forgetToken('judge', courtCode);
  conn?.close();
  location.reload();
}

// 키 다시 지정(F-46) — 고른 버튼에 다음에 누른 키를 준다. Esc 는 취소.
window.addEventListener('keydown', (e) => {
  if (!state.capturing) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.code !== 'Escape') {
    state.keys = remapKey(state.keys, state.capturing, e.code);
    saveSetting('judge-keys', state.keys);
  }
  state.capturing = null;
  render();
}, true);

function sendTest(btn) {
  const id = `t${Date.now().toString(36)}${(testCounter += 1).toString(36)}`;
  tests.set(id, performance.now());
  state.testResult = conn?.send({ type: 'test-press', id, button: btn }) ? '보내는 중…' : '보내지 못했습니다 — 연결을 확인하세요.';
  render();
}

function onView(view, meta) {
  state.view = view;
  state.meta = meta;
  pad.update(view, meta);
  if (meta.full) pad.resend();     // 다시 붙었다 — 확인 못 받은 입력을 같은 번호로(1초 안의 것만)
  render();
}

function onMessage(msg) {
  if (msg.type === 'ack' && msg.test) {
    const sentAt = tests.get(msg.id);
    tests.delete(msg.id);
    state.testResult = sentAt === undefined ? '전송됨' : `전송됨 — 왕복 ${Math.round(performance.now() - sentAt)}ms`;
    return render();
  }
  if (msg.type === 'ack') return pad.onAck(msg);
  if (msg.type === 'notify' && msg.reason !== 'replaced') return pad.onNotify(msg);
  if (msg.type === 'seat') { state.seatError = ''; return undefined; }
  if (msg.type === 'error' && SEAT_ERRORS[msg.code]) { state.seatError = SEAT_ERRORS[msg.code]; render(); }
  return undefined;
}

function onStatus(status, detail = {}) {
  if (status === 'down' && state.status === 'open') navigator.vibrate?.(DOWN_VIBRATION);
  state.status = status;
  pad.setOnline(status === 'open');
  if (status === 'final') return closed(detail.code);
  return render();
}

/** 서버가 닫았다 — 다른 창에서 열림이면 이 창을 멈추고, 재발급·대회 종료·권한 없음이면 PIN 을 다시 받는다. */
function closed(code) {
  if (code === CLOSE.replaced) {
    replace(app, el('main', { className: 'narrow' }, [
      el('h1', { text: '다른 창에서 열렸습니다' }), el('p', { text: '이 창은 입력을 받지 않습니다. 나중에 연 창을 쓰세요.' }),
    ]));
    return;
  }
  forgetToken('judge', courtCode);
  state.token = null;
  state.view = null;
  showJoin('PIN 이 다시 발급됐거나 대회가 끝났습니다. 새 PIN 으로 다시 참여하세요.');
}

function start() {
  pad.render();
  render();
  conn = connect({
    path: `/ws/court/${encodeURIComponent(courtCode)}`,
    hello: () => ({ type: 'hello', token: state.token, clientAt: Date.now() }),
    onView, onMessage, onStatus,
  });
}

async function join(pin) {
  if (!PIN_RE.test(pin)) throw new Error('PIN 은 숫자 6자리입니다.');
  try {
    const r = await api('POST', '/api/join', { code: courtCode, role: 'judge', pin });
    state.token = r.token;
    saveToken('judge', courtCode, r.token);
    start();
  } catch (err) {
    throw new Error(err.message ?? '참여하지 못했습니다.');
  }
}

async function showJoin(notice) {
  try {
    const court = await api('GET', `/api/court/${encodeURIComponent(courtCode)}`);
    replace(app, joinView({ court, notice, onSubmit: join }));
  } catch (err) {
    replace(app, el('main', { className: 'narrow' }, [
      el('h1', { text: err.status === 404 ? '코트를 찾을 수 없습니다' : '코트를 확인하지 못했습니다' }),
      el('p', { text: err.status === 404 ? '코트 코드를 확인하거나 대회 관리자에게 물어보세요.' : err.message }),
      el('a', { text: '처음으로', attrs: { href: '/' } }),
    ]));
  }
}

// 오조작 방지(F-44) — 화면 꺼짐 방지, 확대·뒤로가기 막기(당겨서 새로고침·스크롤은 CSS 의 touch-action·overscroll-behavior 가 막는다).
let wake = null;
async function keepAwake() {
  if (wake || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try {
    wake = await navigator.wakeLock.request('screen');
    wake.addEventListener('release', () => { wake = null; });
  } catch { wake = null; /* 지원하지 않거나 거부 — 다음 터치 때 다시 청한다 */ }
}
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('pointerdown', keepAwake);
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
history.pushState(null, '', location.href);
window.addEventListener('popstate', () => history.pushState(null, '', location.href));

if (state.token) start();
else showJoin();
