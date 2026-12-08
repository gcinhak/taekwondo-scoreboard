// 이름 옆 ⇄ 로 선수 바꾸기(PRD F-09, C-147~C-149 — 2026-12-02 사용자 요청 "이름 옆에 [⇄ 그림] … 클릭하면 선수를 교체할 수 있도록",
// 결정 '목록은 팝업, 대진표는 강조'). 경기 순서 목록의 ⇄ 는 화면 가운데 큰 창(popover)에 바꿀 수 있는 선수를 모두 보이고, 고르면
// 바로 맞바꾼다 — 후보는 같은 대진 → 같은 부문 다른 대진 → 다른 부문(펼친 채 주의 표시) 차례로, 경기마다 한 칸(청·홍)을 여러 열로 놓아
// 한눈에 보인다(C-174 — 2026-12-03 사용자 요청 "팝업의 크기를 더 크게하고 변경가능한 선수 목록이 한눈에 다 볼 수 있도록". 전에는 ⇄ 옆
// 좁은 창에 한 줄씩 늘어놓고 다른 부문은 접어 두었다). 대진표의 ⇄ 는 admin-bracket.js 가 자리 바꾸기 모드로 받는다. 어느 쪽이든 바꾼 뒤
// 알림 줄에 [되돌리기].
import { playerLabel } from '/shared/admin-view.js';
import { seatKey, swapCandidates, swappableSeats } from '/shared/swap-candidates.js';
import { button, el } from './dom.js';
import { call, errorText, input, notify } from './admin-ui.js';

const SIDE = Object.freeze({ chung: '청', hong: '홍' });
const GROUP_HEAD = Object.freeze({ bracket: '같은 대진', section: '같은 부문 · 다른 대진', other: '다른 부문' });

/**
 * 칸 — 화면에서 본 이름·소속을 함께 둔다. 서버는 지금 값이 이와 다르면 거절한다(그 사이 다른 화면이 고친 칸을 덮지 않게 — C-148).
 * @typedef {{ matchId: string, slot: 'chung'|'hong', number: string, name: string, team: string }} Seat
 */
/** 경기 m 의 slot 칸(Seat). */
export const seatOf = (m, slot) => ({ matchId: m.id, slot, number: m.number, name: m[`${slot}Name`] ?? '', team: m[`${slot}Team`] ?? '' });

const wire = (seat) => ({ matchId: seat.matchId, slot: seat.slot, name: seat.name, team: seat.team });
/** 서버에 두 칸 맞바꾸기. */
export const postSwap = (a, b) => call('POST', '/api/admin/matches/swap', { a: wire(a), b: wire(b) });

/**
 * 바꾼 뒤 알림 — [되돌리기]는 같은 두 칸을 다시 맞바꾼다. 기대 값은 바꾼 직후의 값(a 칸에 b 의 선수)이라, 그 사이 경기가 시작했거나
 * 다른 화면이 그 칸을 고쳤으면 서버가 거절하고 아무것도 바꾸지 않는다. 되돌린 뒤 초점은 a 칸으로(알림 줄의 단추는 사라진다).
 * @param {{ reload: () => Promise<void> }} ctx
 * @param {Seat} a
 * @param {Seat} b
 */
export function swappedNotice(ctx, a, b) {
  notify(`제${a.number}경기 ${SIDE[a.slot]} ↔ 제${b.number}경기 ${SIDE[b.slot]} 자리를 바꿨습니다.`, 'ok', {
    label: '되돌리기',
    run: async () => {
      try {
        await postSwap({ ...a, name: b.name, team: b.team }, { ...b, name: a.name, team: a.team });
      } catch (err) {
        notify(errorText(err), 'bad');
        return;
      }
      notify('자리를 되돌렸습니다.');
      try {
        await ctx.reload();
        document.querySelector(`[data-seat="${CSS.escape(seatKey(a.matchId, a.slot))}"]`)?.focus();
      } catch {
        notify('되돌렸지만 화면을 다시 읽지 못했습니다. 새로 고침해 확인하십시오.', 'bad');
      }
    },
  });
}

/** ⇄ 단추 — 글자는 CSS 가 그린다(칸 글자에 섞이지 않게). 이름은 '제101경기 청 ○○ 바꾸기'. */
export function swapButton(m, slot, onClick) {
  const name = m[`${slot}Name`] || '빈 칸';
  const node = button('', onClick, { className: 'swap-btn', ariaLabel: `제${m.number}경기 ${SIDE[slot]} ${name} 바꾸기` });
  node.dataset.seat = seatKey(m.id, slot);
  node.title = '선수 바꾸기';
  return node;
}

