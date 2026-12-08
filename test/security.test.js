// 보안 점검(계획 Task 21 — PRD §4.2, N-40~N-46, C-92~C-95). 권한 표의 X 칸을 실제 Worker·코트 DO 에 보내 서버가 거부하는지,
// 오류 응답·로그에 이름·PIN·키·세션이 없는지, 전광판 링크가 검색에 걸리지 않는지, 이름에 넣은 태그가 글자로만 다뤄지는지 본다.
// 화면에서 글자로 보이는지(C-95 의 E)는 Task 23 종단 시험에서 본다. 여기서는 저장 그대로 + 화면 코드 정적 검사.
import { SELF, env } from 'cloudflare:test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMMAND_TYPES } from '../public/shared/protocol.js';
import { SESSION_COOKIE } from '../src/lib/admin-auth.js';
import { signSession } from '../src/lib/session.js';
import { ROUTES } from '../src/routes/admin.js';
import worker from '../src/worker.js';
import { BASE, api, connectDevice, createTournament, join, openSocket } from './admin-helpers.js';

const SESSION_SECRET = env.SESSION_SECRET;                      // vitest.config.js 의 합성 값
const NAME = '합성선수 표식';                                    // 응답·로그에 나오면 안 되는 합성 이름
const SCRIPT_NAME = '<script>alert(1)</script>';
const TAG_TEAM = '<img src=x onerror=alert(1)>';

