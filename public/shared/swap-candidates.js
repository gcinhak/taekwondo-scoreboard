// 이름 옆 ⇄ 로 선수 바꾸기(PRD F-09, C-147 — 2026-12-02 사용자 요청·결정 '목록은 팝업, 대진표는 강조'). 순수 모듈.
// 바꿀 수 있는 칸은 서버 matches.swapSlots 의 규칙과 같다 — 시작 전 경기이고, 앞 경기의 승자·패자가 들어오지 않는 칸.
// 후보는 그런 칸 가운데 선수가 있는 칸을 같은 대진 → 같은 부문(학년·성별)의 다른 대진 → 다른 부문 차례로 묶는다.
import { bracketsOf, roundOf, titleOf } from './bracket-view.js';

const SLOTS = Object.freeze(['chung', 'hong']);
const CLASS_SUFFIX = /(?:\s(?:[-+]\d+(?:\.\d+)?kg|\d+조))+$/;   // 체급 안 4명 조(C-154)는 '-45kg 1조' 둘을 함께
const GROUP_ORDER = Object.freeze(['bracket', 'section', 'other']);

export const seatKey = (matchId, slot) => `${matchId}:${slot}`;

/** 대진 이름 → 부문 이름(체급 '-45kg'·'+45kg', 조 '1조'를 뗀다 — 단체전은 그대로라 개인전과 섞이지 않는다). */
export const sectionOf = (title) => (title ?? '').replace(CLASS_SUFFIX, '');

/**
 * 바꿀 수 있는 칸들(seatKey). 선수 없는 칸도 든다 — 그 칸의 ⇄ 로 다른 칸의 선수를 데려온다.
 * @param {{id:string, status:string, next?:{id:string, slot:string}|null, loserNext?:{id:string, slot:string}|null}[]} matches
 * @returns {Set<string>}
 */
export function swappableSeats(matches) {
  const fed = new Set(matches.flatMap((m) => [m.next, m.loserNext].filter(Boolean).map((t) => seatKey(t.id, t.slot))));
  return new Set(matches.filter((m) => m.status === 'pending')
    .flatMap((m) => SLOTS.map((s) => seatKey(m.id, s)))
    .filter((key) => !fed.has(key)));
}

/** 경기 id → 대진({ key, title }). 연결이 있는 경기는 대진표의 묶음, 없는 경기는 부문 이름(회전 뺀)으로. */
function bracketIndex(matches) {
  const index = new Map();
  for (const b of bracketsOf(matches)) for (const n of b.nodes) index.set(n.id, { key: `b:${b.id}`, title: b.title });
  for (const m of matches) if (!index.has(m.id)) index.set(m.id, { key: `d:${titleOf(m.division)}`, title: titleOf(m.division) });
  return index;
}

/**
 * ⇄ 를 누른 칸의 후보 묶음 — 빈 묶음은 뺀다. 바꿀 수 없는 칸이면 [].
 * key: 'bracket'(같은 대진 — title 은 대진 이름), 'section'(같은 부문의 다른 대진 — title 은 부문 이름), 'other'(다른 부문 — title '').
 * @param {object[]} matches 관리 API 의 경기 목록(next·loserNext 포함)
 * @param {{matchId:string, slot:'chung'|'hong'}} seat
 * @param {Set<string>} [swappable] swappableSeats(matches) — 여러 번 부를 때 넘긴다
 * @returns {{key:'bracket'|'section'|'other', title:string, seats:{matchId:string, slot:string, number:string, round:string, bracket:string, name:string, team:string}[]}[]}
 */
export function swapCandidates(matches, seat, swappable = swappableSeats(matches)) {
  if (!swappable.has(seatKey(seat.matchId, seat.slot))) return [];
  const index = bracketIndex(matches);
  const mine = index.get(seat.matchId);
  const groupOf = (id) => {
    const b = index.get(id);
    if (b.key === mine.key) return 'bracket';
    return sectionOf(b.title) === sectionOf(mine.title) ? 'section' : 'other';
  };
  const seats = matches.flatMap((m) => SLOTS.map((slot) => ({ m, slot })))
    .filter(({ m, slot }) => swappable.has(seatKey(m.id, slot)) && m[`${slot}Name`] && !(m.id === seat.matchId && slot === seat.slot))
    .map(({ m, slot }) => ({ group: groupOf(m.id), matchId: m.id, slot, number: m.number, round: roundOf(m.division), bracket: index.get(m.id).title, name: m[`${slot}Name`], team: m[`${slot}Team`] ?? '' }));
  const titles = { bracket: mine.title, section: sectionOf(mine.title), other: '' };
  return GROUP_ORDER
    .map((key) => ({ key, title: titles[key], seats: seats.filter((s) => s.group === key).map(({ group, ...rest }) => rest) }))
    .filter((g) => g.seats.length > 0);
}
