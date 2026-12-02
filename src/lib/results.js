// 경기 결과 — 끝난 경기 고치기(PRD F-07, C-122), 결과 수기 입력(F-61, C-79), 내보내기(F-72, C-80, C-81).
// 고친 이력(누가·언제·왜·고치기 전 값)은 그 경기의 결과 안에 남겨 대회와 함께 지워진다. 감사 기록에는 id 와 유형만 둔다(N-41).
import { toCsv } from '../../public/shared/csv.js';
import { EVENT_HEADER, RESULT_HEADER, eventRows, resultRow } from '../../public/shared/export.js';
import { NO_WINNER_TYPES, WIN_TYPES } from '../../public/shared/match.js';
import { mergeMetrics, report } from '../../public/shared/metrics.js';
import { COLORS } from '../../public/shared/tally.js';
import { changeStatements, planForResult } from './advance.js';
import { auditIfChanged } from './audit.js';
import { HttpError } from './http.js';

const MAX_ROUNDS = 3;          // 3전 다승제(R-01)
const MAX_SCORE = 999;
const MAX_PENALTIES = 99;
const TEXT_MAX = 200;
const ROUND_REASON_MAX = 40;
const BOM = '﻿';

const invalid = (message = '결과 입력을 확인해 주십시오.') => new HttpError('invalid', message);
const isCount = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const isSide = (s) => Boolean(s) && typeof s === 'object' && isCount(s.score, MAX_SCORE) && isCount(s.penalties, MAX_PENALTIES);
const isWinner = (w) => w === null || COLORS.includes(w);

function optionalText(value, max) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > max) throw invalid();
  return value.trim() || null;
}

function checkRounds(rounds) {
  if (!Array.isArray(rounds) || rounds.length > MAX_ROUNDS) throw invalid();
  const checked = rounds.map((r) => {
    const ok = r && typeof r === 'object' && Number.isInteger(r.round) && r.round >= 1 && r.round <= MAX_ROUNDS
      && isSide(r.chung) && isSide(r.hong) && isWinner(r.winner ?? null);
    if (!ok) throw invalid();
    return {
      round: r.round, winner: r.winner ?? null, reason: optionalText(r.reason, ROUND_REASON_MAX),
      chung: { score: r.chung.score, penalties: r.chung.penalties }, hong: { score: r.hong.score, penalties: r.hong.penalties },
    };
  });
  if (new Set(checked.map((r) => r.round)).size !== checked.length) throw invalid();
  return [...checked].sort((a, b) => a.round - b.round);
}

/** 결과 입력 검사 — 유형과 승자가 맞아야 하고(K10, R-44), 사유는 반드시 적는다(C-122). */
export function checkResultInput(input) {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 1 || reason.length > TEXT_MAX) throw invalid('고치는 사유를 적어 주십시오.');
  const winner = input.winner ?? null;
  const typeOk = (WIN_TYPES.has(input.resultType) && COLORS.includes(winner)) || (NO_WINNER_TYPES.has(input.resultType) && winner === null);
  if (!typeOk) throw invalid('결과 유형과 승자가 맞지 않습니다.');
  return {
    reason,
    value: { resultType: input.resultType, winner, note: optionalText(input.note, TEXT_MAX), rounds: checkRounds(input.rounds ?? []) },
  };
}

const outcomeOf = (r) => (r ? { resultType: r.resultType, winner: r.winner, note: r.note ?? null, rounds: r.rounds ?? [] } : null);

