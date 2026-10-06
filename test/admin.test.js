// 대회 관리 API(계획 Task 12) — 대회·코트·프리셋·접속 수단. Worker 를 거쳐 부른다(관리자 쿠키는 합성 값으로 서명).
import { SELF, env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { KTA_2026, WT_2026_06 } from '../public/shared/preset.js';
import { SESSION_COOKIE } from '../src/lib/admin-auth.js';
import { signSession } from '../src/lib/session.js';

const BASE = 'https://tkd.gvcs.site';
const SESSION_SECRET = 'test-session-secret-0123456789abcdef'; // vitest.config.js 의 합성 값
const ADMIN = 'boot@gvcs-mg.org';
const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;
const WAIT_MS = 3_000;
const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;   // 헷갈리는 글자(0·1·I·L·O) 없음

let adminCookie;
async function api(method, path, body) {
  adminCookie ??= `${SESSION_COOKIE}=${await signSession(ADMIN, SESSION_SECRET, 3_600)}`;
  const headers = { cookie: adminCookie };
  if (method !== 'GET') headers['content-type'] = 'application/json';
  const res = await SELF.fetch(`${BASE}${path}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  return { status: res.status, body: await res.json() };
}

let seq = 0;
async function createTournament(extra = {}) {
  seq += 1;
  const res = await api('POST', '/api/admin/tournaments', {
    name: `합성 대회 ${seq}`, startsOn: '2026-11-07', endsOn: '2026-11-08', courts: ['1코트', '2코트'], ...extra,
  });
  expect(res.status).toBe(201);
  return res.body;
}

const join = (code, role, pin) => SELF.fetch(`${BASE}/api/join`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, role, pin }),
});

const until = async (done) => {
  const deadline = Date.now() + WAIT_MS;
  while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
};

/** 운영자로 참여해 WebSocket 으로 붙은 기기 — 메시지를 보내고, 조건에 맞는 메시지나 끊김을 기다린다. */
async function connectOperator(court) {
  const { token } = await (await join(court.code, 'operator', court.operatorPin)).json();
  const res = await SELF.fetch(`${BASE}/ws/court/${court.code}`, { headers: { upgrade: 'websocket' } });
  const ws = res.webSocket;
  ws.accept();
  const inbox = [];
  let closedCode = null;
  ws.addEventListener('message', (e) => inbox.push(JSON.parse(e.data)));
  ws.addEventListener('close', (e) => { closedCode = e.code; });
  const send = (m) => ws.send(JSON.stringify(m));
  const take = async (match) => {
    await until(() => inbox.some(match));
    const i = inbox.findIndex(match);
    expect(i).toBeGreaterThanOrEqual(0);
    return inbox.splice(0, i + 1)[i];
  };
  send({ type: 'hello', token, clientAt: Date.now() });
  await take((m) => m.type === 'welcome');
  return { send, take, waitClosed: async () => { await until(() => closedCode !== null); return closedCode; } };
}

describe('대회 만들기 (F-01, F-05)', () => {
  it('코트마다 코드·운영자 PIN·부심 PIN·전광판 키 원문을 발급 응답에서 한 번 돌려준다', async () => {
    const created = await createTournament();

    expect(created.tournament).toMatchObject({ name: expect.stringMatching(/^합성 대회/), startsOn: '2026-11-07', endsOn: '2026-11-08' });
    expect(created.courts).toHaveLength(2);
    for (const court of created.courts) {
      expect(court.code).toMatch(CODE_RE);
      expect(court.operatorPin).toMatch(/^\d{6}$/);
      expect(court.judgePin).toMatch(/^\d{6}$/);
      expect(court.boardKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(created.courts.map((c) => [c.name, c.position])).toEqual([['1코트', 1], ['2코트', 2]]);
  });

  it('D14 삭제 기한은 마지막 날부터 30일 뒤(KST 0시)다', async () => {
    const { tournament } = await createTournament({ startsOn: '2026-11-07', endsOn: '2026-11-08' });

    expect(tournament.deleteAfter).toBe(Date.UTC(2026, 10, 8) + 30 * DAY_MS - KST_OFFSET_MS);
  });

  it('D1 에는 PIN·전광판 키의 원문을 두지 않는다', async () => {
    const { courts } = await createTournament();

    const row = await env.DB.prepare('SELECT * FROM courts WHERE id = ?').bind(courts[0].id).first();

    expect(JSON.stringify(row)).not.toContain(courts[0].operatorPin);
    expect(JSON.stringify(row)).not.toContain(courts[0].boardKey);
  });

  it('발급받은 PIN 으로 그 코트에 참여할 수 있다', async () => {
    const { courts } = await createTournament();

    expect((await join(courts[0].code, 'operator', courts[0].operatorPin)).status).toBe(200);
    expect((await join(courts[0].code, 'judge', courts[0].judgePin)).status).toBe(200);
  });

  it.each([
    ['이름 빈칸', { name: '  ' }],
    ['날짜 형식', { startsOn: '2026/11/07' }],
    ['없는 날짜', { endsOn: '2026-02-30' }],
    ['시작이 끝보다 뒤', { startsOn: '2026-11-09', endsOn: '2026-11-08' }],
    ['코트 없음', { courts: [] }],
    ['코트 9면', { courts: Array.from({ length: 9 }, (_, i) => `${i + 1}코트`) }],
    ['코트 이름 빈칸', { courts: ['1코트', ' '] }],
  ])('잘못된 입력(%s)은 400이고 아무것도 만들지 않는다', async (_, extra) => {
    const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM tournaments').first()).n;

    const res = await api('POST', '/api/admin/tournaments', {
      name: '합성 대회', startsOn: '2026-11-07', endsOn: '2026-11-08', courts: ['1코트'], ...extra,
    });

    expect(res.status).toBe(400);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM tournaments').first()).n).toBe(before);
  });

  it('목록과 상세에는 PIN·전광판 키가 나오지 않는다', async () => {
    const created = await createTournament();

    const list = await api('GET', '/api/admin/tournaments');
    const detail = await api('GET', `/api/admin/tournaments/${created.tournament.id}`);

    expect(list.body.tournaments.map((t) => t.id)).toContain(created.tournament.id);
    expect(detail.body.courts.map((c) => Object.keys(c).sort())).toEqual([['code', 'id', 'name', 'position'], ['code', 'id', 'name', 'position']]);
    expect(JSON.stringify(detail.body)).not.toContain(created.courts[0].operatorPin);
  });

  it('없는 대회는 404', async () => {
    expect((await api('GET', '/api/admin/tournaments/없는-대회')).status).toBe(404);
  });
});

describe('코트 추가·이름 바꾸기 (F-01)', () => {
  it('코트를 더하면 접속 수단을 함께 발급하고, 8면을 넘지 못한다', async () => {
    const { tournament } = await createTournament({ courts: Array.from({ length: 7 }, (_, i) => `${i + 1}코트`) });

    const eighth = await api('POST', `/api/admin/tournaments/${tournament.id}/courts`, { name: '8코트' });
    const ninth = await api('POST', `/api/admin/tournaments/${tournament.id}/courts`, { name: '9코트' });

    expect(eighth.status).toBe(201);
    expect(eighth.body.court).toMatchObject({ name: '8코트', position: 8, operatorPin: expect.stringMatching(/^\d{6}$/) });
    expect(ninth.status).toBe(409);
  });

  it('코트 이름을 바꾼다', async () => {
    const { tournament, courts } = await createTournament();

    const res = await api('PUT', `/api/admin/courts/${courts[0].id}`, { name: '본 코트' });

    expect(res.body.court).toMatchObject({ id: courts[0].id, name: '본 코트' });
    expect((await api('GET', `/api/admin/tournaments/${tournament.id}`)).body.courts[0].name).toBe('본 코트');
  });
});

describe('C-121 대회끼리 분리', () => {
  it('한 대회의 상세에 다른 대회의 코트가 없고, 한 대회의 PIN 으로 다른 대회 코트에 들어갈 수 없다', async () => {
    const a = await createTournament();
    const b = await createTournament();

    const detailA = await api('GET', `/api/admin/tournaments/${a.tournament.id}`);

    expect(detailA.body.courts.map((c) => c.id)).toEqual(a.courts.map((c) => c.id));
    expect((await join(b.courts[0].code, 'operator', a.courts[0].operatorPin)).status).toBe(403);
  });
});

describe('C-62 재발급 (K12 — 코트 단위)', () => {
  it('PIN 을 재발급하면 이전 PIN 은 거부되고, 그 PIN 으로 들어온 기기는 곧바로 끊긴다', async () => {
    const { courts } = await createTournament();
    const court = courts[0];
    const operator = await connectOperator(court);

    const res = await api('POST', `/api/admin/courts/${court.id}/reissue`, {});

    expect(res.status).toBe(200);
    expect(await operator.waitClosed()).toBe(4001);
    expect(res.body.court.operatorPin).toMatch(/^\d{6}$/);
    expect(res.body.court.boardKey).toBeUndefined();
    expect((await join(court.code, 'operator', res.body.court.operatorPin)).status).toBe(200);
    if (res.body.court.operatorPin !== court.operatorPin) expect((await join(court.code, 'operator', court.operatorPin)).status).toBe(403);
  });

  it('전광판 키도 재발급하면 이전 키로는 연결되지 않는다', async () => {
    const { courts } = await createTournament();
    const court = courts[0];

    const res = await api('POST', `/api/admin/courts/${court.id}/reissue`, { boardKey: true });
    const old = await SELF.fetch(`${BASE}/ws/board/${court.boardKey}`, { headers: { upgrade: 'websocket' } });
    const fresh = await SELF.fetch(`${BASE}/ws/board/${res.body.court.boardKey}`, { headers: { upgrade: 'websocket' } });

    expect(old.status).toBe(404);
    expect(fresh.status).toBe(101);
    fresh.webSocket.accept();
    fresh.webSocket.close(1000);
  });

  it('발급·재발급은 감사 기록에 남지만 PIN 원문은 남지 않는다', async () => {
    const { tournament, courts } = await createTournament();
    const res = await api('POST', `/api/admin/courts/${courts[0].id}/reissue`, {});

    const { results } = await env.DB.prepare('SELECT * FROM audit WHERE tournament_id = ? ORDER BY at').bind(tournament.id).all();

    expect(results.map((r) => r.action)).toEqual(expect.arrayContaining(['tournament.create', 'court.reissue']));
    expect(results.every((r) => r.actor === ADMIN)).toBe(true);
    expect(JSON.stringify(results)).not.toContain(res.body.court.operatorPin);
  });

  it('없는 코트의 재발급은 404', async () => {
    expect((await api('POST', '/api/admin/courts/없는-코트/reissue', {})).status).toBe(404);
  });
});

describe('규칙 프리셋 (F-02, D17)', () => {
  const copyOf = (base, changes) => ({ ...base, id: undefined, ...changes });

  it('C-16 새 대회에는 내장 프리셋 WT 2026-06(기본)과 KTA 2026 이 들어 있다', async () => {
    const { tournament } = await createTournament();

    const { presets } = (await api('GET', `/api/admin/tournaments/${tournament.id}`)).body;

    expect(presets.map((p) => [p.name, p.builtin, p.isDefault])).toEqual([
      ['WT 2026-06', 'wt-2026-06', true], ['KTA 2026', 'kta-2026', false],
    ]);
    expect(presets[1].rules).toMatchObject({ pointGap: KTA_2026.pointGap, passiveTwoPoints: false });
  });

  it('내장 프리셋을 복사해 부문별 프리셋을 만든다', async () => {
    const { tournament } = await createTournament();

    const res = await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: '중등부', roundMs: 90_000 }));

    expect(res.status).toBe(201);
    expect(res.body.preset).toMatchObject({ name: '중등부', builtin: null, isDefault: false, rules: { roundMs: 90_000 } });
    expect(res.body.preset.rules.id).toBe(res.body.preset.id);
  });

  it('C-14 범위를 벗어난 값은 저장하지 않고 어느 칸이 틀렸는지 알려 준다', async () => {
    const { tournament } = await createTournament();

    const res = await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: '틀림', roundMs: 190_000, pointGap: 4 }));

    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['pointGap', 'roundMs']);
    expect((await api('GET', `/api/admin/tournaments/${tournament.id}`)).body.presets).toHaveLength(2);
  });

  it('같은 대회 안에서 이름이 겹치면 409', async () => {
    const { tournament } = await createTournament();

    const res = await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: 'KTA 2026' }));

    expect(res.status).toBe(409);
  });

  it('복사한 프리셋은 고칠 수 있고, 내장 프리셋은 고칠 수 없다(K17)', async () => {
    const { tournament } = await createTournament();
    const { preset } = (await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: '고등부' }))).body;
    const builtin = (await api('GET', `/api/admin/tournaments/${tournament.id}`)).body.presets[0];

    const edited = await api('PUT', `/api/admin/presets/${preset.id}`, { ...preset.rules, restMs: 30_000 });
    const refused = await api('PUT', `/api/admin/presets/${builtin.id}`, { ...builtin.rules, restMs: 30_000 });

    expect(edited.body.preset.rules.restMs).toBe(30_000);
    expect(refused.status).toBe(409);
  });

  it('C-13 경기를 불러온 뒤 프리셋을 고쳐도 그 경기의 값은 바뀌지 않는다', async () => {
    const { tournament, courts } = await createTournament();
    const { preset } = (await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: '중등부', roundMs: 90_000 }))).body;
    await env.DB.prepare('INSERT INTO matches (id, tournament_id, court_id, number, position, preset_id) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(`m-${preset.id}`, tournament.id, courts[0].id, '101', 1, preset.id).run();
    const operator = await connectOperator(courts[0]);
    operator.send({ type: 'cmd', id: 'load-1', command: { type: 'load', matchId: `m-${preset.id}` } });
    expect(await operator.take((m) => m.type === 'ack' && m.id === 'load-1')).toMatchObject({ ok: true });

    await api('PUT', `/api/admin/presets/${preset.id}`, { ...preset.rules, roundMs: 60_000 });
    operator.send({ type: 'resync' });

    expect((await operator.take((m) => m.type === 'welcome')).view.remainingMs).toBe(90_000);
  });

  it('경기가 쓰는 프리셋과 내장 프리셋은 지울 수 없고, 쓰이지 않는 프리셋은 지운다', async () => {
    const { tournament, courts } = await createTournament();
    const used = (await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: '쓰는 것' }))).body.preset;
    const unused = (await api('POST', `/api/admin/tournaments/${tournament.id}/presets`, copyOf(WT_2026_06, { name: '안 쓰는 것' }))).body.preset;
    const builtin = (await api('GET', `/api/admin/tournaments/${tournament.id}`)).body.presets[0];
    await env.DB.prepare('INSERT INTO matches (id, tournament_id, court_id, number, position, preset_id) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(`m-${used.id}`, tournament.id, courts[0].id, '101', 1, used.id).run();

    expect((await api('DELETE', `/api/admin/presets/${used.id}`)).status).toBe(409);
    expect((await api('DELETE', `/api/admin/presets/${builtin.id}`)).status).toBe(409);
    expect((await api('DELETE', `/api/admin/presets/${unused.id}`)).status).toBe(200);
    expect((await api('GET', `/api/admin/tournaments/${tournament.id}`)).body.presets.map((p) => p.name)).not.toContain('안 쓰는 것');
  });
});
