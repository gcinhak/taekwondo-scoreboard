// 대회 관리 API(계획 Task 12~14). worker.js 가 관리자 확인(currentAdmin)을 마친 요청만 넘긴다(N-40, C-92).
// 응답의 PIN·전광판 키 원문은 발급·재발급 응답에만 있다. 오류 문구는 입력값을 되돌려 주지 않는다.
import { HttpError, fail, json, readJson } from '../lib/http.js';
import { pinSecretOk } from '../lib/pins.js';
import * as presets from '../lib/preset-store.js';
import * as tournaments from '../lib/tournaments.js';

const MAX_BODY_BYTES = 16_384;

function pinSecret(env) {
  if (!pinSecretOk(env)) throw new HttpError('server_error');
  return env.PIN_SECRET;
}

const found = (value, key, status = 200) => (value ? json({ [key]: value }, status) : fail('not_found'));

/** 코트의 DO 에 연결된 기기를 끊게 한다(C-62). 전광판 키도 바뀌었으면 전광판까지. */
async function kickCourt(env, courtId, boards) {
  const stub = env.COURT.get(env.COURT.idFromName(courtId));
  const res = await stub.fetch(`https://court/kick${boards ? '?boards=1' : ''}`, { method: 'POST' });
  if (!res.ok) throw new Error('kick_failed');
}

async function createTournament({ request, env, actor, now }) {
  const input = await readJson(request, MAX_BODY_BYTES);
  return json(await tournaments.createTournament(env.DB, pinSecret(env), { input, actor, now }), 201);
}

async function getTournament({ env, id }) {
  const detail = await tournaments.getTournament(env.DB, id);
  return detail ? json(detail) : fail('not_found');
}

async function addCourt({ request, env, actor, now, id }) {
  const { name } = await readJson(request, MAX_BODY_BYTES);
  return found(await tournaments.addCourt(env.DB, pinSecret(env), { tournamentId: id, name, actor, now }), 'court', 201);
}

async function renameCourt({ request, env, actor, now, id }) {
  const { name } = await readJson(request, MAX_BODY_BYTES);
  return found(await tournaments.renameCourt(env.DB, { courtId: id, name, actor, now }), 'court');
}

async function reissueCourt({ request, env, actor, now, id }) {
  const { boardKey = false } = await readJson(request, MAX_BODY_BYTES);
  if (typeof boardKey !== 'boolean') return fail('invalid');
  const court = await tournaments.reissueCourt(env.DB, pinSecret(env), { courtId: id, boardKey, actor, now });
  if (!court) return fail('not_found');
  await kickCourt(env, court.id, boardKey);
  return json({ court });
}

async function createPreset({ request, env, actor, now, id }) {
  const input = await readJson(request, MAX_BODY_BYTES);
  return found(await presets.createPreset(env.DB, { tournamentId: id, input, actor, now }), 'preset', 201);
}

async function updatePreset({ request, env, actor, now, id }) {
  const input = await readJson(request, MAX_BODY_BYTES);
  return found(await presets.updatePreset(env.DB, { presetId: id, input, actor, now }), 'preset');
}

async function deletePreset({ env, actor, now, id }) {
  return (await presets.deletePreset(env.DB, { presetId: id, actor, now })) ? json({ ok: true }) : fail('not_found');
}

/** [메서드, 경로, 처리기]. 경로의 첫 묶음이 대상 id 다(형식은 D1 조회가 걸러 낸다 — 없으면 404). */
const ROUTES = Object.freeze([
  ['GET', /^\/api\/admin\/tournaments$/, async ({ env }) => json({ tournaments: await tournaments.listTournaments(env.DB) })],
  ['POST', /^\/api\/admin\/tournaments$/, createTournament],
  ['GET', /^\/api\/admin\/tournaments\/([^/]+)$/, getTournament],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/courts$/, addCourt],
  ['POST', /^\/api\/admin\/tournaments\/([^/]+)\/presets$/, createPreset],
  ['PUT', /^\/api\/admin\/courts\/([^/]+)$/, renameCourt],
  ['POST', /^\/api\/admin\/courts\/([^/]+)\/reissue$/, reissueCourt],
  ['PUT', /^\/api\/admin\/presets\/([^/]+)$/, updatePreset],
  ['DELETE', /^\/api\/admin\/presets\/([^/]+)$/, deletePreset],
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
