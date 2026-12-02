// 운영자 콘솔의 목록들 — 부심 자리(F-60, C-114), 이벤트 목록(F-55, F-54 ①③), 라운드 표(C-116), 대기 목록(F-50), 전광판(F-66).
import { boardName } from '/shared/board-alerts.js';
import { metricLines } from '/shared/metrics.js';
import { eventRows, roundReasonLabel } from '/shared/export.js';
import { activeEvents } from '/shared/tally.js';
import { button, el } from './dom.js';

const LIGHT_MS = 1_200;     // 방금 누른 것을 보여 주는 시간(약 1초 — F-60)
const TEST_MS = 5_000;
const LABEL = Object.freeze({ head: '머리', body: '몸통', punch: '주먹', turn: '회전', chung: '청', hong: '홍' });
const COL = Object.freeze({ seq: 1, time: 2, round: 3, kind: 4, code: 5, correction: 6, color: 7, detail: 8, judges: 9, reason: 10 });
const CANCELLABLE = new Set(['score', 'turn', 'penalty']);
// 경기 기록 줄은 화면에서 우리말로 — CSV 의 WT 코드(BK·HK·TBK…, 정정 AD)는 그대로 두고 여기서만 바꿔 보인다.
const TECH_NAME = Object.freeze({ P: '주먹', BK: '몸통', HK: '머리', TBK: '회전 몸통', THK: '회전 머리' });
const CORRECTION_NAME = Object.freeze({ AD: '득점 부여' });   // SU(득점 무효)는 종류 '취소'가 이미 말한다
const judgesText = (cell) => (cell ? `부심 ${cell.replaceAll('J', '').split(' ').join('·')}` : '');
const FREE_PHASES = new Set(['idle', 'ready', 'final']);   // 이때는 다른 경기를 불러올 수 있다(손대지 않은 경기는 서버가 바꿔 준다)

/** 가장 최근에 인정된 부심 득점 — 거기에 빠진 연결 중인 자리를 표시한다(C-114). */
function lastJudgedScore(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i].kind === 'score' && events[i].source === 'judges') return events[i];
  }
  return null;
}

/**
 * 부심 자리 — 연결 상태, 방금 누른 것(표시등), 시험 입력, 마지막 인정 득점에서 빠졌는지, 자리 비우기.
 * @param {{ view: object, events: object[], lights: object, tests: object, now: number, onFree: (seat:number) => void }} p
 */
export function seatsPanel({ view, events, lights, tests, now, onFree }) {
  const judges = view.seatLimit ?? view.settings?.judges ?? 4;   // 경기 전에는 다음 경기 규칙의 부심 수(C-161)
  const last = lastJudgedScore(events);
  const rows = Array.from({ length: judges }, (_, i) => {
    const n = i + 1;
    const seat = view.seats?.[n];
    const light = lights[n] && now - lights[n].at <= LIGHT_MS ? `${LABEL[lights[n].color]} ${LABEL[lights[n].button]}` : '';
    const test = tests[n] && now - tests[n].at <= TEST_MS ? `시험 ${LABEL[tests[n].button]}` : '';
    const missing = last && seat?.connected && !last.seats?.includes(n) ? '마지막 인정 득점에 빠짐' : '';
    const state = seat ? (seat.connected ? 'open' : 'down') : 'empty';
    return el('li', { className: `seat-row ${state}` }, [
      el('strong', { text: `부심 ${n}` }),
      el('span', { className: `conn ${state === 'open' ? 'open' : 'down'}`, text: seat ? (seat.connected ? '연결' : '끊김') : '비어 있음' }),
      el('span', { className: `light ${light ? 'on' : ''}`, text: light || test || '' }),
      el('span', { className: 'missing', text: missing }),
      button('비우기', () => onFree(n), { ariaLabel: `부심 ${n} 자리 비우기`, disabled: !seat || view.running }),
    ]);
  });
  const unused = Object.keys(view.seats ?? {}).map(Number).filter((n) => n > judges).sort((a, b) => a - b).map((n) => unusedSeatRow(view, n, judges, onFree));
  return el('section', { className: 'panel seats-panel', attrs: { 'aria-label': '부심 자리' } }, [el('h2', { text: '부심 자리' }), el('ul', {}, [...rows, ...unused])]);
}

