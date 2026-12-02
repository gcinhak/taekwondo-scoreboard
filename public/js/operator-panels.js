// 운영자 콘솔의 조작 패널 — 시계(F-52), 청·홍 점수와 감점·정정(F-53, F-54 ②, F-59), 단계별 확정(F-56, F-57, F-58).
// 점수는 서버가 계산해 보낸 값을 그대로 그린다(D11). 명령은 '결과를 지정해서' 보낸다(start·stop 따로 — F-62).
import { nextClockCommand, sendingText } from '/shared/clock-toggle.js';
import { resultName, roundReasonLabel } from '/shared/export.js';
import { latestScore } from '/shared/match.js';
import { button, el } from './dom.js';

const COLOR = Object.freeze({ chung: '청', hong: '홍' });
const OTHER = Object.freeze({ chung: 'hong', hong: 'chung' });
const KEY = Object.freeze({ chung: 'Q', hong: 'P' });
const QUICK = Object.freeze([['punch', false, '주먹'], ['body', false, '몸통'], ['head', false, '머리'], ['body', true, '몸통 회전'], ['head', true, '머리 회전']]);
const SCORING = new Set(['round', 'round-end', 'rest', 'match-end']);
const STARTABLE = new Set(['ready', 'round', 'rest']);
const KYESHI_ADD_MS = 60_000;

/** 단축키가 있는 단추 — 글자는 그대로('정지  [Space]')이고 꼬리표만 kbd 로 보인다(접근성 이름·종단 시험은 그대로). */
function keyButton(label, key, onClick, opts) {
  const node = button(`${label}  `, onClick, opts);
  node.append(el('kbd', { text: `[${key}]` }));
  return node;
}
const PHASE = Object.freeze({
  idle: '경기 없음', ready: '시작 전', round: '라운드', 'round-end': '라운드 끝', rest: '휴식', 'match-end': '경기 끝', final: '경기 확정',
});

const phaseLabel = (view) => {
  if (view.running) return '진행';
  return view.phase === 'round' ? '정지' : PHASE[view.phase] ?? '';
};

/**
 * 시계(F-52) — data-clock 요소는 operator.js 가 0.1초마다 다시 그린다. 큰 단추와 Space 는 같은 onToggleClock 이고,
 * 다음 명령은 응답을 기다리는 시계 명령(clockPending)이 있으면 그 반대다(C-160). 응답이 올 때까지 단계 자리에 '보내는 중'.
 */
export function clockPanel({ view, act, openAdjust, clockPending = null, onToggleClock }) {
  const k = view.kyeshiMs;
  const kyeshi = k === null || k === undefined
    ? [button('계시 시작', () => act({ type: 'kyeshi', action: 'start' }), { disabled: !SCORING.has(view.phase) })]
    : [
      view.kyeshiRunning ? button('계시 정지', () => act({ type: 'kyeshi', action: 'stop' })) : button('계시 재개', () => act({ type: 'kyeshi', action: 'start' })),
      button('1분 연장', () => act({ type: 'kyeshi', action: 'add', ms: KYESHI_ADD_MS })),
      button('계시 끝', () => act({ type: 'kyeshi', action: 'end' })),
    ];
  const sending = sendingText(clockPending);
  const toggle = nextClockCommand(view.running, clockPending) === 'stop'
    ? keyButton('정지', 'Space', onToggleClock, { className: 'big stop' })
    : keyButton('시작', 'Space', onToggleClock, { className: 'big start', disabled: !STARTABLE.has(view.phase) });
  return el('section', { className: `panel clock-panel phase-${view.phase} ${view.running ? 'running' : 'stopped'}${sending ? ' sending' : ''}`, attrs: { 'aria-label': '시계' } }, [
    el('p', { className: 'phase', text: `${view.round ? `${view.round}라운드 · ` : ''}${sending || phaseLabel(view)}` }),
    el('p', { className: 'clock num', attrs: { 'data-clock': 'round' } }),
    ...(view.phase === 'rest' ? [el('p', { className: 'rest num', attrs: { 'data-clock': 'rest' } })] : []),
    ...(k !== null && k !== undefined ? [el('p', { className: 'kyeshi num', attrs: { 'data-clock': 'kyeshi' } })] : []),
    toggle,
    el('div', { className: 'row clock-tools' }, [   // 한 줄: 시간 조작 | 계시 — 단추가 늘면(휴식·계시 중) 접힌다
      button('시간 수정', openAdjust, { disabled: view.running || !SCORING.has(view.phase) }),
      ...(view.phase === 'rest' ? [button('휴식 건너뛰기', () => act({ type: 'skip-rest' }))] : []),
      el('span', { className: 'sep', attrs: { 'aria-hidden': 'true' } }),
      ...kyeshi,
    ]),
  ]);
}

