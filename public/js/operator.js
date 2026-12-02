// 운영자 콘솔(PRD F-11, F-50~F-63). 코트 주소 → 운영자 PIN → 콘솔. 예비 기기를 함께 열어도 된다(D12, F-62).
// 서버가 계산한 보기를 그리고 명령만 보낸다(D11). 단축키만으로 한 라운드를 진행할 수 있다(C-110):
//   Space 시작·정지 · Q 청 감점 · P 홍 감점 · Ctrl/⌘+Z 되돌리기 · Enter 제시된 라운드 승자 확정
import { boardAlertKeys, boardAlerts, hasNewKey, mergeBoards } from '/shared/board-alerts.js';
import { CLOCK_REPLY_MS, expireClock, nextClockCommand, settleClock, settleOnView } from '/shared/clock-toggle.js';
import { clockAt, undecidedNotice } from '/shared/display.js';
import { clockLabel } from '/shared/timer.js';
import { CLOSE, clientNow, connect } from './conn.js';
import { $, announce, button, el, replace } from './dom.js';
import { showJoin as showJoinFlow } from './join-flow.js';
import { adjustDialog, laptopDialog, matchInfoDialog, resultDialog, settingsDialog, soloDialog } from './operator-dialogs.js';
import { boardsPanel, diagPanel, eventList, queuePanel, roundsTable, seatsPanel } from './operator-lists.js';
import { clockPanel, phasePanel, scorePanel } from './operator-panels.js';
import { forgetToken, loadToken } from './tokens.js';

const courtCode = decodeURIComponent(location.pathname.split('/')[2] ?? '');
const app = $('app');
const TICK_MS = 100;
const LIGHT_REFRESH_MS = 250;
const TOAST_MS = 4_000;
const LAST_SECONDS_MS = 10_000;
const BEEP = Object.freeze({ hz: 880, seconds: 0.25 });
const REASONS = Object.freeze(['주심 정정', '오입력', '기타']);
const CORRECTION_TYPES = new Set(['quick', 'cancel', 'accept']);   // 정정 사유를 싣는 명령
const CONN = Object.freeze({ open: '연결 정상', connecting: '연결 중', down: '연결 끊김', final: '연결 끊김' });

const state = {
  token: loadToken('operator', courtCode), view: null, meta: null, events: [], matchId: null, status: 'connecting',
  lights: {}, tests: {}, toast: '', toastTone: '', reason: REASONS[0], penaltyRound: 'auto', alertKeys: [],
  seenBoards: {},   // 이번 세션에 본 전광판(id → 마지막 항목) — 사라지면 끊김으로 알린다(C-130)
  diagOpen: false,  // 진단 패널을 펼쳤는지(다시 그려도 그대로)
  queueOpen: false, // 대기 목록의 '나머지 N경기'를 펼쳤는지(다시 그려도 그대로)
  clockPending: null, // 응답을 기다리는, 마지막으로 보낸 시계 명령 { type, id } — 다음 시작·정지 키의 기준(C-160)
};
const boardsNow = () => mergeBoards(state.view?.boards ?? [], state.seenBoards);
let conn = null;
let cmdCounter = 0;

function toast(text, tone = 'bad') {
  state.toast = text;
  announce(text);
  state.toastTone = tone;
  render();
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { state.toast = ''; render(); }, TOAST_MS);
}

/** 명령 보내기 — 결과를 지정한 명령에 고유 번호를 붙인다(같은 번호는 서버가 한 번만 — S-03, C-53). 보냈으면 그 번호, 못 보냈으면 null. */
function act(command) {
  const id = `c${Date.now().toString(36)}${(cmdCounter += 1).toString(36)}`;
  const sent = Boolean(conn?.send({ type: 'cmd', id, command }));
  if (!sent) toast('보내지 못했습니다 — 연결을 확인하세요.');
  // 정정 사유(F-54)는 보낸 정정에 한 번 쓰면 기본값(주심 정정)으로 — 고른 채 남아 다음 정정·다음 경기에 잘못 붙지 않게(C-166)
  if (sent && CORRECTION_TYPES.has(command.type)) state.reason = REASONS[0];
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur(); // Space 가 버튼을 다시 누르지 않게
  return sent ? id : null;
}

let clockTimer = null;
function setClockPending(pending) {
  clearTimeout(clockTimer);
  state.clockPending = pending;
}

