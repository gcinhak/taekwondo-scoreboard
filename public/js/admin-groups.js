// 경기 목록의 '대진별' 보기(2026-12-02 사용자 요청 — 진행 순서로는 한 조의 경기가 흩어져 읽기 어렵다). 코트 안에서 대진(조·체급)마다
// 접히는 묶음 — 머리에 이름·진행(끝/전체)·상태, 끝난 대진은 1~4위. 안에는 그 대진의 경기를 회전 순서로(순번은 코트 진행 순서).
// 진행 순서 자체는 바꾸지 않는다(↑↓ 는 '진행 순서' 보기에서). 대진이 아닌 경기(한 건씩·파일)는 코트 끝 '대진 아닌 경기' 묶음.
import { playerLabel } from '/shared/admin-view.js';
import { bracketsOf, inRoundOrder, standings } from '/shared/bracket-view.js';
import { el } from './dom.js';
import { withFullName } from './admin-ui.js';

const HEADS = Object.freeze(['순번', '번호', '회전', '청', '홍', '상태', '관리']);

function rankLine(rows) {
  return el('p', { className: 'ranks' }, rows.map((r) => {
    const { full, shown } = playerLabel(r.name, r.team);
    return el('span', { className: `rank r${r.rank}` }, [el('strong', { text: `${r.rank}위` }), withFullName(el('span', { text: shown }), full, shown)]);
  }));
}

function group({ title, done, total, ranks, rows, open }) {
  const finished = total > 0 && done === total;
  const head = el('summary', {}, [
    el('span', { className: 'g-title', text: title }),
    el('span', { className: 'g-progress', text: `${done}/${total}` }),
    el('span', { className: `pill ${finished ? 'done' : 'pending'}`, text: finished ? '끝' : '진행 전·중' }),
  ]);
  const table = el('table', { className: 'list grouped' }, [
    el('thead', {}, [el('tr', {}, HEADS.map((h) => el('th', { text: h, attrs: { scope: 'col' } })))]), el('tbody', {}, rows),
  ]);
  const node = el('details', { className: `match-group${finished ? ' finished' : ''}` }, [head, ...(ranks?.length ? [rankLine(ranks)] : []), table]);
  node.open = open;
  return node;
}

/**
 * 한 코트의 대진별 묶음들. row(m, { order, round }) 는 목록 줄(admin-matches.js 의 matchRow — 대진별 모양).
 * @param {object[]} list 그 코트의 경기(진행 순서)
 */
export function groupedCourt(list, row) {
  const order = new Map(list.map((m, i) => [m.id, i + 1]));
  const brackets = bracketsOf(list);
  const inBracket = new Set(brackets.flatMap((b) => b.nodes.map((n) => n.id)));
  const groups = brackets
    .sort((a, b) => Math.min(...a.nodes.map((n) => order.get(n.id))) - Math.min(...b.nodes.map((n) => order.get(n.id))))
    .map((b) => group({
      title: b.title, done: b.done, total: b.total, ranks: standings(b), open: b.done < b.total,
      rows: inRoundOrder(b).map((n) => row(n.match, { order: order.get(n.id), round: n.kind === 'third' ? '3·4위전' : n.round })),
    }));
  const loose = list.filter((m) => !inBracket.has(m.id));
  if (loose.length) {
    groups.push(group({
      title: '대진 아닌 경기', done: loose.filter((m) => m.status === 'done').length, total: loose.length, open: true,
      rows: loose.map((m) => row(m, { order: order.get(m.id), round: m.division })),
    }));
  }
  return groups;
}
