// 경기 목록(PRD F-03, F-04, C-60, C-61). 칸 검사는 public/shared/match-list.js 한 곳 — 화면 미리보기와 같은 규칙이다.
// 시작 전(pending) 경기만 고치고 옮기고 지운다. 상태 조건을 UPDATE·DELETE 문 안에 넣어, 그 사이 코트가 불러온 경기는 건드리지 않는다.
// 다른 대회의 코트·프리셋은 쓸 수 없다(C-121) — 코트·프리셋은 그 대회 것 가운데에서만 찾는다.
import { MAX_ROWS, checkMatchRows, checkTexts, inUse, nextNumber } from '../../public/shared/match-list.js';
import { auditIfChanged, auditStatement } from './audit.js';
import { batchUnique } from './db.js';
import { HttpError } from './http.js';

const NOT_PENDING = '시작했거나 끝난 경기는 바꿀 수 없습니다.';
const DUPLICATE_NUMBER = '이미 있는 경기 번호입니다.';
const MAX_ORDER_IDS = 1_000;
const DRAW_KEY_MAX = 40;
const SLOT_NAMES = new Set(['chung', 'hong']);
const BAD_DRAW = '대진의 경기 연결이 올바르지 않습니다. 대진을 다시 짜 주십시오.';

/** 끝난 경기의 지금 결과(유형·승자·메모·라운드) — 관리 화면이 고치기 칸을 채운다(F-07). 이력(edits)은 내보내기에만. */
function resultSummary(text) {
  if (!text) return null;
  try {
    const r = JSON.parse(text);
    return { resultType: r.resultType, winner: r.winner ?? null, note: r.note ?? null, rounds: r.rounds ?? [] };
  } catch {
    return null;
  }
}

const matchView = (r) => ({
  id: r.id, number: r.number, courtId: r.court_id, position: r.position, division: r.division,
  chungName: r.chung_name, chungTeam: r.chung_team, hongName: r.hong_name, hongTeam: r.hong_team,
  presetId: r.preset_id, status: r.status, extra: r.extra === 1, manual: r.manual === 1,
  result: r.status === 'done' ? resultSummary(r.result) : null,
  // 다음 경기 연결(F-09) — 관리 화면의 대진표 보기가 그린다(C-144)
  next: r.next_match_id ? { id: r.next_match_id, slot: r.next_slot } : null,
  loserNext: r.loser_next_id ? { id: r.loser_next_id, slot: r.loser_next_slot } : null,
});

/** 그 대회의 코트·프리셋·쓰인 경기 번호. 대회가 없으면 null. */
async function contextOf(db, tournamentId) {
  const [tournament, courts, presets, numbers] = await db.batch([
    db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId),
    db.prepare('SELECT id, name, position FROM courts WHERE tournament_id = ? ORDER BY position').bind(tournamentId),
    db.prepare('SELECT id, name, is_default, in_use FROM presets WHERE tournament_id = ?').bind(tournamentId),
    db.prepare('SELECT number FROM matches WHERE tournament_id = ?').bind(tournamentId),
  ]);
  if (tournament.results.length === 0) return null;
  return {
    courts: courts.results,
    presets: presets.results.map((p) => ({ id: p.id, name: p.name, isDefault: p.is_default === 1, inUse: p.in_use !== 0 })),
    usedNumbers: numbers.results.map((n) => n.number),
  };
}

async function lastPositions(db, tournamentId) {
  const { results } = await db.prepare('SELECT court_id, MAX(position) AS last FROM matches WHERE tournament_id = ? GROUP BY court_id')
    .bind(tournamentId).all();
  return new Map(results.map((r) => [r.court_id, r.last]));
}

/** 코트마다 끝에 이어 붙일 순서를 매긴다. */
function withPositions(matches, lastByCourt) {
  const last = new Map(lastByCourt);
  return matches.map((m) => {
    const position = (last.get(m.courtId) ?? 0) + 1;
    last.set(m.courtId, position);
    return { ...m, position };
  });
}