/** 같은 key 끼리 묶는다 — 처음 나온 차례를 지킨다. */
function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()];
}

/** 후보 칸 단추 — 편(청·홍)과 '이름(소속)'. 단추 이름에는 어디인지도(제103경기 준결승 청, 다른 대진이면 대진 이름도). */
function candidateButton(c, showBracket, choose) {
  const { full } = playerLabel(c.name, c.team);
  const where = [showBracket ? c.bracket : '', `제${c.number}경기`, c.round, SIDE[c.slot]].filter(Boolean).join(' ');
  const row = button('', () => choose(c), { className: `cand ${c.slot}`, ariaLabel: `${full} — ${where}` });
  row.replaceChildren(el('span', { className: 'side', text: SIDE[c.slot] }), el('span', { className: 'cand-name', text: full }));
  row.dataset.search = `${c.name} ${c.team}`.toLowerCase();
  return el('li', { className: c.slot }, [row]);
}

/** 바꿀 칸(⇄ 를 누른 자기 칸) — 같은 경기 칸에 고를 수 없게 표시한다. */
const selfRow = (seat) => el('li', { className: `cand-self ${seat.slot}` }, [
  el('span', { className: 'side', text: SIDE[seat.slot] }),
  el('span', { className: 'cand-name', text: playerLabel(seat.name, seat.team).full || '빈 칸' }),
  el('span', { className: 'self-tag', text: '바꿀 칸' }),
]);

/** 경기 칸 — 머리(제103경기 준결승)와 청·홍 차례의 후보. 자기 경기면 자기 칸도 그 자리에. */
function matchCard(cands, seat, showBracket, choose) {
  const [first] = cands;
  const rows = [
    ...cands.map((c) => ({ slot: c.slot, node: candidateButton(c, showBracket, choose) })),
    ...(first.matchId === seat.matchId ? [{ slot: seat.slot, node: selfRow(seat) }] : []),
  ].sort((a, b) => Number(a.slot === 'hong') - Number(b.slot === 'hong'));
  return el('div', { className: 'cand-match' }, [
    el('p', { className: 'cand-match-head', text: [`제${first.number}경기`, first.round].filter(Boolean).join(' ') }),
    el('ul', {}, rows.map((r) => r.node)),
  ]);
}

/** 경기 칸들을 여러 열로. */
const matchGrid = (cands, seat, showBracket, choose) => el('div', { className: 'cand-grid' },
  groupBy(cands, (c) => c.matchId).map((same) => matchCard(same, seat, showBracket, choose)));

/** 후보 묶음 — 같은 대진은 경기 칸들, 다른 대진·다른 부문은 대진 이름마다 경기 칸들. 다른 부문도 펼쳐 둔다(주의 표시). */
function groupNode(g, seat, choose) {
  const head = el('h4', {}, [
    el('span', { text: GROUP_HEAD[g.key] }),
    ...(g.title ? [el('span', { className: 'g-name', text: g.title })] : []),
    el('span', { className: 'g-count', text: `${g.seats.length}명` }),
    ...(g.key === 'other' ? [el('span', { className: 'warn', text: '학년·성별이 다릅니다' })] : []),
  ]);
  // 대진들도 옆으로 이어 놓는다(작은 대진마다 줄을 바꾸면 빈칸이 많아 한눈에 들어오지 않는다)
  const body = g.key === 'bracket'
    ? matchGrid(g.seats, seat, false, choose)
    : el('div', { className: 'cand-brackets' }, groupBy(g.seats, (c) => c.bracket).map((same) => el('div', { className: 'cand-bracket' }, [
      el('h5', { text: same[0].bracket }), matchGrid(same, seat, true, choose),
    ])));
  return el('section', { className: `cand-group g-${g.key}` }, [head, body]);
}

/** 이름 찾기 — 세 묶음 모두에서 맞는 선수만, 맞는 선수가 없는 경기 칸·대진·묶음은 숨긴다. */
function filter(picker, query) {
  const q = query.trim().toLowerCase();
  for (const row of picker.querySelectorAll('button.cand')) row.closest('li').hidden = Boolean(q) && !row.dataset.search.includes(q);
  const shows = (node) => [...node.querySelectorAll('button.cand')].some((b) => !b.closest('li').hidden);
  for (const node of picker.querySelectorAll('.cand-match, .cand-bracket, .cand-group')) node.hidden = !shows(node);
  picker.querySelector('.cand-none').hidden = shows(picker);
}

