// 경기 탭의 대진표 보기(PRD F-09, C-144·C-145 — 2026-12-02 사용자 요청 "가독성과 선수 수정 및 변경을 중점으로").
// 왼쪽은 코트별 대진 목록(진행 정도), 오른쪽은 고른 대진 — 회전별 열의 경기 상자와 연결선(bracket-view.js 의 배치).
// 평소에는 경기 상자가 단추이고 누르면 그 경기의 작업 창(정보 고치기·결과 입력/고치기·청홍 바꾸기). '선수 자리 바꾸기'를 켜면
// 바꿀 수 있는 칸(시작 전 경기의, 앞 경기에서 오지 않는 칸)만 단추가 되고, 두 칸을 차례로 누르면 서버가 한 번에 맞바꾼다.
// 바꿀 수 있는 칸에는 이름 옆에 ⇄ 가 있고, 누르면 그 칸이 골라진 채로 바꾸기 모드가 켜진다(C-149 — 바꿀 수 없는 칸은 흑백).
// 보는 대진·바꾸기 모드는 탭 세션에 기억한다(바꾼 뒤 목록을 다시 읽어도 같은 대진·같은 모드로 돌아온다).
// 목록의 코트마다 맨 위 '전체 대진'을 고르면 그 코트의 대진을 진행 순서대로 한 화면에 모아 본다(C-173 — 2026-12-03 사용자 요청
// "각 조별로 보는 화면 뿐만 아니라 코트별로 전체를 볼 수 있는 화면"). 어느 보기에서나 코트의 다음 경기 상자에 '다음'을 붙인다.
import { playerLabel } from '/shared/admin-view.js';
import { resultName } from '/shared/export.js';
import { bracketsOf, inPlayOrder, nextPendingId } from '/shared/bracket-view.js';
import { button, el } from './dom.js';
import { errorText, notify, withFullName } from './admin-ui.js';
import { postSwap, seatOf, swapButton, swappedNotice } from './admin-swap.js';

const CARD_W = 232;
const CARD_H = 84;
const UNIT = 52;          // 칸 하나의 높이(px) — 1회전 경기는 2칸(104px)에 84px 상자
const COL_GAP = 56;
const HEAD = 34;          // 열 제목 줄
const ROW_TOP = 26;       // 상자 안 청 줄의 시작(번호 줄 아래)
const ROW_H = 28;
const SWAP_SIZE = 22;     // ⇄ 단추(px) — CSS .bout-card .swap-btn 과 같게
const SVG_NS = 'http://www.w3.org/2000/svg';
const SIDE_NAME = Object.freeze({ chung: '청', hong: '홍' });
const STATUS_NAME = Object.freeze({ pending: '시작 전', live: '진행 중', done: '끝' });

/** 위치·크기는 CSSOM 으로 넣는다(style 속성은 CSP 가 막을 수 있다). */
const sized = (node, box) => { Object.assign(node.style, box); return node; };

const memoryKey = (id) => `tkd:bracket:${id}`;
const remember = (id) => { try { return JSON.parse(sessionStorage.getItem(memoryKey(id)) ?? '{}'); } catch { return {}; } };
const keep = (id, value) => { try { sessionStorage.setItem(memoryKey(id), JSON.stringify(value)); } catch { /* 저장이 막힌 브라우저 — 이번 화면만 */ } };

const COURT_KEY = 'court:';
/** 코트 전체 보기의 고르는 값 — 코트 id(모르는 코트의 대진은 null → 'court:none'). */
const courtKey = (courtId) => `${COURT_KEY}${courtId ?? 'none'}`;

const winnerOf = (m) => (m.status === 'done' ? m.result?.winner ?? null : null);
const seatKey = (m, slot) => `${m.id}:${slot}`;
/** 바꿀 수 있는 칸 — 시작 전 경기이고, 앞 경기의 승자·패자가 들어오지 않는 칸. */
const swappable = (node, slot) => node.match.status === 'pending' && !node.waits[slot];