/**
 * 시작·정지 한 키(F-52, C-160) — 이 기기가 마지막으로 보낸 시계 명령의 반대를 보낸다(상태가 늦게 와도 정지로 누른 키가 다시 시작이 되지 않게).
 * 응답(ack)이 올 때까지 기다리는 명령으로 두고, 5초 안에 오지 않으면 풀고 — 받은 상태가 보낸 명령과 다르면 — 알린다.
 */
function toggleClock() {
  const v = state.view;
  if (!v) return;
  const type = nextClockCommand(v.running, state.clockPending);
  const id = act({ type });
  if (!id) return;
  setClockPending({ type, id });
  clockTimer = setTimeout(() => {
    const notice = expireClock(state.clockPending, state.view?.running === true);
    setClockPending(null);
    if (notice) toast(notice); else render();
  }, CLOCK_REPLY_MS);
  render();
}

/** 시계 기다림의 새 값을 적용한다. 바뀌었으면 다시 그리고(알릴 글이 있으면 알림으로) true. */
function applyClockSettle({ pending, notice }) {
  if (pending === state.clockPending) return false;
  if (pending) state.clockPending = pending;   // 응답은 왔고 그 순번의 상태를 기다린다 — 5초 타이머는 그대로 둔다
  else setClockPending(null);
  if (notice) toast(notice, 'warn'); else render();
  return true;
}

/** 시계 명령의 응답 — 마지막으로 보낸 것이면 기다림을 풀고, 응답 뒤 시계가 보낸 명령과 다르면 알린다(거절 까닭은 onMessage 가 알린다). */
function onClockAck(msg) {
  applyClockSettle(settleClock(state.clockPending, msg, state.view?.running === true, state.meta?.seq ?? -Infinity));
}

// 처리되지 못한 메시지를 서버가 알린다(빈도 제한은 그 메시지의 번호를 싣는다). 'unauthorized' 는 곧 연결이 닫혀 PIN 화면으로 가므로 알리지 않는다.
const SOCKET_ERRORS = Object.freeze({
  rate_limited: '너무 빨리 눌렀습니다 — 잠시 뒤 다시 누르세요.',
  server_error: '일시적인 오류가 발생했습니다 — 다시 누르세요.',
});
function onSocketError(msg) {
  if (msg.id) onClockAck({ id: msg.id, ok: false });   // 번호가 있으면 그 명령은 처리되지 않았다 — 시계 명령이면 다음 키는 받은 상태를 따른다
  if (msg.code === 'unauthorized') return undefined;
  return toast(SOCKET_ERRORS[msg.code] ?? '처리하지 못했습니다.');
}

let audio = null;
function beep() {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator();
    osc.frequency.value = BEEP.hz;
    osc.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + BEEP.seconds);
  } catch { /* 소리를 낼 수 없는 브라우저 — 화면 경고는 그대로 보인다 */ }
}

/**
 * 화면 위쪽 경고(F-63, S-26, C-130) — 부심 연결이 정족수 미만, 내 연결 불안정, 전광판 끊김·소리 꺼짐.
 * 새 경고 항목이 생길 때만 소리로도 알린다(문구 속 숫자가 바뀌거나 경고가 줄어들 때는 울리지 않는다).
 */
function alerts(view) {
  const list = [];
  const keys = [];
  const matchLoaded = Boolean(view?.match);
  if (state.status !== 'open') {
    list.push('기록원 기기의 연결이 끊겼습니다 — 조작이 잠겼습니다. 경기 시계는 계속 갑니다.');
    keys.push('operator-down');
  } else {   // 내 연결이 끊긴 동안의 전광판 상태는 믿을 수 없다
    const boards = boardsNow();
    list.push(...boardAlerts(boards, matchLoaded));
    keys.push(...boardAlertKeys(boards, matchLoaded));
  }
  const undecided = view?.phase === 'final' ? '' : undecidedNotice(view?.match);   // C-167
  if (undecided) {
    list.push(`${undecided} 시작 전이면 [경기 정보]에서 이름을 넣을 수 있습니다.`);
    keys.push('undecided');
  }
  const s = view?.settings;
  if (matchLoaded && s && !s.solo) {
    const connected = Object.entries(view.seats ?? {}).filter(([n, seat]) => Number(n) <= s.judges && seat.connected).length;
    if (connected < s.quorum) {
      list.push(`부심 연결이 득점 인정 인원보다 적습니다(${connected}/${s.quorum}) — 시계를 시작할 수 없습니다. 부심 수를 줄이거나 기록원 직접 입력으로 바꾸세요.`);
      keys.push('quorum');
    }
  }
  if (hasNewKey(state.alertKeys, keys)) beep();
  state.alertKeys = keys;
  return list.map((text) => el('p', { className: 'alert-band', text, attrs: { role: 'alert' } }));
}