const raw = (path, init = {}) => SELF.fetch(`${BASE}${path}`, init);
const jsonPost = (path, body, headers = {}) => raw(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const cookieOf = async (email) => `${SESSION_COOKIE}=${await signSession(email, SESSION_SECRET, 600)}`;

/** 합성 대회 하나 — 코트 둘, 1코트에 경기 둘·2코트에 경기 하나. 다른 대회에도 경기 하나. */
async function fixture() {
  const created = await createTournament();
  const other = await createTournament();
  const [c1, c2] = created.courts;
  const add = async (t, courtId, extra = {}) => (await api('POST', `/api/admin/tournaments/${t}/matches`, {
    courtId, division: '합성 부문', chungName: '합성선수 청', chungTeam: '가상중', hongName: '합성선수 홍', hongTeam: '가상고', ...extra,
  })).body.match;
  const m1 = await add(created.tournament.id, c1.id);
  const m2 = await add(created.tournament.id, c1.id);
  const onC2 = await add(created.tournament.id, c2.id);
  const foreign = await add(other.tournament.id, other.courts[0].id);
  const presetId = (await api('GET', `/api/admin/tournaments/${created.tournament.id}`)).body.presets[0].id;
  return { tournament: created.tournament, c1, c2, m1, m2, onC2, foreign, presetId };
}

/** 대회 관리 API 전 경로(§4.2 '대회 관리자' 열의 O 칸 — 다른 역할에는 모두 X). */
const adminRoutes = (f) => [
  ['GET', '/api/admin/tournaments'],
  ['POST', '/api/admin/tournaments', { name: '합성 대회', startsOn: '2099-11-07', endsOn: '2099-11-07', courts: ['1코트'] }],
  ['GET', `/api/admin/tournaments/${f.tournament.id}`],
  ['POST', `/api/admin/tournaments/${f.tournament.id}/courts`, { name: '9코트' }],
  ['POST', `/api/admin/tournaments/${f.tournament.id}/presets`, { name: '합성 프리셋' }],
  ['PUT', `/api/admin/courts/${f.c1.id}`, { name: '바뀐 코트' }],
  ['POST', `/api/admin/courts/${f.c1.id}/reissue`, { boardKey: true }],
  ['GET', `/api/admin/courts/${f.c1.id}/access`],
  ['PUT', `/api/admin/presets/${f.presetId}`, { name: '바뀐 프리셋' }],
  ['DELETE', `/api/admin/presets/${f.presetId}`],
  ['PUT', `/api/admin/presets/${f.presetId}/default`, { moveMatches: true }],
  ['PUT', `/api/admin/presets/${f.presetId}/use`, { inUse: false }],
  ['GET', `/api/admin/tournaments/${f.tournament.id}/matches`],
  ['POST', `/api/admin/tournaments/${f.tournament.id}/matches`, { courtId: f.c1.id }],
  ['POST', `/api/admin/tournaments/${f.tournament.id}/matches/import`, { rows: [], dryRun: false }],
  ['POST', `/api/admin/tournaments/${f.tournament.id}/matches/draw`, { matches: [] }],
  ['POST', '/api/admin/matches/swap', { a: null, b: null }],
  ['PUT', `/api/admin/matches/${f.m1.id}`, { courtId: f.c1.id, chungName: '바뀐 이름' }],
  ['DELETE', `/api/admin/matches/${f.m1.id}`],
  ['POST', `/api/admin/courts/${f.c1.id}/order`, { matchIds: [f.m2.id, f.m1.id] }],
  ['GET', `/api/admin/tournaments/${f.tournament.id}/status`],
  ['GET', `/api/admin/tournaments/${f.tournament.id}/metrics`],
  ['GET', `/api/admin/tournaments/${f.tournament.id}/export/results.csv`],
  ['GET', `/api/admin/tournaments/${f.tournament.id}/export/events.csv`],
  ['PUT', `/api/admin/matches/${f.m1.id}/result`, { reason: '합성 사유' }],
  ['POST', `/api/admin/tournaments/${f.tournament.id}/close`, {}],
  ['DELETE', `/api/admin/tournaments/${f.tournament.id}`],
];

const send = (method, path, body, headers = {}) => raw(path, {
  method, headers: { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers },   // CSRF 검사를 지나 권한 검사에 닿게
  body: body === undefined ? undefined : JSON.stringify(body),
});

/** 운영자 명령마다 형식이 맞는 보기 — 형식 오류(invalid)가 아니라 권한(forbidden)으로 거부되는지 보려고 둔다. */
const SAMPLE_COMMANDS = Object.freeze({
  'edit-match': { matchId: 'm1', chungName: '합성선수' },
  'extra-match': { division: '합성 부문' },
  start: {}, stop: {}, undo: {}, 'skip-rest': {},
  load: { matchId: 'm1' },
  'free-seat': { seat: 1 },
  'board-flip': { board: 'b1', flipped: true },
  'board-buzz': { board: 'b1' },
  'one-device': { on: true },
  'board-bracket': { on: false },
  adjust: { remainingMs: 60_000 },
  kyeshi: { action: 'start' },
  penalty: { color: 'chung' },
  quick: { color: 'chung', tech: 'body', turn: false, delta: 1, reason: '합성 사유' },
  cancel: { eventId: 'e1', reason: '합성 사유' },
  accept: { eventId: 'e1', reason: '합성 사유' },
  settings: { judges: 3 },
  'solo-score': { color: 'chung', tech: 'body' },
  'confirm-round': { winner: 'chung' },
  'confirm-match': { resultType: 'WDR', winner: 'chung' },
});

let cmdNo = 0;
async function command(op, cmd) {
  cmdNo += 1;
  const id = `s${cmdNo}`;
  op.send({ type: 'cmd', id, command: cmd });
  return op.take((m) => m.type === 'ack' && m.id === id);
}

async function claim(judge, seat) {
  judge.send({ type: 'claim', seat });
  return judge.take((m) => m.type === 'seat' || m.type === 'error');
}

async function board(boardKey) {
  const b = await openSocket(`/ws/board/${boardKey}`);
  await b.take((m) => m.type === 'welcome');
  return b;
}

/** 운영자에게 지금 경기 이벤트 수를 묻는다(다시 받기 — welcome 에 이벤트 전체가 온다). */
async function eventCount(op) {
  op.send({ type: 'resync' });
  return (await op.take((m) => m.type === 'welcome')).events.length;
}

describe('C-92 N-40 대회 관리 API — 관리자 세션이 없으면 모든 경로를 거부한다', () => {
  let f;
  let deviceToken;
  beforeAll(async () => {
    f = await fixture();
    deviceToken = (await (await join(f.c1.code, 'operator', f.c1.operatorPin)).json()).token;
  });

  it('시험 경로는 서버의 관리 경로 표를 하나도 빠짐없이 덮는다(경로가 늘면 여기서 깨진다)', () => {
    const covered = (method, pattern) => adminRoutes(f).some(([m, path]) => m === method && pattern.test(path));

    expect(ROUTES.filter(([method, pattern]) => !covered(method, pattern)).map(([m, p]) => `${m} ${p}`)).toEqual([]);
    expect(adminRoutes(f)).toHaveLength(ROUTES.length);
  });

  it.each([
    ['쿠키 없음', 401, async () => ({})],
    ['운영자 기기 토큰을 Bearer 로', 401, async () => ({ authorization: `Bearer ${deviceToken}` })],
    ['운영자 기기 토큰을 세션 쿠키 자리에', 401, async () => ({ cookie: `${SESSION_COOKIE}=${deviceToken}` })],
    ['다른 비밀로 서명한 세션', 401, async () => ({ cookie: `${SESSION_COOKIE}=${await signSession('boot@gvcs-mg.org', 'x'.repeat(40), 600)}` })],
    ['명단 밖 교직원', 403, async () => ({ cookie: await cookieOf('other@gvcs-mg.org') })],
    ['명단 밖 다른 도메인', 403, async () => ({ cookie: await cookieOf('boot@example.com') })],
  ])('%s → 모든 경로 %i', async (_, status, headersOf) => {
    const headers = await headersOf();

    const results = await Promise.all(adminRoutes(f).map(async ([method, path, body]) => [method, path, (await send(method, path, body, headers)).status]));

    expect(results.filter(([, , s]) => s !== status)).toEqual([]);
  });

  it('거부된 요청은 아무것도 바꾸지 않는다(대회·경기·코트가 그대로)', async () => {
    const detail = await api('GET', `/api/admin/tournaments/${f.tournament.id}`);
    const list = await api('GET', `/api/admin/tournaments/${f.tournament.id}/matches`);

    expect(detail.status).toBe(200);
    expect(detail.body.tournament.closedAt ?? null).toBeNull();
    expect(detail.body.courts.map((c) => c.name)).toEqual(['1코트', '2코트']);
    expect(list.body.matches.map((m) => m.id)).toEqual([f.m1.id, f.m2.id, f.onC2.id]);
    expect((await join(f.c1.code, 'operator', f.c1.operatorPin)).status).toBe(200); // PIN 재발급도 안 됐다
  });

  it('코트 DO 의 내부 경로(/kick·/wipe·/queue·/summary·/join)는 바깥에서 닿지 않는다', async () => {
    const paths = ['/kick', '/wipe', '/queue', '/summary', '/join', '/connect'];

    const statuses = await Promise.all(paths.flatMap((p) => [raw(p), jsonPost(p, { courtId: f.c1.id })]).map(async (r) => (await r).status));

    expect(statuses.every((s) => s === 404)).toBe(true);
  });
});

describe('C-92 N-40 기기 연결 — 역할 밖의 메시지는 서버가 거부한다', () => {
  it('운영자 명령의 보기는 명령 전부를 덮는다(명령이 늘면 여기에도 넣는다)', () => {
    expect(Object.keys(SAMPLE_COMMANDS).sort()).toEqual([...COMMAND_TYPES].sort());
  });

  it('부심과 전광판은 운영자 명령을 하나도 보낼 수 없고, 경기 기록도 바뀌지 않는다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    const judge = await connectDevice(f.c1, 'judge');
    const b = await board(f.c1.boardKey);
    expect((await command(op, { type: 'load', matchId: f.m1.id })).ok).toBe(true);
    const before = await eventCount(op);

    const codes = [];
    for (const [type, fields] of Object.entries(SAMPLE_COMMANDS)) {
      for (const d of [judge, b]) {
        d.send({ type: 'cmd', id: `x-${type}`, command: { type, ...fields } });
        codes.push((await d.take((m) => m.type === 'error' || m.type === 'ack')).code);
      }
    }

    expect(codes).toEqual(Array(codes.length).fill('forbidden'));
    expect(await eventCount(op)).toBe(before);
  });

  it('운영자와 전광판은 부심 누름·시험 누름·자리 잡기를 보낼 수 없다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    const b = await board(f.c1.boardKey);
    const messages = [
      { type: 'press', id: 'p1', color: 'chung', button: 'body', clientAt: Date.now() },
      { type: 'test-press', id: 't1', button: 'body' },
      { type: 'claim', seat: 1 },
    ];

    const codes = [];
    for (const m of messages) {
      for (const d of [op, b]) {
        d.send(m);
        codes.push((await d.take((x) => x.type === 'error' || x.type === 'ack' || x.type === 'seat')).code);
      }
    }

    expect(codes).toEqual(Array(6).fill('forbidden'));
  });

  it('운영자와 부심은 전광판 메시지를 보낼 수 없다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    const judge = await connectDevice(f.c1, 'judge');

    for (const d of [op, judge]) d.send({ type: 'board', id: 'b1', sound: true });

    expect(await op.take((m) => m.type === 'error')).toMatchObject({ code: 'forbidden' });
    expect(await judge.take((m) => m.type === 'error')).toMatchObject({ code: 'forbidden' });
  });

  it('hello 전에 보낸 명령·누름은 거부하고 끊는다', async () => {
    const f = await fixture();
    const results = [];
    for (const m of [{ type: 'cmd', id: 'u1', command: { type: 'start' } }, { type: 'press', id: 'u2', color: 'chung', button: 'body', clientAt: Date.now() }]) {
      const d = await openSocket(`/ws/court/${f.c1.code}`);
      d.send(m);
      results.push([(await d.take((x) => x.type === 'error')).code, await d.waitClosed()]);
    }

    expect(results).toEqual([['unauthorized', 4003], ['unauthorized', 4003]]);
  });

  it('관리자 세션으로는 코트에 들어올 수 없다(채점·운영은 PIN 으로만 — §4.2 역할을 섞지 않는다)', async () => {
    const f = await fixture();
    const session = await signSession('boot@gvcs-mg.org', SESSION_SECRET, 600);
    const d = await openSocket(`/ws/court/${f.c1.code}`);

    d.send({ type: 'hello', token: session, clientAt: Date.now() });

    expect(await d.take((m) => m.type === 'error')).toMatchObject({ code: 'unauthorized' });
    expect(await d.waitClosed()).toBe(4003);
  });

  it('부심 PIN 으로 운영자 토큰을, 운영자 PIN 으로 부심 토큰을 받을 수 없다', async () => {
    const f = await fixture();

    expect((await join(f.c1.code, 'operator', f.c1.judgePin)).status).toBe(403);
    expect((await join(f.c1.code, 'judge', f.c1.operatorPin)).status).toBe(403);
    expect((await join(f.c1.code, 'board', f.c1.operatorPin)).status).toBe(400);
  });
});