const insertStatement = (db, tournamentId, m) => db.prepare(
  `INSERT INTO matches (id, tournament_id, court_id, number, position, division, chung_name, chung_team, hong_name, hong_team, preset_id, extra)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).bind(m.id, tournamentId, m.courtId, m.number, m.position, m.division, m.chungName, m.chungTeam, m.hongName, m.hongTeam, m.presetId, m.extra ? 1 : 0);

const runUnique = (db, statements) => batchUnique(db, statements, DUPLICATE_NUMBER);

/** 코트별 끝난 경기 수와 남은(시작 전) 경기 수(F-06). */
export async function matchCounts(db, tournamentId) {
  const { results } = await db.prepare(
    `SELECT court_id, SUM(status = 'done') AS done, SUM(status = 'pending') AS remaining FROM matches
     WHERE tournament_id = ? GROUP BY court_id`,
  ).bind(tournamentId).all();
  return new Map(results.map((r) => [r.court_id, { done: r.done, remaining: r.remaining }]));
}

export async function listMatches(db, tournamentId) {
  if (!(await db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId).first())) return null;
  const { results } = await db.prepare(
    `SELECT m.* FROM matches m LEFT JOIN courts c ON c.id = m.court_id
     WHERE m.tournament_id = ? ORDER BY c.position IS NULL, c.position, m.position, m.rowid`,
  ).bind(tournamentId).all();
  return results.map(matchView);
}

/**
 * CSV 가져오기 — 정상 행만 넣고 오류 행은 행 번호와 함께 돌려준다(C-60). dryRun 이면 넣지 않는다(미리보기). 대회가 없으면 null.
 * @param {string[][]} rows
 */
export async function importMatches(db, { tournamentId, rows, dryRun, actor, now }) {
  const ctx = await contextOf(db, tournamentId);
  if (!ctx) return null;
  const { matches, errors } = checkMatchRows(rows, ctx);
  if (dryRun || matches.length === 0) return { matches, errors, inserted: 0 };
  const placed = withPositions(matches.map((m) => ({ ...m, id: crypto.randomUUID() })), await lastPositions(db, tournamentId));
  await runUnique(db, [
    ...placed.map((m) => insertStatement(db, tournamentId, m)),
    auditStatement(db, { tournamentId, actor, action: 'match.import', detail: { count: placed.length }, now }),
  ]);
  return { matches, errors, inserted: placed.length, courtIds: placed.map((m) => m.courtId) };
}

/**
 * 대진 모양 검사(F-09) — key 는 겹치지 않고, 다음 경기 연결(next·loserNext)은 같은 묶음 안의 뒤쪽 경기의 빈 칸 하나씩만 가리킨다
 * (앞으로만 가므로 진출 계산이 끝난다 — src/lib/advance.js). 선수 칸은 다듬은 값으로 본다.
 */
function checkDrawShape(list, fields) {
  const index = new Map(list.map((m, i) => [m.key, i]));
  if (index.size !== list.length || ![...index.keys()].every((k) => typeof k === 'string' && k.length > 0 && k.length <= DRAW_KEY_MAX)) {
    throw new HttpError('invalid', BAD_DRAW);
  }
  const taken = new Set();
  list.forEach((m, i) => {
    for (const link of [m.next, m.loserNext]) {
      if (link === undefined || link === null) continue;
      const at = index.get(link?.key);
      const spot = `${link?.key}:${link?.slot}`;
      const ok = typeof link === 'object' && at > i && SLOT_NAMES.has(link.slot) && !taken.has(spot) && fields[at][`${link.slot}Name`] === '';
      if (!ok) throw new HttpError('invalid', BAD_DRAW);
      taken.add(spot);
    }
  });
}

const drawInsert = (db, tournamentId, m) => db.prepare(
  `INSERT INTO matches (id, tournament_id, court_id, number, position, division, chung_name, chung_team, hong_name, hong_team, preset_id,
     next_match_id, next_slot, loser_next_id, loser_next_slot)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).bind(m.id, tournamentId, m.courtId, m.number, m.position, m.division, m.chungName, m.chungTeam, m.hongName, m.hongTeam, m.presetId,
  m.next?.id ?? null, m.next?.slot ?? null, m.loserNext?.id ?? null, m.loserNext?.slot ?? null);