const BOARD_WINDOW = 'tkd-board';
let boardWindow = null;

/** 노트북에 이어진 다른 화면(TV)의 자리 — 창 관리 권한이 없거나 화면이 하나면 null. */
async function otherScreen() {
  try {
    if (!('getScreenDetails' in window)) return null;
    const details = await window.getScreenDetails();
    const other = details.screens.find((s) => s !== details.currentScreen);
    return other ? { left: other.availLeft, top: other.availTop, width: other.availWidth, height: other.availHeight } : null;
  } catch {
    return null;   // 권한을 거절했거나 지원하지 않는 브라우저 — 창을 끌어 옮기게 한다
  }
}

/**
 * TV 전광판 창(F-67) — 기록원 권한 전광판 주소를 새 창으로 연다. 창은 누른 순간 먼저 열고(팝업 막힘 방지), 다른 화면을 찾으면 그리로 옮겨 채운다.
 */
async function openBoardWindow() {
  const path = `/op/${encodeURIComponent(courtCode)}/board`;
  boardWindow = boardWindow && !boardWindow.closed ? boardWindow : window.open('', BOARD_WINDOW, 'popup,width=1280,height=720');
  if (boardWindow && boardWindow.location.pathname === path) { boardWindow.focus(); return; }   // 이미 떠 있는 TV 창(기록원 화면을 새로 고쳐도) — 다시 불러 [시작]을 또 누르게 하지 않는다
  if (boardWindow) boardWindow.location.replace(path);
  if (!boardWindow) { toast('전광판 창이 막혔습니다 — 브라우저 주소창의 팝업 허용을 켜고 [TV 전광판 창 열기]를 누르세요.'); return; }
  const place = await otherScreen();
  if (!place || boardWindow.closed) { toast('전광판 창을 TV 화면으로 끌어 옮긴 뒤 [시작]을 누르세요.', 'warn'); return; }
  boardWindow.moveTo(place.left, place.top);
  boardWindow.resizeTo(place.width, place.height);
}

/** 노트북 한 대 운영 켜고 끄기(F-67). 켜면 불러온 경기도 (시계가 멈춰 있으면) 기록원 직접 입력으로 바꾸고 TV 전광판 창을 연다. */
function toggleLaptop(view) {
  const on = view?.oneDevice === true;
  laptopDialog({
    on,
    onYes: () => {
      act({ type: 'one-device', on: !on });
      if (on) return;
      if (view.match && !view.running && !view.settings?.solo) act({ type: 'settings', solo: true });
      openBoardWindow();
    },
  });
}

/** 기록원 직접 입력(F-59) — 켜고 끄는 단추(aria-pressed). 누르면 한 번 더 묻는다. 부심 설정과 같이 시계가 멈춘 동안에만. */
/** 머리 줄의 켜고 끄는 단추 — 스위치 모양, 상태는 aria-pressed. */
function toggleButton(label, on, onClick, disabled) {
  const node = button(label, onClick, { className: `toggle${on ? ' on' : ''}`, disabled });
  node.setAttribute('aria-pressed', String(on));
  node.prepend(el('span', { className: 'switch', attrs: { 'aria-hidden': 'true' } }));
  return node;
}

function soloToggle(view) {
  const on = Boolean(view?.settings?.solo);
  return toggleButton('기록원 직접 입력', on, () => soloDialog({ on, act }), !view?.match || view.running);
}

/** 노트북 한 대 운영(F-67) — 켜면 기록원 직접 입력도 함께 켜지므로 같은 때(시계가 멈춘 동안)에만 바꾼다. 경기를 불러오기 전에도 켤 수 있다. */
function laptopToggle(view) {
  return toggleButton('노트북 한 대 운영', view?.oneDevice === true, () => toggleLaptop(view), !view || view.running);
}

