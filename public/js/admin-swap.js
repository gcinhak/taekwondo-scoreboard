// 이름 옆 ⇄ 로 선수 바꾸기(PRD F-09, C-147~C-149 — 2026-12-02 사용자 요청 "이름 옆에 [⇄ 그림] … 클릭하면 선수를 교체할 수 있도록",
// 결정 '목록은 팝업, 대진표는 강조'). 경기 순서 목록의 ⇄ 는 그 자리 옆 작은 창(popover)에 바꿀 수 있는 선수만 묶어 보이고, 고르면
// 바로 맞바꾼다. 대진표의 ⇄ 는 admin-bracket.js 가 자리 바꾸기 모드로 받는다. 어느 쪽이든 바꾼 뒤 알림 줄에 [되돌리기].
import { playerLabel } from '/shared/admin-view.js';
import { seatKey, swapCandidates, swappableSeats } from '/shared/swap-candidates.js';
import { button, el } from './dom.js';
import { call, errorText, input, notify } from './admin-ui.js';

const SIDE = Object.freeze({ chung: '청', hong: '홍' });
const GAP = 4;        // ⇄ 와 창 사이(px)
const EDGE = 8;       // 화면 가장자리 여백(px)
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

/** 후보 한 줄 — '이름(소속)' · 어디(제103경기 준결승 청, 다른 대진이면 대진 이름도). */
function candidateRow(c, showBracket, choose) {
  const { full } = playerLabel(c.name, c.team);
  const where = [showBracket ? c.bracket : '', `제${c.number}경기`, c.round, SIDE[c.slot]].filter(Boolean).join(' ');
  const row = button('', () => choose(c), { className: `cand ${c.slot}`, ariaLabel: `${full} — ${where}` });
  row.replaceChildren(el('span', { className: 'side', text: SIDE[c.slot] }), el('span', { className: 'cand-name', text: full }), el('span', { className: 'cand-where', text: where }));
  row.dataset.search = `${c.name} ${c.team}`.toLowerCase();
  return el('li', {}, [row]);
}

function groupNode(g, choose) {
  const list = el('ul', {}, g.seats.map((c) => candidateRow(c, g.key !== 'bracket', choose)));
  if (g.key === 'other') {
    return el('details', { className: 'cand-group g-other' }, [
      el('summary', {}, [el('span', { text: `${GROUP_HEAD.other} (${g.seats.length})` }), el('span', { className: 'warn', text: '학년·성별이 다릅니다' })]), list,
    ]);
  }
  return el('section', { className: `cand-group g-${g.key}` }, [el('h4', {}, [el('span', { text: GROUP_HEAD[g.key] }), el('span', { className: 'g-name', text: g.title })]), list]);
}

/** 창을 ⇄ 아래(모자라면 위)에, 화면 안에 둔다. */
function place(picker, anchor) {
  const at = anchor.getBoundingClientRect();
  const { width, height } = picker.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(at.left, window.innerWidth - width - EDGE));
  const below = at.bottom + GAP;
  const top = below + height <= window.innerHeight - EDGE ? below : Math.max(EDGE, at.top - GAP - height);
  Object.assign(picker.style, { left: `${left}px`, top: `${top}px` });
}

/** 이름 찾기 — 세 묶음 모두에서, 찾는 글이 있으면 다른 부문 묶음도 편다. */
function filter(picker, query) {
  const q = query.trim().toLowerCase();
  for (const row of picker.querySelectorAll('button.cand')) row.closest('li').hidden = Boolean(q) && !row.dataset.search.includes(q);
  for (const g of picker.querySelectorAll('.cand-group')) {
    g.hidden = ![...g.querySelectorAll('li')].some((li) => !li.hidden);
    if (g.tagName === 'DETAILS' && q) g.open = true;
  }
  picker.querySelector('.cand-none').hidden = [...picker.querySelectorAll('li')].some((li) => !li.hidden);
}

/** 화살표로 오르내리기 — 찾기 칸, 보이는 후보, 다른 부문 묶음의 머리(펴고 접기) 사이를 화면 차례로. */
function arrowKeys(picker, search, e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...picker.querySelectorAll('button.cand, details.cand-group > summary')].filter((b) => b.getClientRects().length > 0);
  const stops = [search, ...rows];
  const i = stops.indexOf(document.activeElement);
  const next = stops[Math.max(0, Math.min(stops.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
  e.preventDefault();
  next?.focus();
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
  picker.append(
    el('p', { className: 'picker-head' }, [el('strong', { text: `제${m.number}경기 ${SIDE[slot]} ${own}` }), el('span', { text: '— 바꿀 선수를 고르십시오' })]),
    search,
    ...groups.map((g) => groupNode(g, choose)),
    el('p', { className: 'hint cand-none', text: groups.length ? '찾는 선수가 없습니다.' : '바꿀 수 있는 선수가 없습니다.' }),
  );
  picker.querySelector('.cand-none').hidden = groups.length > 0;
  // 창 높이가 바뀌면(찾기·다른 부문 펴기) 다시 놓는다 — 아래로 넘쳐 후보가 화면 밖에 남지 않게
  const follow = () => place(picker, anchor);
  search.addEventListener('input', () => { filter(picker, search.value); follow(); });
  picker.addEventListener('keydown', (e) => arrowKeys(picker, search, e));
  picker.addEventListener('toggle', (e) => {
    if (e.target !== picker) { follow(); return; }   // 안쪽 details 의 펴고 접기(이 이벤트는 거품이 없어 잡아서 받는다)
    if (e.newState !== 'closed') return;
    window.removeEventListener('scroll', follow);
    window.removeEventListener('resize', follow);
    picker.remove();
    if (!busy && !picker.dataset.replaced && anchor.isConnected) anchor.focus();   // Esc·바깥 누름 — ⇄ 로 초점을 돌린다
  }, true);
  document.body.append(picker);
  picker.showPopover();
  place(picker, anchor);
  window.addEventListener('scroll', follow, { passive: true });
  window.addEventListener('resize', follow);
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
