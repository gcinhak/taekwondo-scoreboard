// 대회 관리 API(계획 Task 12~14). worker.js 가 관리자 확인(currentAdmin)을 마친 요청만 넘긴다(N-40, C-92).
// 응답의 PIN·전광판 키 원문은 발급·재발급 응답과 안내지 다시 인쇄(K25 — /access)에만 있다. 오류 문구는 입력값을 되돌려 주지 않는다.
import { accessSecretOk } from '../lib/access-seal.js';
import { kickCourt, requeueCourts } from '../lib/court-calls.js';
import { FORM_BODY_BYTES, HttpError, fail, json, readJson } from '../lib/http.js';
import { pinSecretOk } from '../lib/pins.js';
import * as presets from '../lib/preset-store.js';
import * as tournaments from '../lib/tournaments.js';
import { MATCH_ROUTES } from './admin-matches.js';
import { RESULT_ROUTES } from './admin-results.js';


/** 발급에 쓰는 비밀값 — PIN 해시(없으면 500)와 안내지 보관(없으면 보관본 없이 발급, K25). */
function secrets(env) {
  if (!pinSecretOk(env)) throw new HttpError('server_error');
  return { pin: env.PIN_SECRET, access: accessSecretOk(env) ? env.ACCESS_SECRET : undefined };
}

const found = (value, key, status = 200) => (value ? json({ [key]: value }, status) : fail('not_found'));

async function createTournament({ request, env, actor, now }) {
  const input = await readJson(request, FORM_BODY_BYTES);
  return json(await tournaments.createTournament(env.DB, secrets(env), { input, actor, now }), 201);
}

async function getTournament({ env, id }) {
  const detail = await tournaments.getTournament(env.DB, id);
  return detail ? json({ ...detail, canReprint: accessSecretOk(env) }) : fail('not_found');   // canReprint — 접속 탭이 보관 설정이 없음을 알린다
}

async function addCourt({ request, env, actor, now, id }) {
  const { name } = await readJson(request, FORM_BODY_BYTES);
  return found(await tournaments.addCourt(env.DB, secrets(env), { tournamentId: id, name, actor, now }), 'court', 201);
}

async function renameCourt({ request, env, actor, now, id }) {
  const { name } = await readJson(request, FORM_BODY_BYTES);
  const court = await tournaments.renameCourt(env.DB, { courtId: id, name, actor, now });
  if (court) await requeueCourts(env, [court.id]); // 전광판·부심 화면 머리의 코트 이름도 바꾼다
  return found(court, 'court');
}

async function reissueCourt({ request, env, actor, now, id }) {
  const { boardKey = false } = await readJson(request, FORM_BODY_BYTES);
  if (typeof boardKey !== 'boolean') return fail('invalid');
  const court = await tournaments.reissueCourt(env.DB, secrets(env), { courtId: id, boardKey, actor, now });
  if (!court) return fail('not_found');
  const kicked = await kickCourt(env, court.id, boardKey);
  return json({ court, kicked }); // kicked=false 면 화면이 '연결된 기기를 끊지 못했습니다 — 다시 재발급' 을 알린다
}

/** 접속 안내지 다시 인쇄(K25) — 기기를 끊지 않는다. */
async function courtAccess({ env, actor, now, id }) {
  const accessSecret = accessSecretOk(env) ? env.ACCESS_SECRET : undefined;
  return found(await tournaments.courtAccess(env.DB, accessSecret, { courtId: id, actor, now }), 'court');
}

async function createPreset({ request, env, actor, now, id }) {
  const input = await readJson(request, FORM_BODY_BYTES);
  return found(await presets.createPreset(env.DB, { tournamentId: id, input, actor, now }), 'preset', 201);
}

async function updatePreset({ request, env, actor, now, id }) {
  const input = await readJson(request, FORM_BODY_BYTES);
  return found(await presets.updatePreset(env.DB, { presetId: id, input, actor, now }), 'preset');
}

/** 대회 기본 규칙 바꾸기(C-150) — 함께 바꾼 경기가 있으면 그 대회 코트들의 대기 목록을 다시 읽힌다. */
async function setDefaultPreset({ request, env, actor, now, id }) {
  const { moveMatches } = await readJson(request, FORM_BODY_BYTES);
  const result = await presets.setDefaultPreset(env.DB, { presetId: id, moveMatches, actor, now });
  if (!result) return fail('not_found');
  if (result.moved > 0) {
    const { results } = await env.DB.prepare('SELECT id FROM courts WHERE tournament_id = ?').bind(result.tournamentId).all();
    await requeueCourts(env, results.map((c) => c.id));
  }
  return json({ moved: result.moved });
}

async function setPresetUse({ request, env, actor, now, id }) {
  const { inUse } = await readJson(request, FORM_BODY_BYTES);
  return found(await presets.setPresetUse(env.DB, { presetId: id, inUse, actor, now }), 'preset');
}

async function deletePreset({ env, actor, now, id }) {
  return (await presets.deletePreset(env.DB, { presetId: id, actor, now })) ? json({ ok: true }) : fail('not_found');
}

/** [메서드, 경로, 처리기]. 경로의 첫 묶음이 대상 id 다(형식은 D1 조회가 걸러 낸다 — 없으면 404). 보안 점검(C-92)이 경로마다 무권한 거부를 확인한다. */
export const ROUTES = Object.freeze([
  ['GET', /^\/api\/admin\/tournaments$/, async ({ env }) => json({ tournaments: await tournaments.listTournaments(env.DB) })],
  ['POST', /^\/api\/admin\/tournaments$/, createTournament],
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)$/, getTournament],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/courts$/, addCourt],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/presets$/, createPreset],
  ['PUT', /^\/api\/admin\/courts\/([^/]+)$/, renameCourt],
  ['POST', /^\/api\/admin\/courts\/([^/]+)\/reissue$/, reissueCourt],
  ['GET', /^\/api\/admin\/courts\/([^/]+)\/access$/, courtAccess],
  ['PUT', /^\/api\/admin\/presets\/([^/]+)$/, updatePreset],
  ['DELETE', /^\/api\/admin\/presets\/([^/]+)$/, deletePreset],
  ['PUT', /^\/api\/admin\/presets\/([^/]+)\/default$/, setDefaultPreset],
  ['PUT', /^\/api\/admin\/presets\/([^/]+)\/use$/, setPresetUse],
  ...MATCH_ROUTES,
  ...RESULT_ROUTES,
]);

/**
 * @param {Request} request
 * @param {object} env
 * @param {string} actor 확인을 마친 관리자 이메일(감사 기록의 주체)
 * @param {number} now epoch ms
 */
export async function handleAdmin(request, env, actor, now) {
  const { pathname } = new URL(request.url);
  for (const [method, pattern, handler] of ROUTES) {
    const match = request.method === method ? pattern.exec(pathname) : null;
    if (match) return handler({ request, env, actor, now, id: match[1] });
  }
  return fail('not_found');
}