function header(view) {
  const m = view?.match;
  return el('header', { className: 'top-bar' }, [
    el('strong', { text: view?.court?.name ?? '' }),
    el('span', { className: 'match', text: m ? `제${m.number}경기 ${m.division || ''}` : '불러온 경기 없음' }),
    el('a', { text: '사용 안내', className: 'guide', attrs: { href: '/manual/#operator', target: '_blank', rel: 'noopener' } }),
    el('span', { className: `conn ${state.status}`, text: CONN[state.status] ?? '' }),
    // 불러왔지만 시작하지 않은 경기(준비·이벤트 없음)만 고칠 수 있다 — 서버도 확인한다(F-50, C-76)
    button('경기 정보', () => matchInfoDialog({ match: m, presets: view.presets ?? [], act }), {
      disabled: !m || view.phase !== 'ready' || state.events.length > 0,
    }),
    laptopToggle(view),
    soloToggle(view),
    button('부심 설정', () => settingsDialog({ settings: view.settings, act }), { disabled: !view?.match || view.running }),
    button('이 기기에서 나가기', leave, { className: 'danger' }),
  ]);
}

/** 배지 묶음(라디오) — 한 번 누름으로 바뀌고 지금 값이 늘 보인다. 고른 뒤 초점을 풀어 Space 가 바로 시계로 가게 한다(C-110). */
function chipGroup({ label, name, options, value, onChange }) {
  const chips = options.map(([v, text]) => {
    const input = el('input', { attrs: { type: 'radio', name, value: v } });
    input.checked = v === value;
    input.addEventListener('change', () => { onChange(v); input.blur(); });
    return el('label', { className: 'chip' }, [input, el('span', { text })]);
  });
  return el('div', { className: 'choice-group', attrs: { role: 'radiogroup', 'aria-label': label } }, [el('span', { className: 'group-label', text: label }), ...chips]);
}

/** 정정 사유(F-54 — 보낸 정정에 한 번 쓰면 기본값으로, act 가 돌린다)와, 휴식 중에만 보이는 감점의 라운드(R-24). */
function correctionBar(view) {
  const parts = [chipGroup({ label: '정정 사유', name: 'reason', options: REASONS.map((r) => [r, r]), value: state.reason, onChange: (v) => { state.reason = v; } })];
  if (view.phase === 'rest') {
    parts.push(chipGroup({
      label: '휴식 중 감점', name: 'penalty-round', value: state.penaltyRound, onChange: (v) => { state.penaltyRound = v; },
      options: [['auto', '자동(5초 기준)'], ['prev', `직전 ${view.round}라운드`], ['next', `다음 ${view.round + 1}라운드`]],
    }));
  }
  return el('div', { className: 'correction-bar' }, parts);
}

/**
 * 경기 불러오기(F-50). 확정한 경기가 있으면 한 번 더 묻는다 — 불러오면 앞 경기 확정을 더는 되돌릴 수 없다(N-52, C-104).
 * 선수가 정해지지 않은 경기도 묻는다(C-167 — 앞 경기 결과를 기다리는 대진 칸을 잘못 불러오지 않게). 물을 것은 한 창에 모은다.
 */
function loadMatch(view, match) {
  const asks = [
    undecidedNotice(match),
    view.phase === 'final' ? `불러오면 제${view.match?.number ?? ''}경기의 확정을 더는 되돌릴 수 없습니다.` : '',
  ].filter(Boolean);
  if (asks.length && !window.confirm(`${asks.join('\n')}\n제${match.number}경기를 불러올까요?`)) return;
  act({ type: 'load', matchId: match.id });
}

// 칸 안에서만 스크롤하므로(operator.css) 다시 그릴 때 각 칸의 스크롤 자리를 지킨다 — 전광판·오래된 기록을 보던 중에 보기가 와도 튀지 않게.
// 경기 기록은 새것이 위에 붙으므로 아래쪽에서 잰 거리를 지킨다 — 보던 줄이 한 줄 밀려 옆 줄을 취소하지 않게(맨 위를 보고 있었으면 그대로 맨 위).
const SCROLLERS = Object.freeze(['.col-left', '.col-mid', '.col-right', '.events']);
function keepingScroll(draw) {
  const saved = SCROLLERS.map((sel) => {
    const node = app.querySelector(sel);
    return [sel, node?.scrollTop ?? 0, node ? node.scrollHeight - node.scrollTop : 0];
  });
  draw();
  for (const [sel, top, fromBottom] of saved) {
    const node = app.querySelector(sel);
    if (node && top) node.scrollTop = sel === '.events' ? node.scrollHeight - fromBottom : top;
  }
}

/** 자리 비우기(F-60) — 확인을 받는다(C-165). 그 기기는 자리 화면에서 까닭을 본다. */
function freeSeat(seat) {
  if (!window.confirm(`부심 ${seat} 자리를 비울까요? 그 기기는 자리 화면으로 돌아가고, 다른 기기가 이 자리를 고를 수 있습니다.`)) return;
  act({ type: 'free-seat', seat });
}
const seatsSection = (view) => seatsPanel({ view, events: state.events, lights: state.lights, tests: state.tests, now: Date.now(), onFree: freeSeat });