/** 화살표로 옮겨 가기 — 찾기 칸과 보이는 후보 사이를 화면 차례로(↓→ 다음, ↑← 앞). 찾기 칸 안의 ←→ 는 글자 사이를 옮긴다. */
function arrowKeys(picker, search, e) {
  const step = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step || (document.activeElement === search && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) return;
  const stops = [search, ...[...picker.querySelectorAll('button.cand')].filter((b) => b.getClientRects().length > 0)];
  const i = stops.indexOf(document.activeElement);
  e.preventDefault();
  stops[Math.max(0, Math.min(stops.length - 1, i + step))]?.focus();
}

/** ⇄ 를 누른 칸의 후보 창. 고르면 바로 바꾸고 다시 읽은 뒤 같은 칸의 ⇄ 로 초점을 돌린다. */
function openPicker(ctx, matches, swappable, m, slot, anchor) {
  const previous = document.querySelector('.swap-picker');
  if (previous) {
    previous.dataset.replaced = 'true';   // 옛 창의 닫힘(비동기)이 새 창의 초점을 ⇄ 로 빼앗지 않게
    previous.hidePopover();
  }
  const seat = seatOf(m, slot);
  const own = playerLabel(m[`${slot}Name`], m[`${slot}Team`]).full || '빈 칸';
  const groups = swapCandidates(matches, seat, swappable);
  const search = input({ type: 'search', placeholder: '이름 찾기', 'aria-label': '바꿀 선수 이름 찾기' });
  const picker = el('div', { className: 'swap-picker', attrs: { popover: 'auto', role: 'dialog', 'aria-label': `제${m.number}경기 ${SIDE[slot]} ${own} 바꾸기` } });
  let busy = false;
  const choose = async (c) => {
    if (busy) return;
    busy = true;
    picker.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await postSwap(seat, c);
    } catch (err) {
      busy = false;
      picker.hidePopover();
      notify(errorText(err), 'bad');
      return;
    }
    picker.hidePopover();
    swappedNotice(ctx, seat, c);
    try {
      await ctx.reload();
      document.querySelector(`.swap-btn[data-seat="${CSS.escape(seatKey(seat.matchId, seat.slot))}"]`)?.focus();
    } catch {
      notify('자리는 바꿨지만 화면을 다시 읽지 못했습니다. 새로 고침해 확인하십시오.', 'bad');
    }
  };
  const total = groups.reduce((n, g) => n + g.seats.length, 0);
  picker.append(
    el('header', { className: 'picker-top' }, [
      el('p', { className: 'picker-head' }, [
        el('strong', { text: `제${m.number}경기 ${SIDE[slot]} ${own}` }),
        el('span', { text: `— 바꿀 선수를 고르십시오${total ? `(${total}명)` : ''}` }),
      ]),
      search,
      button('닫기', () => picker.hidePopover(), { className: 'picker-close' }),
    ]),
    el('div', { className: 'picker-body' }, [
      ...groups.map((g) => groupNode(g, seat, choose)),
      el('p', { className: 'hint cand-none', text: groups.length ? '찾는 선수가 없습니다.' : '바꿀 수 있는 선수가 없습니다.' }),
    ]),
  );
  picker.querySelector('.cand-none').hidden = groups.length > 0;
  search.addEventListener('input', () => filter(picker, search.value));
  picker.addEventListener('keydown', (e) => arrowKeys(picker, search, e));
  picker.addEventListener('toggle', (e) => {
    if (e.newState !== 'closed') return;
    picker.remove();
    if (!busy && !picker.dataset.replaced && anchor.isConnected) anchor.focus();   // Esc·바깥 누름·[닫기] — ⇄ 로 초점을 돌린다
  });
  document.body.append(picker);
  picker.showPopover();
  search.focus();
}

/**
 * 경기 순서 목록의 ⇄ — 대회가 끝났으면 없다.
 * @param {{ closed: boolean, reload: () => Promise<void> }} ctx
 * @param {object[]} matches 그 대회의 모든 경기(다른 코트의 후보도 보이게)
 */
export function listSwapper(ctx, matches) {
  const swappable = ctx.closed ? new Set() : swappableSeats(matches);
  return {
    has: (m, slot) => swappable.has(seatKey(m.id, slot)),
    button: (m, slot) => {
      const node = swapButton(m, slot, (e) => openPicker(ctx, matches, swappable, m, slot, e.currentTarget));
      node.setAttribute('aria-haspopup', 'dialog');
      return node;
    },
  };
}