function parseResult(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/**
 * 끝난 경기는 결과를 고치고, 시작 전 경기는 결과만 넣어 끝낸다(수기 입력). 진행 중이면 409, 없으면 null.
 * 대진 경기면 승자를 다음 경기 칸에 함께 넣는다(F-09). courtIds 는 대기 목록을 다시 읽을 코트들.
 * 고치는 동안 다른 변경이 끼어들지 않게 '읽은 그대로일 때만' 쓴다.
 */
export async function saveResult(db, { matchId, input, actor, now }) {
  const row = await db.prepare('SELECT id, tournament_id, court_id, status, result FROM matches WHERE id = ?').bind(matchId).first();
  if (!row) return null;
  const { value, reason } = checkResultInput(input);
  if (row.status === 'live') throw new HttpError('conflict', '진행 중인 경기는 코트에서 확정해야 합니다.');
  const manual = row.status === 'pending';
  const prev = parseResult(row.result);
  const { auto: _auto, ...kept } = prev ?? {};   // 자동 부전승(F-09)을 사람이 고치면 더는 자동이 아니다
  const next = manual
    ? { ...value, at: now, manual: { by: actor, reason } }
    : { ...kept, ...value, edits: [...(prev?.edits ?? []), { at: now, by: actor, reason, before: outcomeOf(prev) }] };
  const text = JSON.stringify(next);
  // 승자 자동 진출(F-09) — 시작한 다음 경기의 칸을 바꿔야 하면 여기서 409(아무것도 쓰지 않는다)
  const advance = await planForResult(db, { tournamentId: row.tournament_id, matchId: row.id, status: 'done', result: next, now });
  const update = manual
    ? db.prepare("UPDATE matches SET status = 'done', manual = 1, result = ?, ended_at = ? WHERE id = ? AND status = 'pending'")
      .bind(text, now, row.id)
    : db.prepare("UPDATE matches SET result = ? WHERE id = ? AND status = 'done' AND result IS ?").bind(text, row.id, row.result);
  const action = manual ? 'result.manual' : 'result.edit';
  const [result] = await db.batch([
    update, auditIfChanged(db, { tournamentId: row.tournament_id, actor, action, target: row.id, detail: { resultType: value.resultType }, now }),
    ...changeStatements(db, advance, { id: row.id, result: text }),
  ]);
  if (result.meta.changes !== 1) throw new HttpError('conflict');
  return { match: { id: row.id, status: 'done', manual, result: next }, courtIds: [row.court_id, ...advance.map((c) => c.courtId)] };
}

const ORDER = 'ORDER BY c.position IS NULL, c.position, m.position';

/** 결과 CSV(경기 한 줄, UTF-8 BOM — 엑셀). 대회가 없으면 null. */
export async function resultsCsv(db, tournamentId) {
  if (!(await db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId).first())) return null;
  const { results } = await db.prepare(
    `SELECT m.*, c.name AS court_name FROM matches m LEFT JOIN courts c ON c.id = m.court_id WHERE m.tournament_id = ? ${ORDER}`,
  ).bind(tournamentId).all();
  const rows = results.map((r) => resultRow({
    number: r.number, courtName: r.court_name, division: r.division,
    chungName: r.chung_name, chungTeam: r.chung_team, hongName: r.hong_name, hongTeam: r.hong_team,
    status: r.status, extra: r.extra === 1, manual: r.manual === 1, result: parseResult(r.result), startedAt: r.started_at, endedAt: r.ended_at,
  }));
  return BOM + toCsv([RESULT_HEADER, ...rows]);
}

/** 이벤트 CSV(이벤트 한 줄, 경기 순서 → 순번). 대회가 없으면 null. */
/** 대회 단위 측정 요약(F-74, §12) — 측정 기록이 있는 경기를 합친다. 대회가 없으면 null. */
export async function metricsReport(db, tournamentId) {
  if (!(await db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId).first())) return null;
  const { results } = await db.prepare('SELECT metrics FROM matches WHERE tournament_id = ? AND metrics IS NOT NULL').bind(tournamentId).all();
  const stored = results.map((r) => parseResult(r.metrics)).filter(Boolean);
  return { matches: stored.length, report: report(mergeMetrics(stored)) };
}

export async function eventsCsv(db, tournamentId) {
  if (!(await db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId).first())) return null;
  const { results } = await db.prepare(
    `SELECT m.id AS match_id, m.number, e.seq, e.event FROM match_events e JOIN matches m ON m.id = e.match_id
     LEFT JOIN courts c ON c.id = m.court_id WHERE m.tournament_id = ? ${ORDER}, e.seq`,
  ).bind(tournamentId).all();
  // 경기별로 묶는다(쿼리 순서 그대로). 행이 수만 개일 수 있어 배열을 복사하지 않고 모은다.
  const groups = new Map();
  for (const r of results) {
    const group = groups.get(r.match_id) ?? { number: r.number, events: [] };
    group.events.push({ seq: r.seq, event: parseResult(r.event) ?? {} });
    groups.set(r.match_id, group);
  }
  return BOM + toCsv([EVENT_HEADER, ...[...groups.values()].flatMap((g) => eventRows(g.number, g.events))]);
}
