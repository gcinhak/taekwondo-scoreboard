// 대회 관리 API — 경기 목록(계획 Task 13, PRD F-03, F-04). 경로 표는 admin.js 가 합친다(관리자 확인을 마친 요청만 온다).
// 목록이 바뀐 코트에는 대기 목록을 다시 읽게 해 운영자 화면에 바로 보이게 한다(F-50).
import { MATCH_COLUMNS, MAX_ROWS } from '../../public/shared/match-list.js';
import { requeueCourts } from '../lib/court-calls.js';
import { FORM_BODY_BYTES, HttpError, fail, json, readJson } from '../lib/http.js';
import * as matches from '../lib/matches.js';

const MAX_IMPORT_BYTES = 1_048_576;   // 1000행 × 8칸 — 엑셀 파일 한 장
const MAX_CELL_CHARS = 200;
const MAX_CELLS = MATCH_COLUMNS.length * 2;

/** CSV 행 모양 검사 — 글자 칸의 배열의 배열(머리글 한 줄 더). 칸 내용 검사는 match-list.js 가 한다. */
function checkRowsShape(rows) {
  const ok = Array.isArray(rows) && rows.length <= MAX_ROWS + 1 && rows.every((row) => Array.isArray(row) && row.length <= MAX_CELLS
    && row.every((cell) => typeof cell === 'string' && cell.length <= MAX_CELL_CHARS));
  if (!ok) throw new HttpError('invalid', 'CSV 줄의 내용이 올바르지 않습니다.');
  return rows;
}

async function listMatches({ env, id }) {
  const list = await matches.listMatches(env.DB, id);
  return list ? json({ matches: list }) : fail('not_found');
}

async function importMatches({ request, env, actor, now, id }) {
  const { rows, dryRun = false } = await readJson(request, MAX_IMPORT_BYTES);
  if (typeof dryRun !== 'boolean') return fail('invalid');
  const result = await matches.importMatches(env.DB, { tournamentId: id, rows: checkRowsShape(rows), dryRun, actor, now });
  if (!result) return fail('not_found');
  const { courtIds = [], ...shown } = result;
  await requeueCourts(env, courtIds);
  return json(shown);
}

/** 명단으로 짠 대진 넣기(F-09) — 화면이 makeDraw 로 만든 경기들을 그대로 보낸다. 서버가 칸·연결을 다시 검사한다. */
async function insertDraw({ request, env, actor, now, id }) {
  const { matches: list } = await readJson(request, MAX_IMPORT_BYTES);
  const result = await matches.insertDraw(env.DB, { tournamentId: id, list, actor, now });
  if (!result) return fail('not_found');
  await requeueCourts(env, result.courtIds);
  return json({ inserted: result.inserted });
}

async function addMatch({ request, env, actor, now, id }) {
  const input = await readJson(request, FORM_BODY_BYTES);
  const match = await matches.addMatch(env.DB, { tournamentId: id, input, actor, now });
  if (!match) return fail('not_found');
  await requeueCourts(env, [match.courtId]);
  return json({ match }, 201);
}

/** 선수 자리 바꾸기(F-09, C-145) — 대진표 보기의 '선수 자리 바꾸기'. */
async function swapSlots({ request, env, actor, now }) {
  const { a, b } = await readJson(request, FORM_BODY_BYTES);
  const result = await matches.swapSlots(env.DB, { a, b, actor, now });
  if (!result) return fail('not_found');
  await requeueCourts(env, result.courtIds);
  return json({ ok: true });
}

async function updateMatch({ request, env, actor, now, id }) {
  const input = await readJson(request, FORM_BODY_BYTES);
  const result = await matches.updateMatch(env.DB, { matchId: id, input, actor, now });
  if (!result) return fail('not_found');
  await requeueCourts(env, result.courtIds);
  return json({ match: result.match });
}

async function deleteMatch({ env, actor, now, id }) {
  const result = await matches.deleteMatch(env.DB, { matchId: id, actor, now });
  if (!result) return fail('not_found');
  await requeueCourts(env, [result.courtId]);
  return json({ ok: true });
}

async function reorderCourt({ request, env, actor, now, id }) {
  const { matchIds } = await readJson(request, MAX_IMPORT_BYTES);
  const result = await matches.reorderCourt(env.DB, { courtId: id, matchIds, actor, now });
  if (!result) return fail('not_found');
  await requeueCourts(env, [result.courtId]);
  return json({ ok: true });
}

/** [메서드, 경로, 처리기] — admin.js 의 경로 표에 합친다. */
export const MATCH_ROUTES = Object.freeze([
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)\/matches$/, listMatches],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/matches$/, addMatch],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/matches\/import$/, importMatches],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/matches\/draw$/, insertDraw],
  ['POST', /^\/api\/admin\/matches\/swap$/, swapSlots],
  ['PUT', /^\/api\/admin\/matches\/([^/]+)$/, updateMatch],
  ['DELETE', /^\/api\/admin\/matches\/([^/]+)$/, deleteMatch],
  ['POST', /^\/api\/admin\/courts\/([^/]+)\/order$/, reorderCourt],
]);
