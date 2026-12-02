// 전광판(PRD F-20~F-29, §9.1). 링크의 키로 로그인 없이 바로 표시하고 읽기만 한다(F-12). 점수는 서버가 보낸 값 그대로(D11).
// - 처음 한 번 '시작'으로 소리·전체 화면을 켠다(F-26). 그 밖에는 누를 것이 없다(F-27).
// - 끊기면 마지막 점수를 두고 시계는 받은 상태대로 그린다. 3초 뒤 '연결 끊김', 10초 뒤 시계를 흐리게 한다. 스스로 라운드를 끝내거나 울리지 않는다(§7.4).
// - 다시 붙으면 전체 상태로 맞추고 강조·버저를 몰아서 재생하지 않는다(S-22, C-59).
import { boardName } from '/shared/board-alerts.js';
import { clockAt } from '/shared/display.js';
import { resultName, roundReasonLabel } from '/shared/export.js';
import { clockLabel } from '/shared/timer.js';
import { bracketScreen } from './board-bracket.js';
import { playSound } from './board-sound.js';
import { clientNow, connect } from './conn.js';
import { $, button, el, replace } from './dom.js';
import { loadSetting, loadToken, saveSetting } from './tokens.js';

// 노트북 한 대 운영(F-67) — /op/<코트 코드>/board 는 링크 키 대신 이 노트북의 기록원 토큰으로 코트에 '전광판으로' 붙는다.
const FROM_OPERATOR = /^\/op\/[^/]+\/board$/.test(location.pathname);
const pathPart = decodeURIComponent(location.pathname.split('/')[2] ?? '');   // 링크 키, 또는 코트 코드(기록원 권한)
const app = $('app');
const TICK_MS = 100;
const FLASH_MS = 900;            // 강조는 1초 안에 끝낸다(N-07)
const DOWN_BADGE_MS = 3_000;
const DOWN_DIM_MS = 10_000;
const LAST_SECONDS_MS = 10_000;
const ID_BYTES = 8;
const COLOR = Object.freeze({ chung: '청', hong: '홍' });
const STATE_LABEL = Object.freeze({ ready: '시작 전', round: '정지', 'round-end': '라운드 끝', 'match-end': '경기 끝' });

function boardId() {
  const saved = loadSetting('board-id', null);
  if (typeof saved === 'string' && /^[a-f0-9]{16}$/.test(saved)) return saved;
  const id = [...crypto.getRandomValues(new Uint8Array(ID_BYTES))].map((b) => b.toString(16).padStart(2, '0')).join('');
  saveSetting('board-id', id);
  return id;
}

const state = { id: boardId(), view: null, meta: null, downAt: null, final: false, started: false, flash: {}, testUntil: 0, betweenAt: null };
const NAME = boardName(state.id);   // 운영자 콘솔의 전광판 목록과 같은 이름(서버에는 `b-${id}`로 알린다 — 끝 4자는 같다)
const TEST_BADGE_MS = 3_000;
const ALTERNATE_MS = 10_000;   // 경기 사이 안내 화면 ↔ 대진표(C-146)
let conn = null;

const hello = () => ({ type: 'board', id: `b-${state.id}`, sound: state.started });
const firstMessages = () => (FROM_OPERATOR
  ? [{ type: 'hello', token: loadToken('operator', pathPart) ?? '', clientAt: Date.now(), as: 'board' }, hello()]
  : hello());
const FINAL_TEXT = FROM_OPERATOR
  ? '기록원 PIN 이 다시 발급됐거나 이 노트북이 기록원에서 나갔습니다 — 기록원 화면에서 전광판 창을 다시 여세요'
  : '전광판 주소가 다시 발급됐거나 대회가 끝났습니다';

/** 득점·감점·정정이 오르내린 순간을 그 색 영역에 잠깐 보인다(F-21). 다시 붙은 전체 상태에서는 하지 않는다. */
function noteChanges(prev, next) {
  if (!prev || !next || prev.id !== next.id || prev.round !== next.round) return;
  for (const color of ['chung', 'hong']) {
    const delta = (next[color]?.score ?? 0) - (prev[color]?.score ?? 0);
    const penalty = (next[color]?.penalties ?? 0) - (prev[color]?.penalties ?? 0);
    const text = penalty > 0 ? '감점' : delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '';
    if (text) state.flash = { ...state.flash, [color]: { text, until: Date.now() + FLASH_MS } };
  }
  setTimeout(render, FLASH_MS + 10);
}