/** 부심 수 밖의 자리에 앉은 기기(C-161) — 그 기기는 까닭을 보고 자리를 다시 고른다. 부심 수를 다시 늘리면 그 자리로 돌아온다. */
function unusedSeatRow(view, n, judges, onFree) {
  const seat = view.seats[n];
  return el('li', { className: 'seat-row unused' }, [
    el('strong', { text: `부심 ${n}` }),
    el('span', { className: `conn ${seat.connected ? 'open' : 'down'}`, text: seat.connected ? '연결' : '끊김' }),
    el('span', { className: 'light', text: '쓰지 않는 자리' }),
    button('비우기', () => onFree(n), { ariaLabel: `부심 ${n} 자리 비우기`, disabled: view.running }),
    el('span', { className: 'missing', text: `부심 수(${judges}명) 밖 — 그 기기에는 자리를 다시 고르라고 알렸습니다.` }),
  ]);
}

/**
 * 이벤트 목록(F-55) — 새것이 위. 유효한 득점·감점은 취소, 회전이 붙은 득점은 회전만 취소, 미인정 입력은 인정할 수 있다.
 * @param {{ number: string, events: object[], onCancel: (id:string, part?:'turn') => void, onAccept: (id:string) => void, editable: boolean }} p
 */
export function eventList({ number, events, onCancel, onAccept, editable }) {
  const active = new Set(activeEvents(events).map((e) => e.id));
  const accepted = new Set(events.filter((e) => active.has(e.id) && e.from).map((e) => e.from));
  const turned = new Set(events.filter((e) => e.kind === 'turn' && active.has(e.id)).map((e) => e.scoreId));
  const rows = eventRows(number, events.map((event, i) => ({ seq: i + 1, event })));
  const items = rows.map((r, i) => {
    const e = events[i];
    const actions = [];
    if (editable && CANCELLABLE.has(e.kind) && active.has(e.id)) actions.push(button('취소', () => onCancel(e.id), { ariaLabel: `${r[COL.seq]}번 취소` }));
    if (editable && e.kind === 'score' && turned.has(e.id)) actions.push(button('회전만 취소', () => onCancel(e.id, 'turn'), { ariaLabel: `${r[COL.seq]}번 회전만 취소` }));
    if (editable && e.kind === 'unrecognized' && !accepted.has(e.id)) actions.push(button('인정', () => onAccept(e.id), { ariaLabel: `${r[COL.seq]}번 인정` }));
    const text = [r[COL.round] ? `${r[COL.round]}R` : '', r[COL.kind], r[COL.color], TECH_NAME[r[COL.code]], CORRECTION_NAME[r[COL.correction]],
      r[COL.detail], judgesText(r[COL.judges]), r[COL.reason]].filter(Boolean).join(' · ');
    return el('li', { className: `event ${e.kind} ${active.has(e.id) || !CANCELLABLE.has(e.kind) ? '' : 'cancelled'}` }, [
      el('span', { className: 'num seq', text: String(r[COL.seq]) }),
      el('span', { className: 'num time', text: String(r[COL.time]).slice(11, 19) }),
      el('span', { className: 'text', text }),
      el('span', { className: 'actions' }, actions),
    ]);
  }).reverse();
  return el('section', { className: 'panel events-panel', attrs: { 'aria-label': '경기 기록' } }, [
    el('h2', { text: `경기 기록 (${events.length})` }),
    ...(items.length ? [] : [el('p', { className: 'hint', text: '득점·감점·시계 조작이 여기에 쌓입니다. 새것이 위에 옵니다.' })]),
    el('ol', { className: 'events', attrs: { reversed: '' } }, items),
  ]);
}