function render() {
  const view = state.view;
  if (!view) { replace(app, el('p', { className: 'loading', text: '연결하고 있습니다.' })); return; }
  const common = { view, act, events: state.events, reason: () => state.reason, penaltyRound: () => state.penaltyRound };
  const openResult = () => resultDialog({ act });
  const openAdjust = () => adjustDialog({ currentMs: clockAt({ ms: view.remainingMs, running: view.running, receivedAt: state.meta.receivedAt }, clientNow()) ?? 0, act });
  keepingScroll(() => replace(app,
    header(view), ...alerts(view),
    ...(state.toast ? [el('p', { className: `toast ${state.toastTone}`, text: state.toast, attrs: { role: 'status' } })] : []),
    el('main', { className: `console ${state.status === 'open' ? '' : 'locked'}` }, [
      el('div', { className: 'col-left' }, [
        clockPanel({ view, act, openAdjust, clockPending: state.clockPending, onToggleClock: toggleClock }), phasePanel({ view, act, openResult }), roundsTable(view),
      ]),
      el('div', { className: 'col-mid' }, [
        correctionBar(view),
        el('div', { className: 'scores' }, [scorePanel({ ...common, color: 'chung' }), scorePanel({ ...common, color: 'hong' })]),
        eventList({
          number: view.match?.number ?? '', events: state.events, editable: Boolean(view.match),
          onCancel: (eventId, part) => act({ type: 'cancel', eventId, ...(part ? { part } : {}), reason: state.reason }),
          onAccept: (eventId) => act({ type: 'accept', eventId, reason: state.reason }),
        }),
      ]),
      el('div', { className: 'col-right' }, [
        el('div', { attrs: { id: 'seats-slot' } }, [seatsSection(view)]),
        queuePanel({
          view, onLoad: (m) => loadMatch(view, m),
          onEdit: (m) => matchInfoDialog({ match: m, presets: view.presets ?? [], act }),
          onExtra: () => matchInfoDialog({ presets: view.presets ?? [], act }),
          moreOpen: state.queueOpen, onToggleMore: (open) => { state.queueOpen = open; },
        }),
        boardsPanel({
          boards: boardsNow(), oneDevice: view.oneDevice === true, onOpenBoard: () => openBoardWindow(),
          bracketShow: view.bracketShow !== false, hasBracket: view.hasBracket === true, onBracket: (on) => act({ type: 'board-bracket', on }),
          onFlip: (b) => act({ type: 'board-flip', board: b.id, flipped: !b.flipped }),
          onBuzz: (b) => act({ type: 'board-buzz', board: b.id }),
          onForget: (b) => { state.seenBoards = Object.fromEntries(Object.entries(state.seenBoards).filter(([id]) => id !== b.id)); render(); },
        }),
        diagPanel({ diag: view.diag, open: state.diagOpen, onToggle: (open) => { state.diagOpen = open; } }),
      ]),
    ])));
  tick();
}

/** 0.1초마다 시계 글자만 다시 그린다(서버 값 − 받은 뒤 흐른 시간). */
function tick() {
  const v = state.view;
  if (!v || !state.meta) return;
  const clocks = {
    round: { ms: v.remainingMs, running: v.running }, rest: { ms: v.restMs, running: v.phase === 'rest' }, kyeshi: { ms: v.kyeshiMs, running: v.kyeshiRunning },
  };
  for (const node of app.querySelectorAll('[data-clock]')) {
    const ms = clockAt({ ...clocks[node.dataset.clock], receivedAt: state.meta.receivedAt }, clientNow());
    node.textContent = ms === null ? '' : clockLabel(ms);
    node.classList.toggle('last-seconds', node.dataset.clock === 'round' && v.running && ms <= LAST_SECONDS_MS);
  }
}
setInterval(tick, TICK_MS);
setInterval(() => {
  const slot = document.getElementById('seats-slot');
  const now = Date.now();
  const lit = [...Object.values(state.lights), ...Object.values(state.tests)].some((x) => now - x.at < 6_000);
  if (slot && state.view && lit) replace(slot, seatsSection(state.view));
}, LIGHT_REFRESH_MS);