function side(view, color) {
  const who = view.match?.[color] ?? {};
  const s = view[color] ?? { score: 0, penalties: 0, wins: 0 };
  const flash = state.flash[color] && state.flash[color].until > Date.now() ? state.flash[color].text : '';
  return el('section', { className: `side ${color} ${flash ? 'flash' : ''}` }, [
    el('div', { className: 'who' }, [el('span', { className: 'tag', text: COLOR[color] }), el('span', { className: 'name', text: who.name || '' })]),
    el('div', { className: 'team', text: who.team || '' }),
    el('div', { className: 'score num', text: String(s.score) }),
    el('div', { className: 'foot num' }, [el('span', { text: `감점 ${s.penalties}` }), el('span', { text: `라운드 승 ${s.wins}` })]),
    ...(flash ? [el('div', { className: 'flash-text', text: flash })] : []),
  ]);
}

function centre(view) {
  const kyeshi = view.kyeshiMs !== null && view.kyeshiMs !== undefined;
  const label = view.running ? '' : kyeshi ? '계시' : STATE_LABEL[view.phase] ?? '';
  return el('section', { className: 'centre' }, [
    el('div', { className: 'number', text: view.match ? `제${view.match.number}경기` : '' }),
    el('div', { className: `clock num ${view.running ? 'running' : 'stopped'}`, attrs: { 'data-clock': 'round' } }),
    ...(kyeshi ? [el('div', { className: 'kyeshi num', attrs: { 'data-clock': 'kyeshi' } })] : []),
    el('div', { className: 'round', text: view.round ? `${view.round}라운드` : '' }),
    el('div', { className: `state ${view.running ? 'running' : 'stopped'}`, text: label }),
  ]);
}

function roundsTable(view, order) {
  const confirmed = new Map((view.rounds ?? []).map((r) => [r.round, r]));
  return el('table', { className: 'rounds' }, (view.tallies ?? []).map((t) => {
    const r = confirmed.get(t.round);
    return el('tr', {}, [
      el('th', { text: `${t.round}R` }), ...order.map((color) => el('td', { className: `num ${color}`, text: String(t[color].score) })),
      el('td', { text: r ? `${r.winner ? `${COLOR[r.winner]} 승` : '승자 없음'} · ${roundReasonLabel(r.reason)}` : '' }),
    ]);
  }));
}

/** 휴식 화면(F-22) — 휴식 카운트다운, 방금 끝난 라운드 결과, 라운드별 결과. */
const restScreen = (view, order) => el('section', { className: 'overlay rest' }, [
  el('div', { className: 'title', text: '휴식' }), el('div', { className: 'clock num', attrs: { 'data-clock': 'rest' } }), roundsTable(view, order),
]);

/** 종료 화면(F-23) — 승자(없으면 그 사실), 결과 유형, 라운드별 점수. 다음 경기를 불러올 때까지. */
function finalScreen(view, order) {
  const r = view.result ?? {};
  const winner = r.winner ? `${COLOR[r.winner]} ${view.match?.[r.winner]?.name || ''} 승` : '승자 없음';
  return el('section', { className: `overlay final ${r.winner ?? 'none'}` }, [
    el('div', { className: 'title', text: winner }), el('div', { className: 'type', text: resultName(r.resultType) }), roundsTable(view, order),
  ]);
}

/** 대기 화면(F-24) — 다음 경기, 없으면 대회 이름만. 선수 짝도 이 전광판의 좌우를 따른다(F-26). */
function idleScreen(view, order) {
  const n = view.next;
  return el('section', { className: 'overlay idle' }, n
    ? [el('div', { className: 'title', text: `다음 경기 — 제${n.number}경기` }), el('div', { className: 'type', text: n.division || '' }),
      el('div', { className: 'pair' }, order.map((color) => el('span', { className: color, text: `${COLOR[color]} ${n[color].name || ''}` })))]
    : [el('div', { className: 'title', text: view.court?.tournament ?? '' })]);
}

const startOverlay = () => el('div', { className: 'start' }, [
  button('시작', start, { className: 'start-btn' }), el('p', { text: '눌러서 소리와 전체 화면을 켭니다.' }),
  el('p', { className: 'board-name', text: `${NAME} — 소리를 켜기 전까지 기록원 화면에 경고가 뜹니다.` }),   // C-70
]);

/** 경기 사이(대기·결과 화면) — 대진표를 번갈아 보일 수 있는 때. 경기 중(준비·진행·휴식)에는 점수·시계만. */
const between = (view) => view.phase === 'idle' || view.phase === 'final' || !view.match;
/** 경기 사이에 들어온 뒤 10초는 안내 화면, 다음 10초는 대진표 … (C-146). 대진표가 없으면 늘 안내 화면. */
const showingBracket = (view) => Boolean(view?.bracket) && between(view) && state.betweenAt !== null
  && Math.floor((Date.now() - state.betweenAt) / ALTERNATE_MS) % 2 === 1;

