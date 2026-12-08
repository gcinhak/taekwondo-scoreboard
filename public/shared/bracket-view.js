// 대진표 보기 배치(PRD F-09, C-144 — 2026-12-02 사용자 요청). 순수 모듈 — 관리 화면 경기 탭의 대진표가 쓴다.
// 넣은 경기 목록(다음 경기 연결 next·loserNext 가 있는 경기)을 연결로 묶어 대진마다 나누고, 결승에서 거꾸로 따라가며 열(회전)과
// 세로 위치(칸 단위)를 정한다. 칸은 들어오는 경기가 있으면 그 경기의 높이, 없으면(1회전·부전승으로 미리 채운 칸) 1칸. 경기는 들어오는
// 두 칸의 가운데. 3·4위전은 결승 열 아래. 승자 연결만 선(edges)으로 그리고, 패자 연결은 칸 글('105 패자')로 보인다.

const ROUND = /\s(결승|준결승|\d+강|3·4위전)$/;
const SLOTS = Object.freeze(['chung', 'hong']);
const THIRD_GAP = 3;   // 결승 대진 아래 3·4위전까지 칸 수

/** 부문 글 끝의 회전 이름('준결승' 등), 없으면 ''. */
export const roundOf = (division) => ROUND.exec(division ?? '')?.[1] ?? '';
/** 부문 글에서 회전을 뗀 대진 이름. */
export const titleOf = (division) => (division ?? '').replace(ROUND, '');

/** 연결로 이어진 경기 묶음들(목록 차례). */
function components(linked) {
  const parent = new Map(linked.map((m) => [m.id, m.id]));
  const find = (id) => (parent.get(id) === id ? id : find(parent.get(id)));
  const join = (a, b) => { if (parent.has(a) && parent.has(b)) parent.set(find(a), find(b)); };
  for (const m of linked) { if (m.next) join(m.id, m.next.id); if (m.loserNext) join(m.id, m.loserNext.id); }
  const groups = new Map();
  for (const m of linked) groups.set(find(m.id), [...(groups.get(find(m.id)) ?? []), m]);
  return [...groups.values()];
}

/** 한 대진의 배치. */
function layout(members) {
  const feeder = new Map();       // `${id}:${slot}` → 승자가 오는 경기
  const loserFeeder = new Map();  // `${id}:${slot}` → 패자가 오는 경기
  for (const m of members) {
    if (m.next) feeder.set(`${m.next.id}:${m.next.slot}`, m);
    if (m.loserNext) loserFeeder.set(`${m.loserNext.id}:${m.loserNext.slot}`, m);
  }
  const thirdIds = new Set(members.filter((m) => m.loserNext).map((m) => m.loserNext.id));
  const root = members.find((m) => !m.next && !thirdIds.has(m.id));
  if (!root) return null;
  const sizes = new Map();
  const size = (m) => {
    if (!sizes.has(m.id)) sizes.set(m.id, SLOTS.reduce((n, s) => n + (feeder.has(`${m.id}:${s}`) ? size(feeder.get(`${m.id}:${s}`)) : 1), 0));
    return sizes.get(m.id);
  };
  const placed = [];
  const place = (m, top, dist) => {
    let at = top;
    const centers = SLOTS.map((s) => {
      const f = feeder.get(`${m.id}:${s}`);
      if (!f) { at += 1; return at - 0.5; }
      const center = place(f, at, dist + 1);
      at += size(f);
      return center;
    });
    const y = (centers[0] + centers[1]) / 2;
    placed.push({ match: m, dist, y });
    return y;
  };
  place(root, 0, 0);
  const depth = Math.max(...placed.map((p) => p.dist)) + 1;
  const height = size(root);
  const waitsOf = (m) => Object.fromEntries(SLOTS.flatMap((s) => {
    const w = feeder.get(`${m.id}:${s}`);
    const l = loserFeeder.get(`${m.id}:${s}`);
    if (w) return [[s, { number: w.number, who: '승자' }]];
    return l ? [[s, { number: l.number, who: '패자' }]] : [];
  }));
  const node = (m, col, y, kind) => ({ id: m.id, match: m, round: roundOf(m.division), col, y, kind, waits: waitsOf(m) });
  const main = placed.map((p) => node(p.match, depth - 1 - p.dist, p.y, 'main'));
  const thirds = members.filter((m) => thirdIds.has(m.id) && !placed.some((p) => p.match.id === m.id))
    .map((m, i) => node(m, depth - 1, height + THIRD_GAP / 2 + i * THIRD_GAP, 'third'));
  const nodes = [...main, ...thirds].sort((a, b) => a.col - b.col || a.y - b.y);
  const columns = Array.from({ length: depth }, (_, c) => main.find((n) => n.col === c)?.round ?? '');
  const edges = main.filter((n) => n.match.next).map((n) => ({ from: n.id, to: n.match.next.id, slot: n.match.next.slot }));
  return { title: titleOf(root.division), root, nodes, columns, edges, height: height + (thirds.length ? THIRD_GAP * thirds.length : 0) };
}