describe('C-92 운영자에게도 금지된 것(§4.2 의 조건부 칸)', () => {
  it('간이 모드가 아니면 운영자가 득점을 넣을 수 없다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    await command(op, { type: 'load', matchId: f.m1.id });

    expect(await command(op, { type: 'solo-score', color: 'chung', tech: 'body' })).toMatchObject({ ok: false, error: { code: 'not_solo' } });
  });

  it('시계가 도는 동안에는 자리 비우기·부심 수 변경을 거부한다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    const j1 = await connectDevice(f.c1, 'judge');
    const j2 = await connectDevice(f.c1, 'judge');
    await claim(j1, 1);
    await claim(j2, 2);
    await command(op, { type: 'load', matchId: f.m1.id });
    expect((await command(op, { type: 'start' })).ok).toBe(true);

    expect(await command(op, { type: 'free-seat', seat: 1 })).toMatchObject({ ok: false, error: { code: 'clock_running' } });
    expect(await command(op, { type: 'settings', judges: 3 })).toMatchObject({ ok: false, error: { code: 'clock_running' } });
  });

  it('다른 코트·다른 대회의 경기는 불러오지도 고치지도 못한다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');

    expect(await command(op, { type: 'load', matchId: f.onC2.id })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(await command(op, { type: 'load', matchId: f.foreign.id })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    for (const target of [f.onC2, f.foreign]) {
      expect(await command(op, { type: 'edit-match', matchId: target.id, chungName: '바뀐 이름' })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    }
    const rows = await env.DB.prepare('SELECT chung_name, status FROM matches WHERE id IN (?, ?)').bind(f.onC2.id, f.foreign.id).all();
    expect(rows.results).toEqual([{ chung_name: '합성선수 청', status: 'pending' }, { chung_name: '합성선수 청', status: 'pending' }]);
  });

  it('끝난 경기 결과는 다음 경기를 불러온 뒤에는 되돌릴 수 없고, 다시 불러올 수도 없다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    await command(op, { type: 'load', matchId: f.m1.id });
    expect((await command(op, { type: 'confirm-match', resultType: 'WDR', winner: 'chung' })).ok).toBe(true);
    await vi.waitFor(async () => {
      expect((await env.DB.prepare('SELECT status FROM matches WHERE id = ?').bind(f.m1.id).first()).status).toBe('done');
    });
    expect((await command(op, { type: 'load', matchId: f.m2.id })).ok).toBe(true);

    expect(await command(op, { type: 'undo' })).toMatchObject({ ok: false, error: { code: 'nothing_to_undo' } });
    expect((await command(op, { type: 'load', matchId: f.m1.id })).ok).toBe(false);
    expect((await env.DB.prepare('SELECT status FROM matches WHERE id = ?').bind(f.m1.id).first()).status).toBe('done');
  });

  it('부심 보기에는 점수·감점·다른 자리의 입력이 없다(D8)', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    const judge = await connectDevice(f.c1, 'judge');
    await command(op, { type: 'load', matchId: f.m1.id });
    await command(op, { type: 'penalty', color: 'hong' });
    judge.send({ type: 'resync' });

    const { view } = await judge.take((m) => m.type === 'welcome');

    for (const key of ['score', 'scores', 'penalties', 'events', 'rounds', 'result', 'judging']) expect(view).not.toHaveProperty(key);
    expect(view).not.toHaveProperty('seats.1.device');
  });
});