/** 칸 한 줄 — 색 띠, 이름·소속(또는 기다리는 경기), 승자 표시. */
function slotLine(node, slot, { asButton, picked, onPick, busy = false, withSwap = false }) {
  const m = node.match;
  const name = m[`${slot}Name`];
  const team = m[`${slot}Team`];
  const wait = node.waits[slot];
  const won = winnerOf(m);
  const state = won ? (won === slot ? ' won' : ' lost') : '';
  const shownName = playerLabel(name, team);   // '이름(소속)', 길면 이름만 '..' — 마우스를 올리면 전체(말풍선)
  const label = name
    ? [withFullName(el('span', { className: 'who', text: shownName.shown }), shownName.full, shownName.shown)]
    : [el('span', { className: 'who waiting', text: wait ? `${wait.number} ${wait.who} 기다림` : '비어 있음' })];
  const children = [el('span', { className: 'side', text: SIDE_NAME[slot] }), ...label, ...(won === slot ? [el('span', { className: 'mark', text: '✓', attrs: { 'aria-label': '승' } })] : [])];
  if (!asButton) return el('span', { className: `slot ${slot}${state}${name ? '' : ' vacant'}${withSwap ? ' has-swap' : ''}` }, children);
  const node2 = button('', () => onPick(seatOf(m, slot)), {
    className: `slot ${slot}${state}${name ? '' : ' vacant'}`, ariaLabel: `제${m.number}경기 ${SIDE_NAME[slot]} ${name || '빈 칸'}`,
  });
  node2.replaceChildren(...children);
  node2.setAttribute('aria-pressed', String(picked));
  node2.dataset.seat = seatKey(m, slot);
  node2.disabled = busy;
  return node2;
}

function cardHead(node, isNext) {
  const m = node.match;
  const bye = m.result?.resultType === 'BYE';
  const status = bye ? '부전승' : STATUS_NAME[m.status] ?? '';
  return el('span', { className: 'card-head' }, [
    el('span', { className: 'no', text: m.number }),
    ...(isNext ? [el('span', { className: 'next-tag', text: '다음' })] : []),
    ...(node.kind === 'third' ? [el('span', { className: 'third-tag', text: '3·4위전' })] : []),
    el('span', { className: `state ${m.status}`, text: status }),
  ]);
}

/** ⇄ 의 세로 자리 — 그 칸 줄의 가운데. */
const swapTop = (slot) => `${ROW_TOP + ROW_H * (slot === 'chung' ? 0 : 1) + (ROW_H - SWAP_SIZE) / 2}px`;

/**
 * 경기 상자. 평소에는 상자를 덮는 단추(작업 창)와 바꿀 수 있는 칸의 ⇄, 바꾸기 모드에서는 칸이 단추이고 바꿀 수 없는 칸·경기는 흑백.
 */
function card(node, view) {
  const m = node.match;
  const box = { left: `${node.col * (CARD_W + COL_GAP)}px`, top: `${HEAD + node.y * UNIT - CARD_H / 2}px` };
  const isNext = view.nextIds.has(m.id);
  const className = `bout-card ${m.status}${node.kind === 'third' ? ' third' : ''}${isNext ? ' next' : ''}`;
  const open = ['chung', 'hong'].filter((s) => view.canSwap && swappable(node, s));
  if (!view.swapping) {
    const who = (s) => `${SIDE_NAME[s]} ${m[`${s}Name`] || (node.waits[s] ? `${node.waits[s].number} ${node.waits[s].who} 기다림` : '빈 칸')}`;
    const state = `${STATUS_NAME[m.status] ?? ''}${isNext ? '(다음 경기)' : ''}`;
    const main = button('', () => view.open(m), { className: 'card-main', ariaLabel: `제${m.number}경기 ${node.round} — ${state}, ${who('chung')}, ${who('hong')}` });
    main.replaceChildren(cardHead(node, isNext), ...['chung', 'hong'].map((s) => slotLine(node, s, { asButton: false, withSwap: open.includes(s) })));
    main.dataset.match = m.id;
    const swaps = open.map((s) => sized(swapButton(m, s, () => view.startSwap(seatOf(m, s))), { top: swapTop(s) }));
    return sized(el('div', { className }, [main, ...swaps]), box);
  }
  const lines = ['chung', 'hong'].map((s) => (open.includes(s)
    ? slotLine(node, s, { asButton: true, picked: view.picked === seatKey(m, s), onPick: view.pick, busy: view.busy })
    : el('span', { className: 'locked-line' }, [slotLine(node, s, { asButton: false })])));
  return sized(el('div', { className: `${className} swapping${open.length ? '' : ' locked'}` }, [cardHead(node, isNext), ...lines]), box);
}