function penaltyRoundOf(view, choice) {
  if (view.phase !== 'rest' || choice === 'auto') return {};
  return { round: choice === 'prev' ? view.round : view.round + 1 };
}

function quickGrid({ view, color, events, act, reason }) {
  const editable = SCORING.has(view.phase);
  return el('div', { className: 'quick' }, QUICK.map(([tech, turn, label]) => el('div', { className: 'quick-cell' }, [
    el('span', { text: label }),
    button('+', () => act({ type: 'quick', color, tech, turn, delta: 1, reason: reason() }), { ariaLabel: `${COLOR[color]} ${label} 추가`, disabled: !editable }),
    button('−', () => act({ type: 'quick', color, tech, turn, delta: -1, reason: reason() }), {
      ariaLabel: `${COLOR[color]} ${label} 빼기`, disabled: !editable || !latestScore(events, view.round, color, tech, turn), // C-111
    }),
  ])));
}

/**
 * 청·홍 한쪽 — 점수·감점·이긴 라운드, 감점(F-53), 빠른 가감(F-54 ②), 간이 모드면 직접 득점(F-59).
 * reason·penaltyRound 는 누를 때 읽는 함수다 — 고른 뒤 화면이 다시 그려지기 전에 눌러도 고른 값이 간다(C-77).
 */
export function scorePanel({ view, color, events, act, reason, penaltyRound }) {
  const side = view[color] ?? { score: 0, penalties: 0, wins: 0 };
  const who = view.match?.[color] ?? {};
  const penaltyOk = view.phase === 'ready' || SCORING.has(view.phase);
  const solo = view.settings?.solo
    ? [el('h3', { text: '직접 득점 입력' }), el('div', { className: 'row' }, QUICK.map(([tech, turn, label]) => button(label, () => act({ type: 'solo-score', color, tech, turn }), { ariaLabel: `${COLOR[color]} 직접 ${label}` })))]
    : [];
  // 이름·소속·점수는 가운데, 청/홍은 꼬리표로 — 접근성 이름('청 합성 청1')은 그대로. 통계 타일(감점·이긴 라운드)과 감점 단추는 늘 같은 자리.
  return el('section', { className: `panel score-panel ${color}`, attrs: { 'aria-label': `${COLOR[color]} 점수` } }, [
    el('h2', {}, [el('span', { className: 'tag', text: COLOR[color] }), ' ', el('span', { className: 'name', text: who.name || '', attrs: { title: who.name || '' } })]),
    el('p', { className: 'team', text: who.team || '', attrs: { title: who.team || '' } }),   // 긴 이름·소속은 줄임표 — 전체는 title 로
    el('p', { className: 'score num', text: String(side.score) }),
    el('dl', { className: 'stats num' }, [
      el('div', { className: 'stat' }, [el('dt', { text: '감점' }), el('dd', { text: String(side.penalties) })]),
      el('div', { className: 'stat' }, [el('dt', { text: '이긴 라운드' }), el('dd', { text: String(side.wins) })]),
    ]),
    el('div', { className: 'row penalty-row' }, [
      keyButton('감점', KEY[color], () => act({ type: 'penalty', color, ...penaltyRoundOf(view, penaltyRound()) }), { className: 'penalty', disabled: !penaltyOk }),
      ...(view.passiveAllowed ? [button('소극 감점(+2)', () => act({ type: 'penalty', color, passive: true }), { className: 'penalty passive' })] : []),
    ]),
    el('h3', { text: '점수 정정' }),
    quickGrid({ view, color, events, act, reason }),
    ...solo,
  ]);
}