/** 라운드 표(C-116) — 라운드별 점수·감점·승자·사유, 다시 확정이 필요한 라운드 표시(C-112). */
export function roundsTable(view) {
  const confirmed = new Map((view.rounds ?? []).map((r) => [r.round, r]));
  const body = (view.tallies ?? []).map((t) => {
    const r = confirmed.get(t.round);
    const winner = r ? (r.winner ? LABEL[r.winner] : '없음') : '';
    return el('tr', { className: r?.stale ? 'stale' : '' }, [
      el('th', { text: `${t.round}R`, attrs: { scope: 'row' } }),
      el('td', { className: 'num', text: `${t.chung.score} (${t.chung.penalties})` }),
      el('td', { className: 'num', text: `${t.hong.score} (${t.hong.penalties})` }),
      el('td', { text: winner }),
      el('td', { text: r ? `${roundReasonLabel(r.reason)}${r.stale ? ' — 다시 확정 필요' : ''}` : '' }),
    ]);
  });
  const head = el('tr', {}, ['라운드', '청 점수(감점)', '홍 점수(감점)', '승자', '사유'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('section', { className: 'panel rounds-panel', attrs: { 'aria-label': '라운드 표' } }, [
    el('h2', { text: '라운드' }), el('table', {}, [el('thead', {}, [head]), el('tbody', {}, body)]),
  ]);
}

/**
 * 진단(F-64, C-131, F-60, J-12) — 자리별 왕복 지연·시각 보정 신뢰 여부와 이 경기의 구간별 측정. 접어 둔다(콘솔 공간).
 * @param {{ diag: { seats: Record<string,{rtt:number|null, reliable:boolean}>, match: object } | null, open: boolean, onToggle: (open:boolean) => void }} p
 */
export function diagPanel({ diag, open, onToggle }) {
  const seats = Object.entries(diag?.seats ?? {}).sort(([a], [b]) => Number(a) - Number(b)).map(([n, s]) => el('li', {}, [
    el('strong', { text: `부심 ${n}` }),
    el('span', { className: 'num', text: s.rtt === null ? '응답 —' : `응답 ${(s.rtt / 1000).toFixed(2)}초` }),
    s.reliable ? el('span', { text: '시계 맞춤 됨' })
      : el('span', { className: 'warn', text: '시계 맞춤 불안정', attrs: { title: '이 기기의 시계를 믿기 어려워 누른 시각 대신 도착 시각으로 판정합니다.' } }),
  ]));
  const lines = diag ? metricLines(diag.match) : [];
  const details = el('details', { className: 'panel diag-panel' }, [
    el('summary', { text: '연결 점검' }),
    seats.length ? el('ul', { className: 'diag-seats' }, seats) : el('p', { className: 'hint', text: '앉은 부심이 없습니다.' }),
    el('p', { className: 'hint', text: '시간은 95%·99% 가 들어온 값입니다.' }),
    el('dl', { className: 'diag-lines' }, lines.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { className: 'num', text: v })])),
  ]);
  details.open = open;
  details.addEventListener('toggle', () => onToggle(details.open));
  return details;
}

/** 노트북 한 대 운영 중(F-67 — 켜고 끄기는 머리 줄 토글)에는 닫힌 TV 전광판 창을 다시 여는 단추. */
function laptopBlock({ oneDevice, onOpenBoard }) {
  if (!oneDevice) return [];
  return [el('div', { className: 'laptop on' }, [
    el('p', {}, [el('strong', { text: '노트북 한 대 운영 중' }), el('span', { className: 'hint', text: ' — 전광판은 TV 창. 닫았으면 다시 엽니다.' })]),
    button('TV 전광판 창 열기', onOpenBoard),
  ])];
}

/** 전광판 대진표 보이기(F-09, C-146) — 켜고 끄는 단추. 경기 사이에 다음 경기의 대진표를 안내 화면과 번갈아 보인다. */
function bracketBlock({ bracketShow, hasBracket, onBracket }) {
  const toggle = button('대진표 보이기', () => onBracket(!bracketShow), { className: `toggle${bracketShow ? ' on' : ''}` });
  toggle.setAttribute('aria-pressed', String(bracketShow));
  toggle.prepend(el('span', { className: 'switch', attrs: { 'aria-hidden': 'true' } }));
  const hint = !hasBracket ? '보일 대진표가 없습니다 — 다음 경기가 명단으로 짠 대진이 아닙니다.'
    : bracketShow ? '경기 사이에 다음 경기의 대진표를 안내 화면과 10초씩 번갈아 보입니다.' : '전광판은 안내 화면만 보입니다.';
  return el('div', { className: 'bracket-toggle' }, [toggle, el('span', { className: 'hint', text: hint })]);
}

/**
 * 전광판 관리(F-66, F-26) — 연결·소리·방향, 좌우 바꾸기, 버저 시험. 끊겨서 사라진 전광판은 목록에서 지울 수 있다.
 * @param {{ boards: object[], onFlip: (b:object) => void, onBuzz: (b:object) => void, onForget: (b:object) => void }} p
 */