/** 연결선 — 앞 경기 상자 오른쪽 가운데에서 다음 경기의 그 칸까지 꺾은선. 끝난 경기의 선은 진하게. */
function connectors(bracket, width, height) {
  const at = new Map(bracket.nodes.map((n) => [n.id, n]));
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'wires');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('aria-hidden', 'true');
  for (const e of bracket.edges) {
    const from = at.get(e.from);
    const to = at.get(e.to);
    if (!from || !to) continue;
    const x1 = from.col * (CARD_W + COL_GAP) + CARD_W;
    const y1 = HEAD + from.y * UNIT;
    const x2 = to.col * (CARD_W + COL_GAP);
    const y2 = HEAD + to.y * UNIT - CARD_H / 2 + ROW_TOP + ROW_H * (e.slot === 'chung' ? 0.5 : 1.5);
    const mid = x1 + COL_GAP / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M${x1} ${y1} H${mid} V${y2} H${x2}`);
    path.setAttribute('class', from.match.status === 'done' ? 'wire done' : 'wire');
    svg.append(path);
  }
  return svg;
}

function canvas(bracket, view) {
  const cols = bracket.columns.length;
  const width = cols * CARD_W + (cols - 1) * COL_GAP;
  const height = HEAD + bracket.height * UNIT + CARD_H / 2;
  const heads = bracket.columns.map((round, c) => sized(el('span', { className: 'col-head', text: round }), { left: `${c * (CARD_W + COL_GAP)}px`, width: `${CARD_W}px` }));
  return el('div', { className: 'bracket-scroll' }, [
    sized(el('div', { className: 'bracket-canvas', attrs: { role: 'group', 'aria-label': `${bracket.title} 대진표` } }, [
      ...heads, connectors(bracket, width, height), ...bracket.nodes.map((n) => card(n, view)),
    ]), { width: `${width}px`, height: `${height}px` }),
  ]);
}

const progress = (b) => el('span', { className: 'progress', attrs: { 'aria-label': `${b.total}경기 중 ${b.done}경기 끝` } }, [
  el('span', { className: 'bar' }, [sized(el('span'), { width: `${Math.round((b.done / b.total) * 100)}%` })]),
  el('span', { className: 'count', text: `${b.done}/${b.total}` }),
]);

/**
 * 코트마다 그 코트의 대진(진행 순서대로) — 대진이 없는 코트는 뺀다. 모르는 코트의 대진은 '코트 없음'에(목록에서 사라지지 않게).
 * @returns {{ key: string, court: { id: string|null, name: string }, brackets: object[], done: number, total: number }[]}
 */
function courtGroups(ctx, brackets) {
  const known = new Set(ctx.detail.courts.map((c) => c.id));
  const courtOf = (b) => (known.has(b.courtId) ? b.courtId : null);
  return [...ctx.detail.courts, { id: null, name: '코트 없음' }].map((court) => {
    const here = inPlayOrder(brackets.filter((b) => courtOf(b) === court.id));
    const sum = (key) => here.reduce((n, b) => n + b[key], 0);
    return { key: courtKey(court.id), court, brackets: here, done: sum('done'), total: sum('total') };
  }).filter((g) => g.brackets.length > 0);
}

/** 목록 단추 하나 — data-bracket 은 고르는 값(대진 id 또는 'court:…'). */
function pick(key, selected, select, children, { className = '', ariaLabel } = {}) {
  const item = button('', () => select(key), { className: `bracket-pick${className}`, ariaLabel });
  item.dataset.bracket = key;
  item.replaceChildren(...children);
  if (key === selected) item.setAttribute('aria-current', 'true');
  return el('li', {}, [item]);
}

/** 코트별 대진 목록 — 코트마다 맨 위 '전체 대진'(C-173), 그 아래 대진들. */
function index(groups, selected, select) {
  return el('nav', { className: 'bracket-index', attrs: { 'aria-label': '대진 목록' } }, groups.flatMap((g) => [
    el('h4', { text: g.court.name }),
    el('ul', {}, [
      pick(g.key, selected, select, [el('span', { className: 'title', text: '전체 대진' }), progress(g)], {
        className: ' court-all', ariaLabel: `${g.court.name} 전체 대진 — 대진 ${g.brackets.length}개, ${g.total}경기 중 ${g.done}경기 끝`,
      }),
      ...g.brackets.map((b) => pick(b.id, selected, select, [el('span', { className: 'title', text: b.title }), progress(b)])),
    ]),
  ]));
}

/** 경기 작업 창 — 정보 고치기·결과·청홍 바꾸기. */
function matchMenu(ctx, m, actions, swapSides) {
  const dialog = el('dialog', { className: 'admin-dialog match-menu', attrs: { 'aria-label': `제${m.number}경기` } });
  const close = () => dialog.close();
  const then = (fn) => () => { close(); fn(); };
  const won = winnerOf(m);
  const side = (slot) => el('div', { className: `menu-side ${slot}${won === slot ? ' won' : ''}` }, [
    el('span', { className: 'side', text: SIDE_NAME[slot] }), el('strong', { text: m[`${slot}Name`] || '(미정)' }), el('span', { text: m[`${slot}Team`] ?? '' }),
  ]);
  const resultText = m.status === 'done' && m.result ? `${resultName(m.result.resultType)}${m.result.winner ? ` — ${SIDE_NAME[m.result.winner]} 승` : ''}` : STATUS_NAME[m.status];
  const pending = m.status === 'pending' && !ctx.closed;
  dialog.append(
    el('h2', { text: `제${m.number}경기` }),
    el('p', { className: 'hint', text: `${m.division} · ${resultText}` }),
    el('div', { className: 'menu-sides' }, [side('chung'), side('hong')]),
    ...(pending ? [] : [el('p', { className: 'hint', text: m.status === 'live'
      ? '진행 중인 경기는 코트(기록원 화면)에서 확정합니다.'
      : '시작했거나 끝난 경기는 선수를 고칠 수 없습니다 — 결과만 고칠 수 있고, 승자가 바뀌면 다음 경기 칸도 바뀝니다.' })]),
    el('div', { className: 'row dialog-actions' }, [
      button('경기 정보 고치기', then(() => actions.edit(m)), { disabled: !pending }),
      button('청·홍 바꾸기', then(swapSides), { disabled: !pending || !m.canFlip }),
      button(m.status === 'done' ? '결과 고치기' : '결과 입력', then(() => actions.result(m)), { disabled: m.status === 'live' }),
      button('닫기', close, { className: 'primary' }),
    ]),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/**
 * 대진표 보기. matches 는 경기 목록(다음 경기 연결 포함), actions 는 목록 보기와 같은 대화상자({ edit, result }).
 * @param {{ id: string, detail: { courts: object[] }, closed: boolean, reload: () => Promise<void> }} ctx
 */
export function bracketBoard(ctx, matches, actions) {
  const brackets = bracketsOf(matches);
  const groups = courtGroups(ctx, brackets);
  if (brackets.length === 0) {
    return el('div', { className: 'bracket-empty' }, [
      el('p', { text: '대진표로 볼 경기가 없습니다.' }),
      el('p', { className: 'hint', text: "[대진 생성]으로 넣은 대진(다음 경기 연결이 있는 경기)이 여기에 대진표로 보입니다. 한 건씩·파일로 넣은 경기는 목록에서 봅니다." }),
    ]);
  }
  const memory = remember(ctx.id);
  const root = el('div', { className: 'bracket-board' });
  const choices = new Set(groups.flatMap((g) => [g.key, ...g.brackets.map((b) => b.id)]));
  const first = groups[0].brackets[0].id;
  let state = { selected: choices.has(memory.selected) ? memory.selected : first, swapping: Boolean(memory.swapping) && !ctx.closed, picked: null };
  const save = () => keep(ctx.id, { selected: state.selected, swapping: state.swapping });

  // 바꾸는 동안은 칸을 잠근다 — 응답 전에 또 고르면 바뀌기 전 화면을 보고 고른 셈이 된다
  const swap = async (a, b) => {
    state = { ...state, busy: true };
    render(`${b.matchId}:${b.slot}`);
    try {
      await postSwap(a, b);
    } catch (err) {
      state = { ...state, busy: false };
      notify(errorText(err), 'bad');
      render(`${b.matchId}:${b.slot}`);
      return;
    }
    swappedNotice(ctx, a, b);   // [되돌리기] — 같은 두 칸을 다시 맞바꾼다
    keep(ctx.id, { selected: state.selected, swapping: state.swapping, focus: `${b.matchId}:${b.slot}` });
    try {
      await ctx.reload();
    } catch {
      notify('자리는 바꿨지만 화면을 다시 읽지 못했습니다. 새로 고침해 확인하십시오.', 'bad');   // 바꾸기 실패로 보이면 다시 눌러 되돌린다
    }
  };
  const view = {
    get swapping() { return state.swapping; },
    get picked() { return state.picked?.key ?? null; },
    get busy() { return Boolean(state.busy); },
    canSwap: !ctx.closed,
    // 코트마다 다음 경기 — 종료한 대회는 더 할 경기가 없다
    nextIds: new Set(ctx.closed ? [] : ctx.detail.courts.map((c) => nextPendingId(matches, c.id)).filter(Boolean)),
    // ⇄ — 그 칸이 골라진 채로 바꾸기 모드(2026-12-02 사용자 결정 — 대진표는 강조)
    startSwap: (seat) => {
      const key = `${seat.matchId}:${seat.slot}`;
      state = { ...state, swapping: true, picked: { ...seat, key } };
      save();
      render(key);
    },
    open: (m) => {
      const node = brackets.flatMap((x) => x.nodes).find((n) => n.id === m.id);
      const canFlip = Boolean(node) && swappable(node, 'chung') && swappable(node, 'hong');
      matchMenu(ctx, { ...m, canFlip }, actions, () => swap(seatOf(m, 'chung'), seatOf(m, 'hong')));
    },
    pick: (seat) => {
      if (state.busy) return;
      const key = `${seat.matchId}:${seat.slot}`;
      if (!state.picked) { state = { ...state, picked: { ...seat, key } }; render(key); return; }
      if (state.picked.key === key) { state = { ...state, picked: null }; render(key); return; }
      const first = state.picked;
      state = { ...state, picked: null };
      swap(first, seat);
    },
  };

  /** 무대 머리 — 제목·요약과 [선수 자리 바꾸기], 그 아래 바꾸기 안내 또는 범례. 두 보기(대진 하나·코트 전체)가 함께 쓴다. */
  function stageHead(title, meta) {
    const toggle = button(state.swapping ? '자리 바꾸기 끝내기' : '선수 자리 바꾸기', () => {
      state = { ...state, swapping: !state.swapping, picked: null };
      save();
      render(null, '.stage-head button[aria-pressed]');
    }, { className: state.swapping ? 'primary' : '', disabled: ctx.closed });
    toggle.setAttribute('aria-pressed', String(state.swapping));
    return [
      el('header', { className: 'stage-head' }, [el('div', {}, [el('h3', { text: title }), el('p', { className: 'meta' }, meta)]), toggle]),
      state.swapping
        ? el('p', { className: 'swap-banner', attrs: { role: 'status' } }, [
          el('strong', { text: state.picked ? `제${state.picked.number}경기 ${SIDE_NAME[state.picked.slot]}을 골랐습니다.` : '바꿀 두 자리를 차례로 누르십시오.' }),
          el('span', { text: ' 시작 전 경기의, 앞 경기에서 오지 않는 칸만 바꿀 수 있습니다. 같은 칸을 다시 누르면 고르기를 풉니다.' }),
        ])
        : el('p', { className: 'hint legend' }, [
          el('span', { className: 'key won', text: '✓ 이긴 선수' }),
          ...(view.nextIds.size ? [el('span', { className: 'key next', text: '다음 — 이 코트에서 다음에 할 경기' })] : []),
          el('span', { className: 'key waiting', text: '101 승자 기다림 — 앞 경기가 끝나면 자동으로 채워짐' }),
          el('span', { text: '경기 상자를 누르면 고치기·결과 입력' }),
        ]),
    ];
  }

  function stage(bracket) {
    return el('section', { className: 'bracket-stage', attrs: { 'aria-label': bracket.title } }, [
      ...stageHead(bracket.title, [
        el('span', { className: 'pill', text: ctx.detail.courts.find((c) => c.id === bracket.courtId)?.name ?? '코트 없음' }),
        el('span', { text: `${bracket.total}경기 · 끝 ${bracket.done}` }),
      ]),
      canvas(bracket, view),
    ]);
  }

  /** 코트 전체 대진(C-173) — 그 코트의 대진을 진행 순서대로. 대진마다 제목 줄(진행 막대·[이 대진만])과 대진표. */
  function courtStage(group, choose) {
    const title = `${group.court.name} 전체 대진`;
    return el('section', { className: 'bracket-stage court-stage', attrs: { 'aria-label': title } }, [
      ...stageHead(title, [el('span', { text: `대진 ${group.brackets.length}개 · ${group.total}경기 · 끝 ${group.done}` })]),
      el('div', { className: 'court-sheet' }, group.brackets.map((b) => el('div', { className: `court-bracket${b.done === b.total ? ' finished' : ''}` }, [
        el('div', { className: 'court-bracket-head' }, [
          el('h4', { text: b.title }),
          progress(b),
          button('이 대진만', () => choose(b.id), { ariaLabel: `${b.title} 이 대진만 보기` }),
        ]),
        canvas(b, view),
      ]))),
    ]);
  }

  /** focusKey 는 칸(data-seat), focusSelector 는 그 밖의 단추 — 다시 그려도 누른 곳에 초점이 남게. */
  function render(focusKey = null, focusSelector = null) {
    const choose = (id) => { state = { ...state, selected: id, picked: null }; save(); render(null, `.bracket-pick[data-bracket="${CSS.escape(id)}"]`); };
    const group = groups.find((g) => g.key === state.selected);
    const bracket = group ? null : brackets.find((b) => b.id === state.selected) ?? brackets.find((b) => b.id === first);
    root.replaceChildren(index(groups, group?.key ?? bracket.id, choose), group ? courtStage(group, choose) : stage(bracket));
    if (focusSelector) { root.querySelector(focusSelector)?.focus(); return; }
    const key = focusKey ?? remember(ctx.id).focus;
    if (key) {
      root.querySelector(`[data-seat="${CSS.escape(key)}"]`)?.focus();
      if (!focusKey) save();   // 바꾼 뒤 한 번만 초점을 돌려준다
    }
  }
  render();
  return root;
}
