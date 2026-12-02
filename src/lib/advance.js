// 승자 자동 진출(PRD F-09, C-138, C-139). 경기가 끝나면(코트 확정·관리자 수기 입력·결과 고치기) 승자를 next 칸에, 패자를 loserNext 칸
// (준결승 → 3·4위전)에 넣는다. 끝나지 않게 되면(확정 되돌리기) 칸을 비운다. 칸이 부전승(승자 없는 결과로 아무도 오지 않음)인지는 따로
// 저장하지 않고, 그 칸으로 오는 경기의 결과에서 매번 다시 계산한다 — 한쪽만 부전승이면 그 경기는 자동 부전승(BYE)으로 끝나고 이어 올라간다.
// 시작한 경기(진행 중이거나 사람이 확정·고친 경기)는 바꾸지 않는다. 연결은 늘 앞으로만 가므로(대진 넣기에서 검사) 계산은 끝난다.
import { HttpError } from './http.js';

export const BYE = 'BYE';
const SLOTS = Object.freeze(['chung', 'hong']);
const FIELDS = Object.freeze(['chungName', 'chungTeam', 'hongName', 'hongTeam', 'status', 'endedAt']);
const COLUMNS = Object.freeze({
  chungName: 'chung_name', chungTeam: 'chung_team', hongName: 'hong_name', hongTeam: 'hong_team', status: 'status', endedAt: 'ended_at', result: 'result',
});
const NEXT_STARTED = '다음 경기가 이미 시작해 승자를 바꿀 수 없습니다. 다음 경기를 먼저 처리해 주십시오.';

const other = (slot) => (slot === 'chung' ? 'hong' : 'chung');
const isAuto = (row) => row.status === 'done' && row.result?.auto === true;
/** 진출이 바꿀 수 있는 경기 — 시작 전이거나, 진출이 스스로 끝낸 부전승. */
const isOpen = (row) => row.status === 'pending' || isAuto(row);
const linksOf = (row) => [['winner', row.next], ['loser', row.loserNext]].filter(([, link]) => link);

/** 경기 row 가 winner·loser 쪽으로 보내는 선수 — {name, team}, 아무도 오지 않음(null), 아직 모름(undefined). */
function sent(row, who) {
  if (row.status !== 'done') return undefined;
  const winner = row.result?.winner ?? null;
  if (!winner) return null;
  const side = who === 'winner' ? winner : other(winner);
  const name = row[`${side}Name`];
  return name ? { name, team: row[`${side}Team`] } : null;
}

/** 칸마다 그 칸으로 오는 경기 — `${경기 id}:${칸}` → { from, who }. */
function sourcesOf(rows) {
  const sources = new Map();
  for (const row of rows.values()) for (const [who, link] of linksOf(row)) sources.set(`${link.id}:${link.slot}`, { from: row.id, who });
  return sources;
}

/** 칸 상태 — 'player'(선수가 정해짐), 'bye'(아무도 오지 않음), 'waiting'(아직 모름). 오는 경기가 없는 칸은 적힌 이름으로. */
function slotState(rows, sources, row, slot) {
  const source = sources.get(`${row.id}:${slot}`);
  if (!source) return row[`${slot}Name`] ? 'player' : 'waiting';
  const value = sent(rows.get(source.from), source.who);
  if (value === undefined) return 'waiting';
  return value ? 'player' : 'bye';
}

/** 자동 부전승의 승자 — 'chung'·'hong'·null(두 칸 모두 비어 승자 없음), 부전승이 아니면 undefined. */
function byeWinner([chung, hong]) {
  if (chung === 'bye' && hong === 'bye') return null;
  if (chung === 'player' && hong === 'bye') return 'chung';
  if (chung === 'bye' && hong === 'player') return 'hong';
  return undefined;
}

/** 칸을 채운 뒤 그 경기를 부전승으로 끝내거나, 진출이 끝냈던 부전승을 시작 전으로 되돌린다. */
function settle(rows, sources, row, before, now) {
  const winner = byeWinner(SLOTS.map((slot) => slotState(rows, sources, row, slot)));
  if (winner !== undefined) {
    const kept = isAuto(before) && before.result.winner === winner;
    return { ...row, status: 'done', result: kept ? before.result : { resultType: BYE, winner, auto: true }, endedAt: kept ? before.endedAt : now };
  }
  return isAuto(before) ? { ...row, status: 'pending', result: null, endedAt: null } : row;
}

/** a 가 b 와 다른 칸들(result 는 내용으로 비교). */
const changedFields = (a, b) => [...FIELDS.filter((f) => a[f] !== b[f]), ...(JSON.stringify(a.result) !== JSON.stringify(b.result) ? ['result'] : [])];

/**
 * startId 경기의 지금 결과를 다음 경기들로 흘려 보낸 계획. rows 는 id → 경기 줄(바꾸지 않는다).
 * 시작한 다음 경기의 칸을 바꿔야 하면 { conflict: 그 경기 id } — skipConflicts 면 그 경기만 건너뛴다(코트 확정은 이미 끝난 일이라 막을 수 없다).
 * @returns {{ changes: object[], conflict: string|null }}
 */
