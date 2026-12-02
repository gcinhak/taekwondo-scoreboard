// 전광판 대진표(PRD F-09, C-146 — 2026-12-02 사용자 요청). 코트가 대기 목록을 다시 읽을 때 다음 경기(대진이 아니면 지금 경기)가 속한
// 대진 하나를 읽어 둔다. 전광판은 경기 사이에 이것을 대진표로 그린다(public/shared/bracket-view.js 의 bracketsOf 가 배치).
// 결과는 승자·유형만 싣는다(라운드 점수·메모·고친 이력은 전광판에 필요 없다).

const parse = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

const compact = (r) => {
  const result = r.status === 'done' ? parse(r.result) : null;
  return {
    id: r.id, number: r.number, courtId: r.court_id, division: r.division, status: r.status,
    chungName: r.chung_name, chungTeam: r.chung_team, hongName: r.hong_name, hongTeam: r.hong_team,
    result: result ? { resultType: result.resultType, winner: result.winner ?? null } : null,
    next: r.next_match_id ? { id: r.next_match_id, slot: r.next_slot } : null,
    loserNext: r.loser_next_id ? { id: r.loser_next_id, slot: r.loser_next_slot } : null,
  };
};

/** 연결(앞뒤 모두)로 이어진 경기들 — start 에서 넓게 따라간다. */
function component(rows, startId) {
  const near = new Map(rows.map((r) => [r.id, []]));
  for (const r of rows) {
    for (const to of [r.next_match_id, r.loser_next_id]) {
      if (to && near.has(to)) { near.get(r.id).push(to); near.get(to).push(r.id); }
    }
  }
  const seen = new Set([startId]);
  const queue = [startId];
  while (queue.length > 0) for (const id of near.get(queue.shift()) ?? []) if (!seen.has(id)) { seen.add(id); queue.push(id); }
  return rows.filter((r) => seen.has(r.id));
}

/**
 * candidates 가운데 처음으로 대진(연결이 있는 경기)에 속한 경기의 대진. 없으면 null.
 * @param {D1Database} db
 * @param {{ tournamentId: string, candidates: (string|null|undefined)[] }} p
 * @returns {Promise<{ focus: string, matches: object[] }|null>}
 */
export async function bracketAround(db, { tournamentId, candidates }) {
  const ids = candidates.filter(Boolean);
  if (ids.length === 0) return null;
  const { results } = await db.prepare(
    `SELECT id, number, court_id, division, status, result, chung_name, chung_team, hong_name, hong_team,
       next_match_id, next_slot, loser_next_id, loser_next_slot, position
     FROM matches m WHERE tournament_id = ? AND (next_match_id IS NOT NULL OR loser_next_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM matches s WHERE s.next_match_id = m.id OR s.loser_next_id = m.id))
     ORDER BY position, rowid`,
  ).bind(tournamentId).all();
  const focus = ids.find((id) => results.some((r) => r.id === id));
  if (!focus) return null;
  return { focus, matches: component(results, focus).map(compact) };
}