/**
 * 경기 목록 → 대진들. 연결이 없는 경기는 빠진다(목록 보기에서만 본다).
 * @param {{id:string, number:string, courtId:string|null, division:string, status:string, next:{id:string, slot:string}|null, loserNext:object|null}[]} matches
 * @returns {{ id:string, title:string, courtId:string|null, nodes:object[], columns:string[], edges:object[], height:number, done:number, total:number }[]}
 */
export function bracketsOf(matches) {
  const targets = new Set(matches.flatMap((m) => [m.next?.id, m.loserNext?.id]).filter(Boolean));
  const linked = matches.filter((m) => m.next || m.loserNext || targets.has(m.id));
  return components(linked).map(layout).filter(Boolean).map((b) => ({
    id: b.root.id, title: b.title, courtId: b.root.courtId ?? null, nodes: b.nodes, columns: b.columns, edges: b.edges, height: b.height,
    done: b.nodes.filter((n) => n.match.status === 'done').length, total: b.nodes.length,
  }));
}

/** 묶어 보기(대진별)의 차례 — 회전 순서(앞 회전 먼저), 3·4위전은 결승 앞, 같은 회전은 위에서 아래로. */
export function inRoundOrder(bracket) {
  const key = (n) => n.col * 2 - (n.kind === 'third' ? 1 : 0);
  return [...bracket.nodes].sort((a, b) => key(a) - key(b) || a.y - b.y);
}

/**
 * 한 코트의 대진들을 진행 순서대로(그 대진의 가장 앞 경기 — 대진별 보기·코트 전체 대진표, C-173).
 * @param {{ nodes: { match: { position?: number } }[] }[]} brackets 한 코트의 대진(position 은 코트 안 진행 순서)
 */
export function inPlayOrder(brackets) {
  const first = (b) => Math.min(...b.nodes.map((n) => n.match.position ?? Number.POSITIVE_INFINITY));
  return [...brackets].sort((a, b) => first(a) - first(b));
}

/**
 * 코트에서 다음에 할 경기(C-173) — 시작 전 경기 가운데 진행 순서가 가장 앞. 없으면 null.
 * @param {{ id: string, courtId: string|null, status: string, position: number }[]} matches
 * @returns {string|null}
 */
export function nextPendingId(matches, courtId) {
  const pending = matches.filter((m) => m.courtId === courtId && m.status === 'pending');
  return pending.reduce((best, m) => (!best || m.position < best.position ? m : best), null)?.id ?? null;
}

const sideOf = (m, slot) => ({ name: m[`${slot}Name`], team: m[`${slot}Team`] });
export const PODIUM_COLUMNS = Object.freeze(['대진', '순위', '이름', '소속']);
const other = (slot) => (slot === 'chung' ? 'hong' : 'chung');

/**
 * 대진이 모두 끝났을 때의 순위 — 1위 결승 승자, 2위 결승 패자, 3·4위는 3·4위전 승·패(3·4위전이 없으면 준결승 패자 둘이 공동 3위).
 * 끝나지 않았으면 null. 선수가 없는 자리(부전승)는 뺀다.
 * @returns {{rank:number, name:string, team:string}[]|null}
 */
export function standings(bracket) {
  if (bracket.done < bracket.total) return null;
  const final = bracket.nodes.find((n) => n.id === bracket.id)?.match;
  const win = final?.result?.winner;
  if (!win) return null;
  const rows = [{ rank: 1, ...sideOf(final, win) }, { rank: 2, ...sideOf(final, other(win)) }];
  const third = bracket.nodes.find((n) => n.kind === 'third')?.match;
  if (third?.result?.winner) {
    rows.push({ rank: 3, ...sideOf(third, third.result.winner) }, { rank: 4, ...sideOf(third, other(third.result.winner)) });
  } else if (!third) {
    for (const n of bracket.nodes.filter((x) => x.match.next?.id === final.id)) {
      const w = n.match.result?.winner;
      if (w) rows.push({ rank: 3, ...sideOf(n.match, other(w)) });
    }
  }
  return rows.filter((r) => r.name);
}

/**
 * 시상 순위 모아 보기(C-158 — 2026-12-02 걸어 보기 개선: 순위가 대진별 묶음을 하나씩 펼쳐야 보였다). 대진마다 이름·진행·순위(끝났을 때만).
 * @param {object[]} matches 관리 API 의 경기 목록
 * @returns {{ title: string, courtId: string|null, done: number, total: number, ranks: {rank:number, name:string, team:string}[]|null }[]}
 */
export function podium(matches) {
  return bracketsOf(matches).map((b) => ({ title: b.title, courtId: b.courtId, done: b.done, total: b.total, ranks: standings(b) }));
}

/** 순위 내려받기 줄 — 머리글과 끝난 대진의 순위(한 줄에 한 사람). */
export function podiumRows(matches) {
  const rows = podium(matches).filter((b) => b.ranks)
    .flatMap((b) => b.ranks.map((r) => [b.title, `${r.rank}위`, r.name, r.team ?? '']));
  return [[...PODIUM_COLUMNS], ...rows];
}
