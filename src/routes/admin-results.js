// 대회 관리 API — 현황·결과·내보내기·종료·삭제(계획 Task 14, PRD F-06, F-07, F-61, F-72, F-73, §4.3).
// 경로 표는 admin.js 가 합친다(관리자 확인을 마친 요청만 온다).
import { deleteTournament } from '../lib/cleanup.js';
import { courtSummary, kickCourt, requeueCourts } from '../lib/court-calls.js';
import { BASE_HEADERS, FORM_BODY_BYTES, fail, json, readJson } from '../lib/http.js';
import { matchCounts } from '../lib/matches.js';
import * as results from '../lib/results.js';
import * as tournaments from '../lib/tournaments.js';

const csvResponse = (text, filename) => new Response(text, {
  headers: {
    'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${filename}"`,
    'cache-control': 'no-store', ...BASE_HEADERS,
  },
});

/** 대회 현황(F-06, C-63) — D1 의 경기 수와 코트 DO 의 지금 상태. 닿지 않는 코트는 상태 칸이 null(알 수 없음). */
async function status({ env, now, id }) {
  const detail = await tournaments.getTournament(env.DB, id);
  if (!detail) return fail('not_found');
  const [counts, summaries] = await Promise.all([
    matchCounts(env.DB, id), Promise.all(detail.courts.map((c) => courtSummary(env, c.id))),
  ]);
  const courts = detail.courts.map((c, i) => ({
    ...c, done: counts.get(c.id)?.done ?? 0, remaining: counts.get(c.id)?.remaining ?? 0,
    live: summaries[i]?.live ?? null, phase: summaries[i]?.phase ?? null,
    devices: summaries[i]?.devices ?? null, seats: summaries[i]?.seats ?? null,
  }));
  return json({ courts, at: now });
}

async function saveResult({ request, env, actor, now, id }) {
  const input = await readJson(request, FORM_BODY_BYTES);
  const saved = await results.saveResult(env.DB, { matchId: id, input, actor, now });
  if (!saved) return fail('not_found');
  if (saved.match.manual) await requeueCourts(env, [saved.courtId]); // 시작 전 경기가 끝났으니 대기 목록에서 빠진다
  return json({ match: saved.match });
}

const exporter = (make, filename) => async ({ env, id }) => {
  const text = await make(env.DB, id);
  return text === null ? fail('not_found') : csvResponse(text, filename);
};

async function close({ env, actor, now, id }) {
  const closed = await tournaments.closeTournament(env.DB, { tournamentId: id, actor, now });
  if (!closed) return fail('not_found');
  const kicked = await Promise.all(closed.courtIds.map((courtId) => kickCourt(env, courtId, true)));
  return json({ tournament: closed.tournament, kicked: kicked.every(Boolean) });
}

/** 삭제(F-73) — 화면의 두 번 확인에 더해, 서버도 대회 이름을 정확히 받아야 지운다. */
async function remove({ request, env, actor, now, id }) {
  const { confirmName } = await readJson(request, FORM_BODY_BYTES);
  const detail = await tournaments.getTournament(env.DB, id);
  if (!detail) return fail('not_found');
  if (typeof confirmName !== 'string' || confirmName.trim() !== detail.tournament.name) {
    return fail('invalid', '지우려면 대회 이름을 정확히 적어 주십시오.');
  }
  await deleteTournament(env, { tournamentId: id, actor, now });
  return json({ ok: true });
}

/** [메서드, 경로, 처리기] — admin.js 의 경로 표에 합친다. */
export const RESULT_ROUTES = Object.freeze([
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)\/status$/, status],
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)\/metrics$/, async ({ env, id }) => {   // 측정 요약(F-74)
    const summary = await results.metricsReport(env.DB, id);
    return summary ? json(summary) : fail('not_found');
  }],
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)\/export\/results\.csv$/, exporter(results.resultsCsv, 'results.csv')],
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)\/export\/events\.csv$/, exporter(results.eventsCsv, 'events.csv')],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/close$/, close],
  ['DELETE', /^\/api\/admin\/tournaments\/([^/]+)$/, remove],
  ['PUT', /^\/api\/admin\/matches\/([^/]+)\/result$/, saveResult],
]);