export function planAdvance(rows, startId, { now, skipConflicts = false }) {
  const work = new Map(rows);
  const sources = sourcesOf(rows);
  const changed = new Set();
  const queue = [startId];
  while (queue.length > 0) {
    const from = work.get(queue.shift());
    for (const [who, link] of from ? linksOf(from) : []) {
      const target = work.get(link.id);
      if (!target) continue;
      const fill = sent(from, who) ?? { name: '', team: '' };
      const same = target[`${link.slot}Name`] === fill.name && target[`${link.slot}Team`] === fill.team;
      if (!isOpen(target)) {
        if (same || skipConflicts) continue;
        return { changes: [], conflict: target.id };
      }
      const filled = { ...target, [`${link.slot}Name`]: fill.name, [`${link.slot}Team`]: fill.team };
      work.set(target.id, filled);   // 칸 상태 계산이 채운 칸을 보게
      const next = settle(work, sources, filled, target, now);
      work.set(target.id, next);
      if (changedFields(next, rows.get(target.id)).length > 0) changed.add(target.id);
      if (next.status === 'done' || isAuto(target)) queue.push(target.id);
    }
  }
  // changed — 읽은 줄과 다른 칸만(쓸 때 이 칸만 쓴다: 다른 코트가 그 사이 채운 반대쪽 칸을 오래된 값으로 덮지 않게)
  return { changes: [...changed].map((id) => ({ ...work.get(id), changed: changedFields(work.get(id), rows.get(id)) })), conflict: null };
}

function parseResult(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

const rowOf = (r) => ({
  id: r.id, courtId: r.court_id, status: r.status, result: parseResult(r.result), endedAt: r.ended_at,
  chungName: r.chung_name, chungTeam: r.chung_team, hongName: r.hong_name, hongTeam: r.hong_team,
  next: r.next_match_id ? { id: r.next_match_id, slot: r.next_slot } : null,
  loserNext: r.loser_next_id ? { id: r.loser_next_id, slot: r.loser_next_slot } : null,
});

/** 대회의 대진 경기들(연결이 있거나 연결을 받는 경기) — 대진이 없는 대회는 빈 지도. */
export async function loadBracket(db, tournamentId) {
  const { results } = await db.prepare(
    `SELECT id, court_id, status, result, ended_at, chung_name, chung_team, hong_name, hong_team, next_match_id, next_slot, loser_next_id, loser_next_slot
     FROM matches m WHERE tournament_id = ? AND (next_match_id IS NOT NULL OR loser_next_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM matches s WHERE s.next_match_id = m.id OR s.loser_next_id = m.id))`,
  ).bind(tournamentId).all();
  return new Map(results.map((r) => [r.id, rowOf(r)]));
}

/**
 * 계획을 쓰는 문 — 바뀐 칸만 쓰고(두 코트가 같은 다음 경기의 청·홍 칸을 거의 같이 채워도 서로 지우지 않는다), 그 사이 시작한 경기는
 * 건드리지 않는다(상태 조건). guard 가 있으면 그 경기의 결과가 guard.result 일 때만 쓴다(관리자 결과 고치기와 한 batch — 결과 쓰기가
 * 밀리면 진출도 쓰지 않는다).
 */
export function changeStatements(db, changes, guard = null) {
  const guardSql = guard ? ' AND (SELECT result FROM matches WHERE id = ?) IS ?' : '';
  const valueOf = (c, f) => (f === 'result' ? (c.result ? JSON.stringify(c.result) : null) : c[f]);
  return changes.map((c) => db.prepare(
    `UPDATE matches SET ${c.changed.map((f) => `${COLUMNS[f]} = ?`).join(', ')}
     WHERE id = ? AND (status = 'pending' OR (status = 'done' AND json_extract(result, '$.auto') = 1))${guardSql}`,
  ).bind(...c.changed.map((f) => valueOf(c, f)), c.id, ...(guard ? [guard.id, guard.result] : [])));
}

/**
 * 코트에서 확정하거나 되돌린 뒤(court-room) — D1 의 그 경기 결과대로 진출을 쓴다. 시작한 다음 경기는 건너뛴다. 바뀐 경기들의 코트 id.
 * @returns {Promise<string[]>}
 */
export async function advanceAfter(db, { tournamentId, matchId, now }) {
  const rows = await loadBracket(db, tournamentId);
  if (!rows.has(matchId)) return [];
  const { changes } = planAdvance(rows, matchId, { now, skipConflicts: true });
  if (changes.length > 0) await db.batch(changeStatements(db, changes));
  return changes.map((c) => c.courtId);
}

/**
 * 관리자 결과 입력·고치기(results.saveResult) — 새 결과로 진출을 미리 계산한다. 시작한 다음 경기의 칸을 바꿔야 하면 409.
 * @returns {Promise<object[]>} 쓸 변경(changeStatements 로)
 */
export async function planForResult(db, { tournamentId, matchId, status, result, now }) {
  const rows = await loadBracket(db, tournamentId);
  const row = rows.get(matchId);
  if (!row) return [];
  const { changes, conflict } = planAdvance(new Map([...rows, [matchId, { ...row, status, result }]]), matchId, { now });
  if (conflict) throw new HttpError('conflict', NEXT_STARTED);
  return changes;
}