/**
 * 명단으로 짠 대진 넣기(F-09, C-138) — 경기와 다음 경기 연결을 한 batch 로. 번호는 코트마다 비어 있는 것부터(101, 102 …), 코트 끝에 붙인다.
 * list 는 public/shared/bracket.js 의 makeDraw 경기(key·courtId·division·선수 칸·presetId?·next?·loserNext?). 대회가 없으면 null.
 */
export async function insertDraw(db, { tournamentId, list, actor, now }) {
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_ROWS || !list.every((m) => m && typeof m === 'object')) {
    throw new HttpError('invalid', BAD_DRAW);
  }
  const ctx = await contextOf(db, tournamentId);
  if (!ctx) return null;
  const fields = list.map((m) => resolveFields(ctx, { ...m, number: '' }));
  checkDrawShape(list, fields);
  const used = new Set(ctx.usedNumbers);
  const ids = new Map(list.map((m) => [m.key, crypto.randomUUID()]));
  const linkOf = (link) => (link ? { id: ids.get(link.key), slot: link.slot } : null);
  const numbered = fields.map(({ courtPosition, ...f }, i) => {
    const number = nextNumber(courtPosition, used);
    used.add(number);
    return { ...f, number, id: ids.get(list[i].key), next: linkOf(list[i].next), loserNext: linkOf(list[i].loserNext) };
  });
  const placed = withPositions(numbered, await lastPositions(db, tournamentId));
  await runUnique(db, [
    ...[...placed].reverse().map((m) => drawInsert(db, tournamentId, m)),   // 연결 받는 경기가 먼저 있어야 한다(외래 키)
    auditStatement(db, { tournamentId, actor, action: 'match.draw', detail: { count: placed.length }, now }),
  ]);
  return { inserted: placed.length, courtIds: placed.map((m) => m.courtId) };
}

/** 칸 검사 + 그 대회의 코트·프리셋 찾기. 프리셋이 비면 keepPresetId(수정 — 지금 프리셋), 그것도 없으면 기본 프리셋. */
function resolveFields(ctx, input, keepPresetId = null) {
  const checked = checkTexts(input);
  if (checked.message) throw new HttpError('invalid', checked.message);
  const court = ctx.courts.find((c) => c.id === input.courtId);
  if (!court) throw new HttpError('invalid', '코트를 확인해 주십시오.');
  const wanted = input.presetId || keepPresetId;
  const preset = wanted ? ctx.presets.find((p) => p.id === wanted) : ctx.presets.find((p) => p.isDefault);
  if (!preset) throw new HttpError('invalid', '규칙을 확인해 주십시오.');
  // 끈 규칙(C-151)은 새로 고를 수 없다 — 이미 그 규칙인 경기를 고칠 때(지금 규칙 그대로)는 둔다
  if (!inUse(preset) && preset.id !== keepPresetId) throw new HttpError('invalid', '사용하지 않는 규칙입니다. 규칙 탭에서 [사용]을 켜십시오.');
  return { ...checked.value, courtId: court.id, courtPosition: court.position, presetId: preset.id };
}

/** 경기 한 건 추가(F-03). 번호를 비우면 코트 번호 + 일련번호. 대회가 없으면 null. */
export async function addMatch(db, { tournamentId, input, actor, now }) {
  const ctx = await contextOf(db, tournamentId);
  if (!ctx) return null;
  const { courtPosition, ...fields } = resolveFields(ctx, input);
  const number = fields.number || nextNumber(courtPosition, new Set(ctx.usedNumbers));
  const [placed] = withPositions([{ ...fields, number, id: crypto.randomUUID() }], await lastPositions(db, tournamentId));
  await runUnique(db, [
    insertStatement(db, tournamentId, placed),
    auditStatement(db, { tournamentId, actor, action: 'match.create', target: placed.id, now }),
  ]);
  return matchView({ ...toRow(placed), status: 'pending', extra: 0, manual: 0 });
}

const toRow = (m) => ({
  id: m.id, number: m.number, court_id: m.courtId, position: m.position, division: m.division,
  chung_name: m.chungName, chung_team: m.chungTeam, hong_name: m.hongName, hong_team: m.hongTeam, preset_id: m.presetId,
});

const findMatch = (db, id) => db.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();

