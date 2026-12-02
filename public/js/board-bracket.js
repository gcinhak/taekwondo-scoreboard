// 전광판 대진표(PRD F-09, C-146 — 2026-12-02 사용자 요청 "대진표 화면을 전광판에도 보여주는 기능 추가한다").
// 경기 사이에 board.js 가 안내 화면과 번갈아 보인다. 코트가 보낸 대진(view.bracket — 다음 경기가 속한 대진 하나)을 bracket-view.js 로
// 배치하고, 16:9 틀 안에서 칸 수에 맞춰 크기를 정한다(--u = 칸 하나의 높이, cqh). 다음 경기 상자는 노란 테두리로 강조한다.
// 읽기만 한다 — 누를 것이 없다(F-27).
import { bracketsOf } from '/shared/bracket-view.js';
import { el } from './dom.js';

const CANVAS_CQH = 74;      // 대진표가 쓰는 높이(머리 줄·제목·열 제목을 뺀 것)
const CARD_UNITS = 1.6;     // 상자 높이(칸) — 1회전 경기는 2칸
const HEAD_F = 0.25;        // 상자 안 번호 줄의 비율
const ROW_F = 0.375;        // 상자 안 청·홍 줄의 비율
const COL_GAP = 6;          // 열 사이(가로 %)
const SVG_NS = 'http://www.w3.org/2000/svg';
const SIDE = Object.freeze({ chung: '청', hong: '홍' });

/** 위치·크기는 CSSOM 으로(CSP — 전광판은 인라인 style 속성을 막는다). '--' 로 시작하면 사용자 정의 속성. */
const box = (node, style) => {
  for (const [k, v] of Object.entries(style)) { if (k.startsWith('--')) node.style.setProperty(k, v); else node.style[k] = v; }
  return node;
};

function slot(node, side) {
  const m = node.match;
  const name = m[`${side}Name`];
  const wait = node.waits[side];
  const won = m.status === 'done' ? m.result?.winner ?? null : null;
  const state = won ? (won === side ? ' won' : ' lost') : '';
  return el('div', { className: `b-slot ${side}${state}` }, [
    el('span', { className: 'b-side', text: SIDE[side] }),
    el('span', { className: `b-name${name ? '' : ' waiting'}`, text: name || (wait ? `${wait.number} ${wait.who}` : '') }),
    ...(name && m[`${side}Team`] ? [el('span', { className: 'b-team', text: m[`${side}Team`] })] : []),
    ...(won === side ? [el('span', { className: 'b-mark', text: '✓' })] : []),
  ]);
}

/**
 * 대진표 화면. view.bracket 이 없거나 그릴 수 없으면 null.
 * @param {{ bracket?: { focus: string, matches: object[] }, court?: { name: string }|null }} view
 */
export function bracketScreen(view) {
  const [bracket] = bracketsOf(view.bracket?.matches ?? []);
  if (!bracket) return null;
  const cols = bracket.columns.length;
  const colW = (100 - COL_GAP * (cols - 1)) / cols;
  const units = bracket.height + 0.4;
  const left = (col) => col * (colW + COL_GAP);
  const top = (y) => ((y - CARD_UNITS / 2 + 0.2) / units) * 100;
  const focus = view.bracket.focus;
  const next = bracket.nodes.find((n) => n.id === focus);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'b-wires');
  svg.setAttribute('viewBox', `0 0 100 ${units}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const at = new Map(bracket.nodes.map((n) => [n.id, n]));
  for (const e of bracket.edges) {
    const from = at.get(e.from);
    const to = at.get(e.to);
    if (!from || !to) continue;
    const y1 = from.y + 0.2;
    const y2 = to.y + 0.2 - CARD_UNITS / 2 + CARD_UNITS * (HEAD_F + ROW_F * (e.slot === 'chung' ? 0.5 : 1.5));
    const x1 = left(from.col) + colW;
    const mid = x1 + COL_GAP / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M${x1} ${y1} H${mid} V${y2} H${left(to.col)}`);
    path.setAttribute('class', from.match.status === 'done' ? 'done' : '');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
  }

  const cards = bracket.nodes.map((n) => box(el('div', { className: `b-card ${n.match.status}${n.id === focus ? ' focus' : ''}${n.kind === 'third' ? ' third' : ''}` }, [
    el('div', { className: 'b-head' }, [
      el('span', { className: 'b-no', text: `제${n.match.number}경기` }),
      ...(n.kind === 'third' ? [el('span', { className: 'b-tag', text: '3·4위전' })] : []),
      ...(n.id === focus ? [el('span', { className: 'b-next', text: '다음 경기' })] : []),
    ]),
    slot(n, 'chung'), slot(n, 'hong'),
  ]), { left: `${left(n.col)}%`, top: `${top(n.y)}%`, width: `${colW}%`, height: `${(CARD_UNITS / units) * 100}%` }));

  const canvas = box(el('div', { className: 'b-canvas' }, [svg, ...cards]), { '--u': `${CANVAS_CQH / units}cqh` });
  return el('section', { className: 'overlay bracket-screen' }, [
    el('div', { className: 'b-title' }, [
      el('span', { text: `${bracket.title} 대진표` }),
      ...(next ? [el('span', { className: 'b-title-next', text: `다음 — 제${next.match.number}경기 ${next.round}` })] : []),
    ]),
    el('div', { className: 'b-cols' }, bracket.columns.map((round, c) => box(el('span', { text: round }), { left: `${left(c)}%`, width: `${colW}%` }))),
    canvas,
  ]);
}