describe('C-93 N-41 오류 응답·로그에 이름·PIN·키·세션이 없다', () => {
  let logged;
  afterEach(() => vi.restoreAllMocks());
  const spyConsole = () => {
    logged = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.map(String).join(' ')); });
    }
  };

  it('틀린 요청의 응답 본문과 로그에 보낸 이름·PIN·키·세션이 되돌아오지 않는다', async () => {
    const f = await fixture();
    const secrets = [NAME, f.c1.operatorPin, f.c1.judgePin, f.c1.boardKey, '987654'];
    const session = await signSession('other@gvcs-mg.org', SESSION_SECRET, 600);
    spyConsole();

    // 차례로 보낸다 — 한꺼번에 보내면 가끔 흔들렸다(2026-10·12 두 번, 인계 문서의 '되풀이되면 고칠 것')
    const requests = [
      () => jsonPost('/api/join', { code: f.c1.code, role: 'operator', pin: '987654' }),
      () => jsonPost('/api/join', { code: f.c1.code, role: 'judge', pin: f.c1.operatorPin }),
      () => jsonPost('/api/join', { code: 'NOPE99', role: 'judge', pin: f.c1.judgePin, name: NAME }),
      () => raw('/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: `{"pin":"${f.c1.judgePin}",` }),
      () => raw(`/api/court/${f.c1.boardKey}`),
      // 마지막 글자만 다른 키 — 원래 키의 끝이 'A'일 수 있어(32바이트 키의 끝 글자는 16가지 — 1/16) 그때는 'B'로
      () => raw(`/ws/board/${f.c1.boardKey.slice(0, -1)}${f.c1.boardKey.endsWith('A') ? 'B' : 'A'}`, { headers: { upgrade: 'websocket' } }),
      () => raw(`/ws/board/${f.c1.boardKey}`),
      () => raw(`/b/${f.c1.boardKey}x`),
      () => send('GET', '/api/admin/tournaments', undefined, { cookie: `${SESSION_COOKIE}=${session}` }),
      () => api('POST', `/api/admin/tournaments/${f.tournament.id}/matches`, { courtId: f.c1.id, chungName: `${NAME}${'가'.repeat(40)}` }),
      () => api('POST', `/api/admin/tournaments/${f.tournament.id}/matches`, { courtId: 'no-court', chungName: NAME }),
      () => api('PUT', `/api/admin/matches/${f.m1.id}`, { courtId: f.c1.id, hongTeam: { name: NAME } }),
      () => api('POST', `/api/admin/tournaments/${f.tournament.id}/matches/import`, { rows: [['경기 번호'], ['', '없는 코트', '', NAME]] }),
      () => api('POST', '/api/admin/tournaments', { name: `${NAME}${'가'.repeat(100)}`, startsOn: '2099-11-07', endsOn: '2099-11-07', courts: ['1코트'] }),
    ];
    const responses = [];
    for (const request of requests) responses.push(await request());
    const bodies = await Promise.all(responses.map((r) => (r instanceof Response ? r.text() : JSON.stringify(r.body))));

    expect(responses.map((r) => r.status)).toEqual([403, 403, 404, 400, 404, 404, 400, 404, 403, 400, 400, 400, 200, 400]); // 가져오기는 오류 행을 200 으로 알린다
    for (const body of bodies) for (const s of [...secrets, session]) expect(body).not.toContain(s);
    for (const line of logged) for (const s of [...secrets, session]) expect(line).not.toContain(s);
  });

  it('틀린 WebSocket 메시지의 오류에는 코드만 있고 보낸 글자가 들어 있지 않다', async () => {
    const f = await fixture();
    const op = await connectDevice(f.c1, 'operator');
    const judge = await connectDevice(f.c1, 'judge');

    op.send({ type: 'cmd', id: 'n1', command: { type: 'extra-match', chungName: NAME.repeat(20) } });
    judge.send({ type: 'press', id: 'n2', color: NAME, button: 'body', clientAt: 0 });
    op.send({ type: 'hello', token: f.c1.boardKey, clientAt: 0 });

    const rejected = await op.take((m) => m.type === 'ack' && m.id === 'n1');
    const errors = [await judge.take((m) => m.type === 'error'), await op.take((m) => m.type === 'error')];
    expect(rejected).toMatchObject({ ok: false, error: { code: 'invalid' } });
    expect(JSON.stringify(rejected)).not.toContain(NAME);
    for (const e of errors) expect(Object.keys(e).sort()).toEqual(['code', 'type']);
  });

  it('서버 오류가 나도 로그에는 오류 종류만 남고 오류 글자(이름 등)는 남지 않는다', async () => {
    spyConsole();
    const failing = { ...env, DB: { prepare: () => { throw new TypeError(`${NAME} ${'1'.repeat(6)}`); } } };

    const res = await worker.fetch(new Request(`${BASE}/api/court/ABC234`), failing);

    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain(NAME);
    expect(logged).toEqual(['server_error TypeError']);
  });

  it('서버 코드의 로그는 정해 둔 꼴(고정 이름 + 오류 종류)뿐이다(정적 검사)', () => {
    const sources = import.meta.glob('../src/**/*.js', { query: '?raw', import: 'default', eager: true });
    const calls = Object.entries(sources).flatMap(([file, text]) => [...text.matchAll(/console\.\w+\([^\n]*/g)].map((m) => [file, m[0]]));
    const SAFE = /^console\.error\('[a-z_]+', err instanceof Error \? err\.name : 'unknown'\)/;

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter(([, line]) => !SAFE.test(line))).toEqual([]);
  });
});