/** 시작 전 경기 고치기·코트 옮기기(C-61). 옮기면 새 코트의 끝에 붙는다. 없으면 null, 시작했으면 409. 결과의 courtIds 는 바뀐 코트들. */
export async function updateMatch(db, { matchId, input, actor, now }) {
  const row = await findMatch(db, matchId);
  if (!row) return null;
  if (row.status !== 'pending') throw new HttpError('conflict', NOT_PENDING);
  const { courtPosition, ...fields } = resolveFields(await contextOf(db, row.tournament_id), input, row.preset_id);
  const moved = fields.courtId !== row.court_id;
  const position = moved ? ((await lastPositions(db, row.tournament_id)).get(fields.courtId) ?? 0) + 1 : row.position;
  const next = { ...fields, id: row.id, number: fields.number || row.number, position };
  const [update] = await runUnique(db, [
    db.prepare(
      `UPDATE matches SET number = ?, court_id = ?, position = ?, division = ?, chung_name = ?, chung_team = ?, hong_name = ?, hong_team = ?,
         preset_id = ? WHERE id = ? AND status = 'pending'`,
    ).bind(next.number, next.courtId, next.position, next.division, next.chungName, next.chungTeam, next.hongName, next.hongTeam,
      next.presetId, row.id),
    auditIfChanged(db, { tournamentId: row.tournament_id, actor, action: 'match.update', target: row.id, now }),
  ]);
  if (update.meta.changes !== 1) throw new HttpError('conflict', NOT_PENDING);
  return { match: matchView({ ...row, ...toRow(next) }), courtIds: [row.court_id, next.courtId] };
}

const OPERATOR_FIELDS = Object.freeze([['division', 'division'], ['chungName', 'chung_name'], ['chungTeam', 'chung_team'], ['hongName', 'hong_name'], ['hongTeam', 'hong_team']]);

/**
 * 운영자의 시작 전 경기 정보 고치기(F-50, C-76) — 자기 코트의 경기만, 번호·코트는 바꾸지 않는다. 빠진 칸은 그대로.
 * loaded 면(코트가 불러왔지만 시작하지 않은 경기) live 상태도 고친다. 결과의 presetChanged 로 코트가 규칙을 다시 적용한다.
 */
export async function operatorEditMatch(db, { tournamentId, courtId, matchId, input, loaded, actor, now }) {
  const row = await findMatch(db, matchId);
  if (!row || row.tournament_id !== tournamentId || row.court_id !== courtId) throw new HttpError('not_found', '이 코트의 경기를 찾을 수 없습니다.');
  if (!(row.status === 'pending' || (loaded && row.status === 'live'))) throw new HttpError('conflict', NOT_PENDING);
  const kept = Object.fromEntries(OPERATOR_FIELDS.map(([key, col]) => [key, input[key] ?? row[col]]));
  const { courtPosition, ...fields } = resolveFields(await contextOf(db, tournamentId), { ...kept, number: row.number, courtId, presetId: input.presetId }, row.preset_id);
  const [update] = await db.batch([
    db.prepare(
      `UPDATE matches SET division = ?, chung_name = ?, chung_team = ?, hong_name = ?, hong_team = ?, preset_id = ?
       WHERE id = ? AND court_id = ? AND status = ?`,
    ).bind(fields.division, fields.chungName, fields.chungTeam, fields.hongName, fields.hongTeam, fields.presetId, row.id, courtId, row.status),
    auditIfChanged(db, { tournamentId, actor, action: 'match.update', target: row.id, now }),
  ]);
  if (update.meta.changes !== 1) throw new HttpError('conflict', NOT_PENDING);
  return { presetChanged: fields.presetId !== row.preset_id };
}

/**
 * 번외 경기(연습·시범 — F-50) — 즉석에서 하려고 만드는 경기이므로 이 코트의 대기 목록 맨 앞에 선다(운영자 보기는 앞의 20개만 —
 * 끝에 붙이면 보이지 않을 수 있다). 결과 파일에서 구분된다(extra). 번호는 코트 번호 + 일련번호.
 */