function roundChoice({ view, round, suggestion, act }) {
  const label = round === view.round ? '이번 라운드' : `${round}라운드(고친 뒤 다시 확정)`;
  if (suggestion?.outcome === 'winner') {
    const w = suggestion.winner;
    return el('div', { className: 'decision' }, [
      el('p', { text: `${label} 제시: ${COLOR[w]} 승 — ${roundReasonLabel(suggestion.reason)}` }),
      keyButton('확정', 'Enter', () => act({ type: 'confirm-round', round }), { className: 'primary' }),
      button(`${COLOR[OTHER[w]]} 승으로 고쳐 확정`, () => act({ type: 'confirm-round', round, winner: OTHER[w] })),
    ]);
  }
  const options = [['chung', '청 승'], ['hong', '홍 승'], ...(suggestion?.reason === 'both-penalty' ? [[null, '승자 없음']] : [])];
  return el('div', { className: 'decision' }, [
    el('p', { text: `${label}: 주심이 선언한 승자를 입력하세요(${roundReasonLabel(suggestion?.reason)})` }),
    ...options.map(([winner, text]) => button(text, () => act({ type: 'confirm-round', round, winner }))),
  ]);
}

function matchChoice({ view, act, openResult }) {
  const s = view.suggestion;
  if (s?.outcome === 'winner') {
    return el('div', { className: 'decision' }, [
      el('p', { text: `경기 제시: 최종점수승 ${COLOR[s.winner]}` }),
      button('경기 확정', () => act({ type: 'confirm-match' }), { className: 'primary' }),
      button('다른 결과 입력', openResult),
    ]);
  }
  return el('div', { className: 'decision' }, [el('p', { text: '결과 유형과 승자를 입력하세요(2선승이 아닙니다).' }), button('결과 입력', openResult, { className: 'primary' })]);
}

function finalSummary(view) {
  const r = view.result ?? {};
  return el('div', { className: 'decision' }, [
    el('p', { className: 'result', text: `${resultName(r.resultType)} ${r.winner ? `${COLOR[r.winner]} 승` : '승자 없음'}` }),
    ...(r.note ? [el('p', { text: `메모: ${r.note}` })] : []),
    el('p', { className: 'hint', text: '확정을 되돌리려면 다음 경기를 불러오기 전에 되돌리기를 누르세요.' }),
  ]);
}

/** 단계별 안내와 확정(F-56, F-57) — 라운드 끝 제시, 다시 확정해야 하는 라운드(C-112), 경기 끝, 확정된 결과. */
export function phasePanel({ view, act, openResult }) {
  const parts = [];
  if (view.phase === 'idle') parts.push(el('p', { text: '다음 경기를 불러오세요.' }));
  if (view.phase === 'round-end' && view.settling) parts.push(el('p', { className: 'settling', text: '집계 중입니다… (마지막 입력을 기다립니다)' }));
  if (view.phase === 'round-end' && !view.settling && !(view.rounds ?? []).some((r) => r.round === view.round)) {
    parts.push(roundChoice({ view, round: view.round, suggestion: view.suggestion, act }));
  }
  for (const r of (view.rounds ?? []).filter((x) => x.stale)) parts.push(roundChoice({ view, round: r.round, suggestion: r.suggestion, act }));
  if (view.phase === 'rest') parts.push(el('p', { text: '휴식 중입니다. 다음 라운드는 [시작]으로 엽니다.' }));
  if (view.phase === 'match-end') parts.push(matchChoice({ view, act, openResult }));
  if (view.phase === 'final') parts.push(finalSummary(view));
  const anyTime = view.match && view.phase !== 'final' && view.phase !== 'match-end' ? [button('다른 결과 입력', openResult)] : [];
  return el('section', { className: `panel phase-panel phase-${view.phase}`, attrs: { 'aria-label': '진행' } }, [
    el('h2', { text: '진행' }), ...parts,
    el('div', { className: 'row' }, [...anyTime, keyButton('되돌리기', 'Ctrl+Z', () => act({ type: 'undo' }), { disabled: !view.match })]),
  ]);
}