describe('C-94 N-42 전광판 링크 — 검색 노출 차단, 추측할 수 없는 키', () => {
  it('robots.txt 는 모든 경로의 수집을 막는다', async () => {
    const res = await raw('/robots.txt');

    expect(res.status).toBe(200);
    expect((await res.text()).replace(/\r/g, '')).toMatch(/User-agent: \*\nDisallow: \/\n?/);
  });

  it('전광판 화면은 검색 차단 머리·메타와 no-referrer 로 나가고, 키는 경로에만 있다', async () => {
    const f = await fixture();

    const res = await raw(`/b/${f.c1.boardKey}`);
    const html = await res.text();

    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  });

  it('키는 무작위 32바이트(43자)이고 코트마다 다르며, D1 에는 해시만 둔다', async () => {
    const created = await createTournament({ courts: ['1코트', '2코트', '3코트', '4코트'] });
    const keys = created.courts.map((c) => c.boardKey);

    expect(keys.every((k) => /^[A-Za-z0-9_-]{43}$/.test(k))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    const rows = await env.DB.prepare('SELECT board_key_hash FROM courts WHERE tournament_id = ?').bind(created.tournament.id).all();
    expect(rows.results.every((r) => /^[0-9a-f]{64}$/.test(r.board_key_hash) && !keys.includes(r.board_key_hash))).toBe(true);
  });

  it('한 글자만 달라도, 길이가 달라도, 재발급 전 키여도 전광판으로 붙을 수 없다', async () => {
    const f = await fixture();
    const key = f.c1.boardKey;
    const flipped = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    const reissued = (await api('POST', `/api/admin/courts/${f.c1.id}/reissue`, { boardKey: true })).body.court.boardKey;

    const statuses = await Promise.all([flipped, key.slice(0, -1), `${key}A`, key].map(async (k) =>
      (await raw(`/ws/board/${encodeURIComponent(k)}`, { headers: { upgrade: 'websocket' } })).status));

    expect(statuses).toEqual([404, 404, 404, 404]);
    expect((await raw(`/ws/board/${reissued}`, { headers: { upgrade: 'websocket' } })).status).toBe(101);
  });

  it('전광판 화면 코드는 키를 주소의 경로에서만 읽는다(쿼리·해시에 두지 않는다)', () => {
    const [boardJs] = Object.values(import.meta.glob('../public/js/board.js', { query: '?raw', import: 'default', eager: true }));

    expect(boardJs).toContain('location.pathname');
    expect(boardJs).not.toMatch(/location\.(search|hash)|URLSearchParams/);
  });
});

describe('C-95 N-46 이름·소속의 태그·스크립트는 글자로만 다룬다', () => {
  it('태그를 넣은 이름·소속은 바꾸지 않고 그대로 저장되고 그대로 돌려준다', async () => {
    const f = await fixture();

    const res = await api('POST', `/api/admin/tournaments/${f.tournament.id}/matches`, {
      courtId: f.c1.id, division: '"><svg onload=alert(1)>', chungName: SCRIPT_NAME, chungTeam: TAG_TEAM, hongName: '&lt;b&gt;', hongTeam: "'; DROP TABLE matches; --",
    });

    expect(res.status).toBe(201);
    const row = await env.DB.prepare('SELECT division, chung_name, chung_team, hong_name, hong_team FROM matches WHERE id = ?').bind(res.body.match.id).first();
    expect(row).toEqual({
      division: '"><svg onload=alert(1)>', chung_name: SCRIPT_NAME, chung_team: TAG_TEAM, hong_name: '&lt;b&gt;', hong_team: "'; DROP TABLE matches; --",
    });
    expect(res.body.match).toMatchObject({ chungName: SCRIPT_NAME, chungTeam: TAG_TEAM });
  });

  it('운영자·전광판에게도 이름은 글자 그대로 간다(화면이 글자로 그린다)', async () => {
    const f = await fixture();
    await api('PUT', `/api/admin/matches/${f.m1.id}`, { courtId: f.c1.id, chungName: SCRIPT_NAME, chungTeam: TAG_TEAM });
    const op = await connectDevice(f.c1, 'operator');
    const b = await board(f.c1.boardKey);

    await command(op, { type: 'load', matchId: f.m1.id });

    const patch = await b.take((m) => m.type === 'patch' && m.view?.match);
    expect(patch.view.match).toMatchObject({ chung: { name: SCRIPT_NAME, team: TAG_TEAM } });
  });

  it('화면 코드에는 HTML 을 해석하는 API 가 없다(정적 검사)', () => {
    const sources = {
      ...import.meta.glob('../public/js/*.js', { query: '?raw', import: 'default', eager: true }),
      ...import.meta.glob('../public/shared/*.js', { query: '?raw', import: 'default', eager: true }),
      ...import.meta.glob('../src/pages/*.html', { query: '?raw', import: 'default', eager: true }),
    };
    const UNSAFE = [
      /\.(innerHTML|outerHTML)\s*\+?=/, /\[\s*['"`](innerHTML|outerHTML|srcdoc)['"`]\s*\]/, /insertAdjacentHTML|setHTMLUnsafe|document\.write/,
      /createContextualFragment|DOMParser|\beval\(|\bFunction\(/, /setAttribute\(\s*['"`](on[a-z]+|srcdoc)['"`]/, /setTimeout\(\s*['"`]/, /\son[a-z]+\s*=\s*['"]/,
    ];
    const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');   // 주석은 뺀다(주소의 // 는 남긴다)

    expect(Object.keys(sources).length).toBeGreaterThan(30);   // 화면 파일이 실제로 읽혔는지
    expect(Object.entries(sources).filter(([, text]) => UNSAFE.some((re) => re.test(code(text)))).map(([file]) => file)).toEqual([]);
  });
});

describe('C-93 감사 기록에도 선수 이름이 없다', () => {
  it('이름으로 경기를 만들고·고치고·가져오고·번외 경기를 만들어도 감사 기록에는 id·건수만 있다', async () => {
    const f = await fixture();
    const t = f.tournament.id;
    await api('POST', `/api/admin/tournaments/${t}/matches`, { courtId: f.c1.id, chungName: NAME });
    await api('PUT', `/api/admin/matches/${f.m2.id}`, { courtId: f.c1.id, hongName: NAME });
    await api('POST', `/api/admin/tournaments/${t}/matches/import`, { rows: [['', '1코트', '', NAME, '', '', '', '']] });
    const op = await connectDevice(f.c1, 'operator');
    expect((await command(op, { type: 'extra-match', chungName: NAME })).ok).toBe(true);
    expect((await command(op, { type: 'edit-match', matchId: f.m1.id, hongTeam: NAME })).ok).toBe(true);

    const audit = (await env.DB.prepare('SELECT * FROM audit WHERE tournament_id = ?').bind(t).all()).results;
    const names = (await env.DB.prepare('SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ? AND (chung_name = ? OR hong_name = ? OR hong_team = ?)').bind(t, NAME, NAME, NAME).first()).n;

    expect(names).toBe(5);
    expect(audit.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(audit)).not.toContain(NAME);
  });
});

describe('N-43 심판·운영자의 이름·계정·접속 주소는 받지도 두지도 않는다', () => {
  const columnsOf = async (table) => (await env.DB.prepare(`PRAGMA table_info(${table})`).all()).results.map((c) => c.name).sort();
  const dumpTables = async () => JSON.stringify(await Promise.all(['devices', 'pin_attempts', 'audit'].map(async (t) => (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results)));

  it('기기·PIN 시도 표에는 역할·자리·해시만 있다', async () => {
    expect(await columnsOf('devices')).toEqual(['court_id', 'created_at', 'last_seen', 'pin_version', 'role', 'token_hash', 'tournament_id']);
    expect(await columnsOf('pin_attempts')).toEqual(['failures', 'key', 'locked_until', 'lockouts', 'updated_at']);
  });

  it('참여 때 이름을 덧붙여 보내도 어디에도 남지 않고, 접속 주소는 해시로만 남는다', async () => {
    const f = await fixture();
    const ip = '203.0.113.77';
    const body = (pin) => JSON.stringify({ code: f.c1.code, role: 'judge', pin, name: NAME });
    const headers = { 'content-type': 'application/json', 'cf-connecting-ip': ip };

    await raw('/api/join', { method: 'POST', headers, body: body('000000') });
    await raw('/api/join', { method: 'POST', headers, body: body(f.c1.judgePin) });

    const dump = await dumpTables();
    expect(dump).not.toContain(NAME);
    expect(dump).not.toContain(ip);
  });

  it('C-168 PIN 을 틀린 기기의 표지도 해시로만 남는다', async () => {
    const f = await fixture();
    const device = 'c0ffee'.padEnd(32, '0');
    const body = JSON.stringify({ code: f.c1.code, role: 'judge', pin: '000000', device });

    const res = await raw('/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body });

    expect(res.status).toBe(403);
    expect(await dumpTables()).not.toContain(device);   // 틀린 기록이 남아 있는 동안(맞히면 지운다)
  });
});