function overlayOf(view, order) {
  if (showingBracket(view)) {
    const screen = bracketScreen(view);
    if (screen) return screen;
  }
  if (view.phase === 'idle' || !view.match) return idleScreen(view, order);
  if (view.phase === 'rest') return restScreen(view, order);
  return view.phase === 'final' ? finalScreen(view, order) : null;
}

function render() {
  const view = state.view;
  const frame = el('div', { className: `frame ${state.downAt && Date.now() - state.downAt >= DOWN_DIM_MS ? 'stale' : ''}` });
  if (view) {
    const order = view.flipped ? ['hong', 'chung'] : ['chung', 'hong'];   // 전광판마다 좌우(F-26)
    const head = el('header', { className: 'head', text: [view.court?.name, view.match?.division].filter(Boolean).join(' · ') });
    const overlay = overlayOf(view, order);
    frame.append(head, el('main', { className: 'body' }, [side(view, order[0]), centre(view), side(view, order[1])]), ...(overlay ? [overlay] : []));
  }
  if (state.final) frame.append(el('div', { className: 'overlay idle' }, [el('div', { className: 'title', text: FINAL_TEXT })]));
  else if (state.downAt && Date.now() - state.downAt >= DOWN_BADGE_MS) frame.append(el('div', { className: 'down-badge', text: '연결 끊김' }));
  if (state.testUntil > Date.now()) frame.append(el('div', { className: 'test-badge', text: `버저 시험 — ${NAME}` }));   // 어느 전광판인지(F-66)
  replace(app, frame, ...(state.started ? [] : [startOverlay()]));
  tick();
}

function tick() {
  const v = state.view;
  if (!v || !state.meta) return;
  const clocks = { round: { ms: v.remainingMs, running: v.running }, rest: { ms: v.restMs, running: v.phase === 'rest' }, kyeshi: { ms: v.kyeshiMs, running: v.kyeshiRunning } };
  for (const node of app.querySelectorAll('[data-clock]')) {
    const ms = clockAt({ ...clocks[node.dataset.clock], receivedAt: state.meta.receivedAt }, clientNow());
    node.textContent = ms === null || ms === undefined ? '' : clockLabel(ms);
    node.classList.toggle('last-seconds', node.dataset.clock === 'round' && v.running && ms <= LAST_SECONDS_MS);  // N-06
  }
}
setInterval(tick, TICK_MS);
setInterval(() => { if (state.downAt) render(); }, 1_000);
// 번갈아 보이기 — 보일 화면이 바뀔 때만 다시 그린다
let shownBracket = false;
setInterval(() => {
  const now = showingBracket(state.view);
  if (now !== shownBracket) { shownBracket = now; render(); }
}, 500);

let wake = null;
async function keepAwake() {
  if (wake || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try {
    wake = await navigator.wakeLock.request('screen');
    wake.addEventListener('release', () => { wake = null; });
  } catch { wake = null; /* 지원하지 않음 — 운영 안내문에서 절전을 끄게 한다(N-14) */ }
}
document.addEventListener('visibilitychange', keepAwake);

function start() {
  state.started = true;
  playSound('unlock');
  document.documentElement.requestFullscreen?.().catch(() => { /* 전체 화면을 막은 브라우저 — 표시는 그대로 */ });
  keepAwake();
  conn?.send(hello());
  render();
}

conn = connect({
  path: FROM_OPERATOR ? `/ws/court/${encodeURIComponent(pathPart)}` : `/ws/board/${encodeURIComponent(pathPart)}`,
  hello: firstMessages,
  onView(view, meta) {
    if (!meta.full) noteChanges(state.view, view);
    if (!meta.full && state.started) for (const s of meta.msg.sounds ?? []) playSound(s);
    state.betweenAt = between(view) ? state.betweenAt ?? Date.now() : null;   // 경기 사이에 들어온 때(번갈아 보이기의 시작)
    state.view = view;
    state.meta = meta;
    render();
  },
  onMessage(msg) {
    if (msg.type !== 'sound' || !state.started) return;
    playSound(msg.sound);
    if (!msg.test) return;
    state.testUntil = Date.now() + TEST_BADGE_MS;
    render();
    setTimeout(render, TEST_BADGE_MS + 10);
  },
  onStatus(status) {
    state.final = status === 'final';
    state.downAt = status === 'open' ? null : state.downAt ?? Date.now();
    render();
  },
});
render();