function onView(view, meta) {
  const msgEvents = meta.msg.events ?? [];
  if (meta.full) state.events = msgEvents;
  else if (view.id !== state.matchId) {                                // 새 경기를 불러왔다 — 앞 경기에서 고른 사유도 기본값으로(C-166)
    state.events = msgEvents;
    state.reason = REASONS[0];
  }
  else if (msgEvents.length) state.events = [...state.events, ...msgEvents];
  state.matchId = view.id ?? null;
  state.seenBoards = { ...state.seenBoards, ...Object.fromEntries((view.boards ?? []).map((b) => [b.id, b])) };
  state.view = view;
  state.meta = meta;
  if (!applyClockSettle(settleOnView(state.clockPending, meta.seq, view.running === true))) render();
}

function onMessage(msg) {
  const now = Date.now();
  if (msg.type === 'ack') onClockAck(msg);
  if (msg.type === 'ack' && !msg.ok && !msg.duplicate) return toast(msg.error?.message ?? '처리하지 못했습니다.');
  if (msg.type === 'error') return onSocketError(msg);
  if (msg.type === 'pressed') { state.lights = { ...state.lights, [msg.seat]: { color: msg.color, button: msg.button, at: now } }; return undefined; }
  if (msg.type === 'test') { state.tests = { ...state.tests, [msg.seat]: { button: msg.button, at: now } }; return undefined; }
  return undefined;
}

function onStatus(status, detail = {}) {
  state.status = status;
  if (status !== 'open') setClockPending(null);   // 끊기면 응답은 오지 않는다 — 다시 붙으면 받은 상태를 따른다
  if (status !== 'final') return render();
  if (detail.code === CLOSE.replaced) return replace(app, el('main', { className: 'narrow' }, [el('h1', { text: '다른 창에서 열렸습니다' })]));
  forgetToken('operator', courtCode);
  state.token = null;
  state.seenBoards = {};   // 새 PIN 으로 다시 들어오면 전광판 목록도 새로(재발급 때 서버가 전광판도 끊을 수 있다)
  state.view = null;       // 낡은 콘솔이 PIN 화면을 덮지 않게(단축키·알림이 render 를 불러도)
  state.meta = null;
  return showJoin('PIN 이 다시 발급됐거나 대회가 끝났습니다. 새 PIN 으로 다시 들어오세요.');
}

// 단축키(C-110) — 입력칸·대화상자에서는 쓰지 않는다. 단추·링크에 초점이 있으면 Enter·Space 는 그 단추를 누른다(키보드 접근).
// 마우스로 누른 단추는 act() 가 초점을 풀어 주므로 Space 가 다시 시계 단축키가 된다.
window.addEventListener('keydown', (e) => {
  const v = state.view;
  if (!v || e.repeat || document.querySelector('dialog[open]') || e.target.closest?.('input, select, textarea')) return;
  if ((e.code === 'Enter' || e.code === 'Space') && e.target.closest?.('button, a')) return;
  const key = (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' ? 'undo' : e.code;
  const canConfirm = v.phase === 'round-end' && v.suggestion?.outcome === 'winner';
  const actions = {
    Space: toggleClock,
    KeyQ: () => act({ type: 'penalty', color: 'chung' }),
    KeyP: () => act({ type: 'penalty', color: 'hong' }),
    undo: () => act({ type: 'undo' }),
    ...(canConfirm ? { Enter: () => act({ type: 'confirm-round' }) } : {}),   // 할 일이 없으면 Enter 를 삼키지 않는다
  };
  if (!actions[key] || (key !== 'undo' && (e.ctrlKey || e.metaKey || e.altKey))) return;
  e.preventDefault();
  actions[key]();
});

function start() {
  render();
  conn = connect({
    path: `/ws/court/${encodeURIComponent(courtCode)}`,
    hello: () => ({ type: 'hello', token: state.token, clientAt: Date.now() }),
    onView, onMessage, onStatus,
  });
}

function showJoin(notice) {
  return showJoinFlow({
    app, courtCode, role: 'operator', label: '기록원 PIN (숫자 6자리)', notice, onJoined: (token) => { state.token = token; start(); },
  });
}

/** 이 기기에서 나가기 — 기기 토큰을 지우고 PIN 화면으로(예비 기기를 정리할 때). 경기는 서버에 그대로 있다. */
function leave() {
  if (!window.confirm('이 기기에서 나가면 기록원 PIN 을 다시 넣어야 합니다. 나갈까요? (경기는 그대로 이어집니다)')) return;
  forgetToken('operator', courtCode);
  conn?.close();
  location.reload();
}

if (state.token) start();
else showJoin();