export function boardsPanel({ boards, onFlip, onBuzz, onForget, oneDevice = false, onOpenBoard, bracketShow = true, hasBracket = false, onBracket }) {
  const rows = boards.map((b) => {
    const name = boardName(b.id);
    const actions = b.gone
      ? [button('목록에서 지우기', () => onForget(b), { ariaLabel: `${name} 목록에서 지우기` })]
      : [button('좌우 바꾸기', () => onFlip(b), { ariaLabel: `${name} 좌우 바꾸기` }),
        button('버저 시험', () => onBuzz(b), { ariaLabel: `${name} 버저 시험`, disabled: !b.connected || !b.sound })];
    return el('li', { className: `board-row ${b.connected ? 'open' : 'down'}` }, [
      el('strong', { text: name }),
      el('span', { className: `conn ${b.connected ? 'open' : 'down'}`, text: b.connected ? '연결' : '끊김' }),
      el('span', { className: b.sound ? '' : 'warn', text: b.connected ? (b.sound ? '소리 켜짐' : '소리 꺼짐') : '' }),
      el('span', { text: b.flipped ? '홍이 왼쪽' : '청이 왼쪽' }),
      el('span', { className: 'actions' }, actions),
    ]);
  });
  return el('section', { className: 'panel boards-panel', attrs: { 'aria-label': '전광판' } }, [
    el('h2', { text: '전광판' }),
    rows.length ? el('ul', {}, rows) : el('p', { className: 'hint', text: '연결된 전광판이 없습니다. 전광판 주소를 화면 기기에서 여세요.' }),
    bracketBlock({ bracketShow, hasBracket, onBracket }),
    ...laptopBlock({ oneDevice, onOpenBoard }),
  ]);
}

/**
 * 대기 목록(F-50) — 다음 경기를 맨 위에 제시하고, 다른 경기를 골라 불러올 수 있다. 시작 전 경기의 정보를 고치고(onEdit),
 * 번외 경기를 만든다(onExtra — C-76).
 */
const QUEUE_SHOWN = 4;   // 바로 보이는 다음 경기 수 — 나머지는 펼쳐서 본다

export function queuePanel({ view, onLoad, onEdit, onExtra, moreOpen = false, onToggleMore }) {
  const busy = Boolean(view.match) && !FREE_PHASES.has(view.phase);
  const items = (view.queue ?? []).map((m, i) => el('li', { className: i === 0 ? 'next' : '' }, [
    el('span', { className: 'num', text: `제${m.number}경기${m.extra ? ' · 번외' : ''}` }),
    el('span', { text: `${m.division || ''} 청 ${m.chung.name || '(미정)'} · 홍 ${m.hong.name || '(미정)'}` }),
    el('span', { className: 'row' }, [
      button(i === 0 ? '불러오기' : '이 경기로', () => onLoad(m), { ariaLabel: `제${m.number}경기 불러오기`, className: i === 0 ? 'primary' : '', disabled: busy }),
      button('고치기', () => onEdit(m), { ariaLabel: `제${m.number}경기 정보 고치기` }),
    ]),
  ]));
  return el('section', { className: 'panel queue-panel', attrs: { 'aria-label': '대기 목록' } }, [
    el('div', { className: 'row between' }, [el('h2', { text: '다음 경기' }), button('번외 경기', onExtra)]),
    ...(busy ? [el('p', { className: 'hint', text: '진행 중인 경기를 확정한 뒤 불러올 수 있습니다.' })] : []),
    items.length ? el('ol', {}, items.slice(0, QUEUE_SHOWN)) : el('p', { className: 'hint', text: '남은 경기가 없습니다.' }),
    ...(items.length > QUEUE_SHOWN ? [moreQueue(items.slice(QUEUE_SHOWN), moreOpen, onToggleMore)] : []),
  ]);
}

/** 4경기 뒤의 대기 경기 — 접어 두고, 펼친 상태는 다시 그려도 지킨다(operator.js state.queueOpen). */
function moreQueue(rest, open, onToggle) {
  const details = el('details', { className: 'queue-more' }, [el('summary', { text: `나머지 ${rest.length}경기` }), el('ol', { attrs: { start: String(QUEUE_SHOWN + 1) } }, rest)]);
  details.open = open;
  details.addEventListener('toggle', () => onToggle?.(details.open));
  return details;
}