export async function addExtraMatch(db, { tournamentId, courtId, input, actor, now }) {
  const ctx = await contextOf(db, tournamentId);
  const { courtPosition, ...fields } = resolveFields(ctx, { ...input, number: '', courtId });
  const number = nextNumber(courtPosition, new Set(ctx.usedNumbers));
  const first = await db.prepare("SELECT MIN(position) AS first FROM matches WHERE court_id = ? AND status = 'pending'").bind(courtId).first();
  const placed = { ...fields, number, id: crypto.randomUUID(), extra: true, position: (first?.first ?? 1) - 1 };
  await runUnique(db, [
    insertStatement(db, tournamentId, placed),
    auditStatement(db, { tournamentId, actor, action: 'match.create', target: placed.id, detail: { extra: true }, now }),
  ]);
  return { id: placed.id };
}

const SWAP_FIELDS = Object.freeze(['name', 'team']);
const SWAP_STALE = '그 사이 경기가 시작했거나 선수가 바뀌었습니다. 화면을 새로 고친 뒤 다시 하십시오.';
// 칸의 기대 값(name·team)은 고를 수 있다 — 실어 보내면 글자여야 한다
const isExpectation = (v) => v === undefined || typeof v === 'string';
const isSeat = (v) => Boolean(v) && typeof v === 'object' && typeof v.matchId === 'string' && SLOT_NAMES.has(v.slot)
  && SWAP_FIELDS.every((field) => isExpectation(v[field]));

/**
 * 선수 자리 바꾸기(F-09, C-145) — 시작 전 경기의 두 칸(같은 경기의 청·홍도)의 이름·소속을 한 번에 맞바꾼다. 다음 경기 연결로 채워질 칸은
 * 진출이 덮어쓰므로 거절한다. 두 경기가 모두 시작 전일 때만 쓰는 문 하나로 바꿔, 한쪽만 바뀌는 일이 없다. 없는 경기는 null.
 * 칸에 name·team(화면에서 본 값)을 실어 보내면 지금 값과 다를 때 409 — 그 사이 다른 화면이 고친 칸을 [되돌리기]가 덮지 않게(C-148).
 */
export async function swapSlots(db, { a, b, actor, now }) {
  if (!isSeat(a) || !isSeat(b) || (a.matchId === b.matchId && a.slot === b.slot)) throw new HttpError('invalid', '바꿀 두 자리를 확인해 주십시오.');
  const ids = [...new Set([a.matchId, b.matchId])];
  const { results } = await db.prepare(`SELECT * FROM matches WHERE id IN (${ids.map(() => '?').join(', ')})`).bind(...ids).all();
  const rowOf = new Map(results.map((r) => [r.id, r]));
  if (ids.some((id) => !rowOf.has(id))) return null;
  if (new Set(results.map((r) => r.tournament_id)).size !== 1) throw new HttpError('invalid', '같은 대회의 경기끼리만 바꿀 수 있습니다.');
  if (results.some((r) => r.status !== 'pending')) throw new HttpError('conflict', NOT_PENDING);
  const stale = [a, b].some((seat) => SWAP_FIELDS.some((field) => seat[field] !== undefined && (rowOf.get(seat.matchId)[`${seat.slot}_${field}`] ?? '') !== seat[field]));
  if (stale) throw new HttpError('conflict', SWAP_STALE);
  const fed = await db.prepare(
    `SELECT COUNT(*) AS n FROM matches WHERE (next_match_id = ? AND next_slot = ?) OR (loser_next_id = ? AND loser_next_slot = ?)
       OR (next_match_id = ? AND next_slot = ?) OR (loser_next_id = ? AND loser_next_slot = ?)`,
  ).bind(a.matchId, a.slot, a.matchId, a.slot, b.matchId, b.slot, b.matchId, b.slot).first();
  if (fed.n > 0) throw new HttpError('invalid', '앞 경기의 승자·패자가 들어올 칸은 바꿀 수 없습니다.');
  const valueOf = (seat, field) => rowOf.get(seat.matchId)[`${seat.slot}_${field}`];
  // 칸마다: 이 경기의 이 칸이 a 면 b 의 값, b 면 a 의 값, 아니면 그대로
  const sets = ['chung', 'hong'].flatMap((slot) => SWAP_FIELDS.map((field) => [slot, field]));
  const sql = sets.map(([slot, field]) => `${slot}_${field} = CASE WHEN id = ? AND ? = '${slot}' THEN ? WHEN id = ? AND ? = '${slot}' THEN ? ELSE ${slot}_${field} END`).join(', ');
  const binds = sets.flatMap(([, field]) => [a.matchId, a.slot, valueOf(b, field), b.matchId, b.slot, valueOf(a, field)]);
  // 두 경기가 모두 시작 전이고, 두 칸이 읽은 값 그대로일 때만(그 사이 다른 고치기를 옛 값으로 덮지 않게) — 칸 이름은 위에서 검사한 chung|hong
  const unchanged = [a, b].map((seat) => `(SELECT COUNT(*) FROM matches WHERE id = ? AND ${seat.slot}_name IS ? AND ${seat.slot}_team IS ?) = 1`).join(' AND ');
  const unchangedBinds = [a, b].flatMap((seat) => [seat.matchId, valueOf(seat, 'name'), valueOf(seat, 'team')]);
  const [update] = await db.batch([
    db.prepare(`UPDATE matches SET ${sql} WHERE id IN (?, ?) AND status = 'pending'
      AND (SELECT COUNT(*) FROM matches WHERE id IN (?, ?) AND status = 'pending') = ? AND ${unchanged}`)
      .bind(...binds, a.matchId, b.matchId, a.matchId, b.matchId, ids.length, ...unchangedBinds),
    // 감사 기록 — 두 경기를 바꾸면 바뀐 줄이 2개라 auditIfChanged(정확히 1줄)를 쓰지 않는다
    db.prepare('INSERT INTO audit (id, tournament_id, at, actor, action, target, detail) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0')
      .bind(crypto.randomUUID(), results[0].tournament_id, now, actor, 'match.swap', a.matchId, JSON.stringify({ slot: a.slot, with: b.matchId, withSlot: b.slot })),
  ]);
  if (update.meta.changes !== ids.length) throw new HttpError('conflict', SWAP_STALE);
  return { courtIds: results.map((r) => r.court_id) };
}

/** 시작 전 경기 지우기(C-61). 없으면 null, 시작했으면 409. */
export async function deleteMatch(db, { matchId, actor, now }) {
  const row = await findMatch(db, matchId);
  if (!row) return null;
  const [result] = await db.batch([
    db.prepare("DELETE FROM matches WHERE id = ? AND status = 'pending'").bind(row.id),
    auditIfChanged(db, { tournamentId: row.tournament_id, actor, action: 'match.delete', target: row.id, now }),
  ]);
  if (result.meta.changes !== 1) throw new HttpError('conflict', NOT_PENDING);
  return { courtId: row.court_id };
}

/**
 * 한 코트의 시작 전 경기 순서 바꾸기(C-61). matchIds 는 그 코트의 시작 전 경기를 빠짐없이 한 번씩 — 아니면 409(그 사이 목록이 바뀌었다).
 * 시작한·끝난 경기의 순서는 그대로 두고, 시작 전 경기들이 쓰던 순서 자리를 새 차례대로 나눠 갖는다. 코트가 없으면 null.
 */
export async function reorderCourt(db, { courtId, matchIds, actor, now }) {
  if (!Array.isArray(matchIds) || matchIds.length > MAX_ORDER_IDS || !matchIds.every((id) => typeof id === 'string')) {
    throw new HttpError('invalid');
  }
  const court = await db.prepare('SELECT id, tournament_id FROM courts WHERE id = ?').bind(courtId).first();
  if (!court) return null;
  const { results } = await db.prepare("SELECT id, position FROM matches WHERE court_id = ? AND status = 'pending' ORDER BY position, rowid")
    .bind(court.id).all();
  const pending = new Set(results.map((r) => r.id));
  if (new Set(matchIds).size !== matchIds.length || matchIds.length !== pending.size || !matchIds.every((id) => pending.has(id))) {
    throw new HttpError('conflict', '대기 목록이 바뀌었습니다. 화면을 새로 고친 뒤 다시 하십시오.');
  }
  await db.batch([
    ...matchIds.map((id, i) => db.prepare("UPDATE matches SET position = ? WHERE id = ? AND status = 'pending'").bind(results[i].position, id)),
    auditStatement(db, { tournamentId: court.tournament_id, actor, action: 'match.reorder', target: court.id, now }),
  ]);
  return { courtId: court.id };
}
