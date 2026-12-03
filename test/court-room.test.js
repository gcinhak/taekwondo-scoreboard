// 통합 시험(I) — 로컬 workerd 에서 실제 WebSocket 으로 가상 운영자·부심·전광판을 코트 Durable Object 에 붙인다(계획 Task 10).
import { SELF, env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { WT_2026_06 } from '../public/shared/preset.js';
import { hashToken, newToken } from '../src/lib/devices.js';
import { hashPin } from '../src/lib/pins.js';

const SECRET = 'test-pin-secret-0123456789abcdef'; // vitest.config.js 의 합성 값과 같다
const BASE = 'https://tkd.gvcs.site';
const OP_PIN = '111111';
const JUDGE_PIN = '222222';
const WAIT_MS = 3_000;

let courtNo = 0;
let msgNo = 0;
const nextId = (prefix) => `${prefix}${(msgNo += 1)}`;

async function courtRow(t, c, code, position) {
  return env.DB.prepare(
    'INSERT INTO courts (id, tournament_id, name, position, code, operator_pin_hash, judge_pin_hash, board_key_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(c, t, `${position}코트`, position, code, await hashPin(OP_PIN, SECRET, c, 'operator'),
    await hashPin(JUDGE_PIN, SECRET, c, 'judge'), await hashToken(newToken()));
}

/** 합성 대회·코트·프리셋·경기 두 개. 전광판 키는 원문을 돌려준다(D1 에는 해시만). */
async function setupCourt() {
  courtNo += 1;
  const t = `t${courtNo}`;
  const c = `c${courtNo}`;
  const code = `COURT${courtNo}`;
  const boardKey = newToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO tournaments (id, name, starts_on, ends_on, delete_after, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(t, '합성 대회', '2026-11-01', '2026-11-01', now + 30 * 86_400_000, now),
    await courtRow(t, c, code, 1),
    env.DB.prepare('UPDATE courts SET board_key_hash = ? WHERE id = ?').bind(await hashToken(boardKey), c),
    env.DB.prepare('INSERT INTO presets (id, tournament_id, name, rules, builtin, is_default) VALUES (?, ?, ?, ?, ?, 1)')
      .bind(`${t}-p`, t, 'WT 2026-06', JSON.stringify(WT_2026_06), WT_2026_06.id),
    ...[1, 2].map((i) => env.DB.prepare(
      'INSERT INTO matches (id, tournament_id, court_id, number, position, division, chung_name, chung_team, hong_name, hong_team, preset_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(`${c}-m${i}`, t, c, `10${i}`, i, '합성 부문', `합성선수 청${i}`, '가상중', `합성선수 홍${i}`, '가상고', `${t}-p`)),
  ]);
  return { t, c, code, boardKey, m1: `${c}-m1`, m2: `${c}-m2` };
}

const post = (path, body) => SELF.fetch(`${BASE}${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const tagOf = (n) => n.toString(16).padStart(32, '0');   // 합성 기기 표지(C-168) — 32자리 16진수

/** 받은 메시지를 쌓아 두고, 조건에 맞는 메시지가 올 때까지 기다려 꺼내는 시험용 기기. */
async function open(path) {
  const res = await SELF.fetch(`${BASE}${path}`, { headers: { upgrade: 'websocket' } });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  ws.accept();
  const inbox = [];
  const all = [];
  let wake = () => {};
  let closedCode = null;
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); inbox.push(m); all.push(m); wake(); });
  ws.addEventListener('close', (e) => { closedCode = e.code; wake(); });
  return {
    all,
    get closedCode() { return closedCode; },
    send: (m) => ws.send(JSON.stringify(m)),
    close: () => ws.close(1000),
    async take(match, ms = WAIT_MS) {
      const deadline = Date.now() + ms;
      for (;;) {
        const i = inbox.findIndex(match);
        if (i >= 0) return inbox.splice(0, i + 1)[i];
        if (Date.now() > deadline) throw new Error(`메시지를 기다리다 시간이 지났습니다: ${JSON.stringify(inbox.slice(-3))}`);
        await new Promise((resolve) => { wake = resolve; setTimeout(resolve, 25); });
      }
    },
    async waitClosed(ms = WAIT_MS) {
      const deadline = Date.now() + ms;
      while (closedCode === null && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
      return closedCode;
    },
  };
}

async function tokenFor(court, role) {
  const res = await post('/api/join', { code: court.code, role, pin: role === 'operator' ? OP_PIN : JUDGE_PIN });
  expect(res.status).toBe(200);
  return (await res.json()).token;
}

async function device(court, role, token) {
  const t = token ?? await tokenFor(court, role);
  const d = await open(`/ws/court/${court.code}`);
  d.send({ type: 'hello', token: t, clientAt: Date.now() });
  d.welcome = await d.take((m) => m.type === 'welcome' || m.type === 'error');
  d.token = t;
  return d;
}

async function cmd(op, command) {
  const id = nextId('c');
  op.send({ type: 'cmd', id, command });
  return op.take((m) => m.type === 'ack' && m.id === id);
}

async function seat(judge, n) {
  judge.send({ type: 'claim', seat: n });
  return judge.take((m) => m.type === 'seat' || m.type === 'error');
}

async function press(judge, color, button) {
  const id = nextId('p');
  judge.send({ type: 'press', id, color, button, clientAt: Date.now() });
  return judge.take((m) => m.type === 'ack' && m.id === id);
}

/** 운영자 + 앉은 부심 둘 + 불러온 경기 */
async function readyCourt() {
  const court = await setupCourt();
  const op = await device(court, 'operator');
  const j1 = await device(court, 'judge');
  const j2 = await device(court, 'judge');
  await seat(j1, 1);
  await seat(j2, 2);
  expect((await cmd(op, { type: 'load', matchId: court.m1 })).ok).toBe(true);
  return { court, op, j1, j2 };
}

describe('참여 API (F-10, F-11, F-15)', () => {
  it('맞는 PIN 으로 토큰을 받고, 틀린 PIN 은 거부하며 5번 틀리면 잠긴다 (C-66)', async () => {
    const court = await setupCourt();

    for (let i = 0; i < 5; i += 1) expect((await post('/api/join', { code: court.code, role: 'judge', pin: '000000' })).status).toBe(403);
    const locked = await post('/api/join', { code: court.code, role: 'judge', pin: JUDGE_PIN });

    expect(locked.status).toBe(429);
    expect((await post('/api/join', { code: court.code, role: 'operator', pin: OP_PIN })).status).toBe(200);
  });

  it('잠기면 남은 시간을 알린다 — 몇 초 뒤 다시 시도할지(글과 Retry-After) (2026-12-02 부심 걸어 보기)', async () => {
    const court = await setupCourt();
    for (let i = 0; i < 5; i += 1) await post('/api/join', { code: court.code, role: 'judge', pin: '000000' });

    const locked = await post('/api/join', { code: court.code, role: 'judge', pin: JUDGE_PIN });
    const seconds = Number(locked.headers.get('retry-after'));

    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(60);
    expect((await locked.json()).error.message).toBe(`PIN을 여러 번 틀려 잠겼습니다 — ${seconds}초 뒤 다시 시도하세요.`);
  });

  it('C-168 PIN 틀린 횟수는 기기마다 센다 — 한 기기가 잠겨도 같은 주소의 다른 기기는 틀리면 틀렸다고, 맞으면 참여한다', async () => {
    const court = await setupCourt();
    const join = (device, pin) => post('/api/join', { code: court.code, role: 'judge', pin, device });
    for (let i = 0; i < 5; i += 1) expect((await join(tagOf(1), '000000')).status).toBe(403);

    const locked = await join(tagOf(1), JUDGE_PIN);
    const other = await join(tagOf(2), '000000');

    expect(locked.status).toBe(429);
    expect(other.status).toBe(403);
    expect((await join(tagOf(2), JUDGE_PIN)).status).toBe(200);
  });

  it('C-168 기기를 바꿔 가며 틀리면 코트·역할 합산 30번에서 그 역할을 모두 잠그고, 코트가 잠겼다고 알린다', async () => {
    const court = await setupCourt();
    const join = (device, pin, role = 'judge') => post('/api/join', { code: court.code, role, pin, device });
    for (let i = 0; i < 30; i += 1) expect((await join(tagOf(100 + i), '000000')).status).toBe(403);

    const locked = await join(tagOf(999), JUDGE_PIN);
    const seconds = Number(locked.headers.get('retry-after'));

    expect(locked.status).toBe(429);
    expect(seconds).toBeGreaterThan(0);
    expect((await locked.json()).error.message).toBe(`이 코트에 틀린 PIN이 많이 들어와 잠시 잠겼습니다 — ${seconds}초 뒤 다시 시도하세요.`);
    expect((await join(tagOf(999), OP_PIN, 'operator')).status).toBe(200);   // 다른 역할은 따로 센다
  });

  it('C-168 기기 표지를 바꿔 가며 동시에 보내도 합산 30번을 넘지 못한다', async () => {
    const court = await setupCourt();

    const statuses = await Promise.all(Array.from({ length: 45 }, (_, i) =>
      post('/api/join', { code: court.code, role: 'judge', pin: '000000', device: tagOf(200 + i) }).then((r) => r.status)));

    expect(statuses.filter((s) => s === 403).length).toBe(30);
    expect((await post('/api/join', { code: court.code, role: 'judge', pin: JUDGE_PIN, device: tagOf(999) })).status).toBe(429);
  });

  it('C-168 기기 표지가 없거나 꼴이 다르면 접속 주소로 센다(예전 화면·스크립트) — 표지가 있는 기기는 따로', async () => {
    const court = await setupCourt();
    const join = (device, pin) => post('/api/join', { code: court.code, role: 'judge', pin, ...(device === undefined ? {} : { device }) });
    for (const device of [undefined, 'x', 42, undefined, 'A'.repeat(32)]) expect((await join(device, '000000')).status).toBe(403);

    expect((await join('not-a-tag', JUDGE_PIN)).status).toBe(429);
    expect((await join(tagOf(3), JUDGE_PIN)).status).toBe(200);
  });

  it('C-168 맞힌 기기는 제 기록만 지우고, 코트·역할 합산은 그대로 둔다(맞힌 기기가 있어도 두드리는 쪽의 한도가 늘지 않는다)', async () => {
    const court = await setupCourt();
    const join = (device, pin) => post('/api/join', { code: court.code, role: 'judge', pin, device });
    for (let i = 0; i < 4; i += 1) await join(tagOf(1), '000000');
    expect((await join(tagOf(1), JUDGE_PIN)).status).toBe(200);
    for (let i = 0; i < 4; i += 1) expect((await join(tagOf(1), '000000')).status).toBe(403);   // 제 기록은 0부터 다시
    expect((await join(tagOf(1), JUDGE_PIN)).status).toBe(200);
    for (let i = 0; i < 22; i += 1) expect((await join(tagOf(400 + i), '000000')).status).toBe(403);

    expect((await join(tagOf(1), JUDGE_PIN)).status).toBe(429);   // 4 + 4 + 22 = 30 — 합산으로 잠김
  });

  it('C-168 합산 잠금도 되풀이되면 길어진다(1분 → 2분)', async () => {
    const court = await setupCourt();
    const join = (device, pin) => post('/api/join', { code: court.code, role: 'judge', pin, device });
    const lockOnce = async (from) => {
      for (let i = 0; i < 30; i += 1) await join(tagOf(from + i), '000000');
      return Number((await join(tagOf(from + 99), JUDGE_PIN)).headers.get('retry-after'));
    };

    expect(await lockOnce(500)).toBeLessThanOrEqual(60);
    await env.DB.prepare('UPDATE pin_attempts SET locked_until = 0 WHERE locked_until > ?').bind(Date.now()).run();   // 1분이 지났다고 치고

    expect(await lockOnce(700)).toBeGreaterThan(60);
  });

  it('없는 코트 코드와 형식이 틀린 요청은 거부한다', async () => {
    expect((await post('/api/join', { code: 'NOPE99', role: 'judge', pin: JUDGE_PIN })).status).toBe(404);
    expect((await post('/api/join', { code: 'COURT1', role: 'admin', pin: JUDGE_PIN })).status).toBe(400);
    expect((await post('/api/join', ['x'])).status).toBe(400);
  });
});

describe('코트 연결과 권한 (C-92, F-13)', () => {
  it('hello 없이 보낸 메시지는 거부하고 끊는다', async () => {
    const court = await setupCourt();
    const d = await open(`/ws/court/${court.code}`);

    d.send({ type: 'cmd', id: 'x1', command: { type: 'start' } });

    expect(await d.take((m) => m.type === 'error')).toMatchObject({ code: 'unauthorized' });
    expect(await d.waitClosed()).toBe(4003);
  });

  it('C-121 다른 코트의 토큰으로는 들어올 수 없다', async () => {
    const a = await setupCourt();
    const b = await setupCourt();

    const d = await device(b, 'judge', await tokenFor(a, 'judge'));

    expect(d.welcome).toMatchObject({ type: 'error', code: 'unauthorized' });
  });

  it('부심은 명령을, 전광판은 누름을 보낼 수 없다', async () => {
    const court = await setupCourt();
    const judge = await device(court, 'judge');
    const board = await open(`/ws/board/${court.boardKey}`);
    await board.take((m) => m.type === 'welcome');

    judge.send({ type: 'cmd', id: 'x2', command: { type: 'start' } });
    board.send({ type: 'press', id: 'x3', color: 'chung', button: 'body', clientAt: Date.now() });

    expect(await judge.take((m) => m.type === 'error')).toMatchObject({ code: 'forbidden' });
    expect(await board.take((m) => m.type === 'error')).toMatchObject({ code: 'forbidden' });
  });

  it('F-13 같은 기기가 새 창에서 들어오면 나중 창이 자리를 갖고 먼저 창은 알림 뒤 끊긴다', async () => {
    const court = await setupCourt();
    const first = await device(court, 'judge');
    await seat(first, 1);

    const second = await device(court, 'judge', first.token);

    expect(await first.take((m) => m.type === 'notify')).toMatchObject({ reason: 'replaced' });
    expect(await first.waitClosed()).toBe(4000);
    expect(second.welcome.view.seat).toBe(1);
  });

  it('C-65 연결 중인 자리는 다른 기기가 차지할 수 없고, 운영자가 비우면 넘겨받는다', async () => {
    const court = await setupCourt();
    const op = await device(court, 'operator');
    const a = await device(court, 'judge');
    const b = await device(court, 'judge');
    await seat(a, 1);

    expect(await seat(b, 1)).toMatchObject({ type: 'error', code: 'seat_taken' });
    expect((await cmd(op, { type: 'free-seat', seat: 1 })).ok).toBe(true);
    expect(await seat(b, 1)).toMatchObject({ type: 'seat', seat: 1 });
  });
});

describe('경기 진행 (C-29, C-54, C-125)', () => {
  it('부심 두 명이 몸통을 누르면 운영자와 전광판의 점수가 오르고, 부심에게는 점수가 가지 않는다', async () => {
    const { court, op, j1, j2 } = await readyCourt();
    const board = await open(`/ws/board/${court.boardKey}`);
    expect((await cmd(op, { type: 'start' })).ok).toBe(true);

    expect(await press(j1, 'chung', 'body')).toMatchObject({ ok: true });
    expect(await press(j2, 'chung', 'body')).toMatchObject({ ok: true });

    const opPatch = await op.take((m) => m.type === 'patch' && m.view.chung?.score === 2);
    expect(opPatch.events.some((e) => e.kind === 'score' && e.source === 'judges')).toBe(true);
    await board.take((m) => m.view?.chung?.score === 2);
    const judgeKeys = new Set(j1.all.filter((m) => m.view).flatMap((m) => Object.keys(m.view)));
    // D8 허용 키만 — court(코트·대회 이름)·next(다음 경기)·seats(자리별 연결 여부)는 점수가 아니다(Task 16)
    expect([...judgeKeys].sort()).toEqual(['court', 'input', 'judges', 'match', 'next', 'phase', 'round', 'running', 'seat', 'seats', 'solo']);
    const judgeView = j1.all.filter((m) => m.type === 'patch').at(-1).view; // F-43 상태 줄
    expect(judgeView).toMatchObject({ match: { number: '101', chung: { name: '합성선수 청1' } }, phase: 'round', seat: 1, input: { open: true } });
  });

  it('S-26 C-54 연결된 부심이 정족수보다 적으면 시계를 시작할 수 없다', async () => {
    const { op, j2 } = await readyCourt();
    j2.close();
    await op.take((m) => m.type === 'patch' && m.view.seats?.['2']?.connected === false);

    expect(await cmd(op, { type: 'start' })).toMatchObject({ ok: false, error: { code: 'judges_missing' } });
  });

  it('N-22 누름과 명령의 ack 에 서버 처리 시간(ms)이 실린다(부하 시험이 잰다)', async () => {
    const { op, j1 } = await readyCourt();
    await cmd(op, { type: 'start' });

    const acks = [await press(j1, 'chung', 'body'), await cmd(op, { type: 'stop' })];

    for (const ack of acks) expect(ack).toMatchObject({ ok: true, took: expect.any(Number) });
    expect(acks.every((a) => Number.isInteger(a.took) && a.took >= 0)).toBe(true);
  });

  it('C-29 C-53 같은 번호의 명령을 두 번 보내도 한 번만 적용된다', async () => {
    const { op } = await readyCourt();

    op.send({ type: 'cmd', id: 'same-1', command: { type: 'penalty', color: 'hong' } });
    op.send({ type: 'cmd', id: 'same-1', command: { type: 'penalty', color: 'hong' } });

    expect(await op.take((m) => m.type === 'ack' && m.id === 'same-1')).toMatchObject({ ok: true });
    expect(await op.take((m) => m.type === 'ack' && m.id === 'same-1')).toMatchObject({ ok: true, duplicate: true });
    op.send({ type: 'resync' });
    expect((await op.take((m) => m.type === 'welcome')).view.hong.penalties).toBe(1);
  });

  it('C-117 시험 입력은 운영자 콘솔에만 보이고 경기 기록에 남지 않는다', async () => {
    const { op, j1 } = await readyCourt();

    j1.send({ type: 'test-press', id: 'tp1', button: 'head' });

    expect(await op.take((m) => m.type === 'test')).toMatchObject({ seat: 1, button: 'head' });
    op.send({ type: 'resync' });
    expect((await op.take((m) => m.type === 'welcome')).view.chung.score).toBe(0);
  });
});

describe('F-74 측정 기록과 F-64 진단 (계획 Task 20 — C-83, C-117, C-131)', () => {
  it('부심 누름과 정족수 인정이 이 경기의 측정에 잡히고, 운영자 진단 자료에 자리별 왕복·신뢰 여부가 있다', async () => {
    const { op, j1, j2 } = await readyCourt();
    await cmd(op, { type: 'start' });

    await press(j1, 'chung', 'body');
    await press(j2, 'chung', 'body');
    op.send({ type: 'resync' });

    const { diag } = (await op.take((m) => m.type === 'welcome')).view;
    expect(diag.match).toMatchObject({ presses: 2, recognized: 1, pressLatency: { count: 2 }, quorumDelay: { count: 1 } });
    expect(diag.seats['1']).toEqual({ rtt: null, reliable: false });   // 시험 기기는 ping 에 답하지 않는다 — 표본 없음
  });

  it('C-117 시험 입력은 측정에도 잡히지 않는다', async () => {
    const { op, j1 } = await readyCourt();

    j1.send({ type: 'test-press', id: 'tp-m', button: 'head' });
    await op.take((m) => m.type === 'test');
    op.send({ type: 'resync' });

    expect((await op.take((m) => m.type === 'welcome')).view.diag.match.presses).toBe(0);
  });

  it('C-83 경기를 확정하면 측정 기록이 결과와 함께 D1 에 남고, 이름·PIN·키는 들어 있지 않다', async () => {
    const { court, op, j1, j2 } = await readyCourt();
    await cmd(op, { type: 'start' });
    await press(j1, 'chung', 'head');
    await press(j2, 'chung', 'head');

    await cmd(op, { type: 'confirm-match', resultType: 'RSC', winner: 'chung' });

    const { metrics } = await env.DB.prepare('SELECT metrics FROM matches WHERE id = ?').bind(court.m1).first();
    expect(JSON.parse(metrics)).toMatchObject({ presses: 2, recognized: 1 });
    expect(metrics).not.toMatch(/합성선수|가상|111111|222222/);
  });
});

describe('알람과 재접속 (T-03, C-34)', () => {
  it('T-03 시계 만료는 서버 알람이 판정하고 전광판에 버저 신호를 보낸다', async () => {
    const { court, op } = await readyCourt();
    const board = await open(`/ws/board/${court.boardKey}`);
    await cmd(op, { type: 'start' });
    await cmd(op, { type: 'stop' });
    await cmd(op, { type: 'adjust', remainingMs: 300 });

    await cmd(op, { type: 'start' });

    expect((await board.take((m) => m.sounds?.includes('buzzer'))).view).toMatchObject({ phase: 'round-end', remainingMs: 0 });
  });

  it('C-34 같은 부심이 재접속한 뒤 다시 눌러도 한 묶음에서는 한 표다(자리로 센다)', async () => {
    const { court, op, j1 } = await readyCourt();
    await cmd(op, { type: 'start' });
    await press(j1, 'chung', 'body');

    const again = await device(court, 'judge', j1.token);
    await new Promise((r) => setTimeout(r, 350)); // 재입력 최소 간격(0.3초)보다 뒤
    expect(await press(again, 'chung', 'body')).toMatchObject({ ok: true });

    op.send({ type: 'resync' });
    expect((await op.take((m) => m.type === 'welcome')).view.chung.score).toBe(0);
  });
});

describe('보존·한 경기 한 코트·기록 (C-46, C-118, F-70)', () => {
  it('C-46 코트 서버가 재시작되어도 점수와 경기가 그대로다', async () => {
    const { court, op } = await readyCourt();
    await cmd(op, { type: 'penalty', color: 'hong' });
    const stub = env.COURT.get(env.COURT.idFromName(court.c));

    await evictDurableObject(stub, { webSockets: 'close' });
    const again = await device(court, 'operator');

    expect(again.welcome.view).toMatchObject({ phase: 'ready', chung: { score: 1 }, match: { number: '101' } });
  });

  it('C-118 N-40 다른 코트의 경기는 찾지 못하고, 코트가 정해지지 않은 경기도 한 코트가 불러가면 그 코트 것이 된다', async () => {
    const { court, op } = await readyCourt();
    const otherCode = `${court.code}B`;
    await (await courtRow(court.t, `${court.c}b`, otherCode, 2)).run();
    await env.DB.prepare('INSERT INTO matches (id, tournament_id, number, position) VALUES (?, ?, ?, ?)').bind(`${court.c}-free`, court.t, '999', 9).run();
    const other = await device({ ...court, code: otherCode }, 'operator');

    expect(await cmd(other, { type: 'load', matchId: court.m1 })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    await cmd(op, { type: 'load', matchId: `${court.c}-free` });
    expect(await cmd(other, { type: 'load', matchId: `${court.c}-free` })).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('F-70 F-71 경기를 확정하면 결과와 이벤트가 D1 에 남고, 되돌리면 지워진다', async () => {
    const { court, op } = await readyCourt();
    await cmd(op, { type: 'penalty', color: 'chung' });

    await cmd(op, { type: 'confirm-match', resultType: 'DSQ', winner: 'hong' });
    const row = await env.DB.prepare('SELECT status, result FROM matches WHERE id = ?').bind(court.m1).first();
    const events = await env.DB.prepare('SELECT COUNT(*) AS n FROM match_events WHERE match_id = ?').bind(court.m1).first();

    expect(row.status).toBe('done');
    expect(JSON.parse(row.result)).toMatchObject({ resultType: 'DSQ', winner: 'hong', rounds: [{ round: 1, hong: { score: 1 } }] });
    expect(events.n).toBe(2);

    await cmd(op, { type: 'undo' });
    expect((await env.DB.prepare('SELECT status FROM matches WHERE id = ?').bind(court.m1).first()).status).toBe('live');
  });

  it('C-138 대진 경기를 확정하면 승자가 다음 경기 칸에 들어가 대기 목록에 보이고, 되돌리면 칸이 비워진다', async () => {
    const { court, op } = await readyCourt();
    const m3 = `${court.c}-m3`;
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO matches (id, tournament_id, court_id, number, position, division, hong_name, hong_team, preset_id)
        VALUES (?, ?, ?, '103', 3, '합성 부문 결승', '합성선수 홍3', '가상고', ?)`).bind(m3, court.t, court.c, `${court.t}-p`),
      env.DB.prepare("UPDATE matches SET next_match_id = ?, next_slot = 'chung' WHERE id = ?").bind(m3, court.m1),
    ]);
    const slot = () => env.DB.prepare('SELECT chung_name, chung_team FROM matches WHERE id = ?').bind(m3).first();

    await cmd(op, { type: 'confirm-match', resultType: 'RSC', winner: 'hong' });
    expect(await slot()).toEqual({ chung_name: '합성선수 홍1', chung_team: '가상고' });
    op.send({ type: 'resync' });
    const queue = (await op.take((m) => m.type === 'welcome')).view.queue;
    expect(queue.find((q) => q.id === m3).chung).toEqual({ name: '합성선수 홍1', team: '가상고' });

    await cmd(op, { type: 'undo' });
    expect(await slot()).toEqual({ chung_name: '', chung_team: '' });
  });

  it('C-146 전광판은 다음 경기(대진이 아니면 지금 경기)가 속한 대진표를 받고, 기록원이 끄면 받지 않는다. 부심은 받지 않는다', async () => {
    const court = await setupCourt();
    const m3 = `${court.c}-m3`;
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO matches (id, tournament_id, court_id, number, position, division, hong_name, hong_team, preset_id)
        VALUES (?, ?, ?, '103', 3, '합성 부문 결승', '합성선수 홍3', '가상고', ?)`).bind(m3, court.t, court.c, `${court.t}-p`),
      env.DB.prepare("UPDATE matches SET next_match_id = ?, next_slot = 'chung', division = '합성 부문 준결승' WHERE id = ?").bind(m3, court.m1),
    ]);
    const op = await device(court, 'operator');
    expect((await cmd(op, { type: 'load', matchId: court.m1 })).ok).toBe(true);
    const board = await open(`/ws/board/${court.boardKey}`);
    const judge = await device(court, 'judge');

    const shown = (await board.take((m) => m.type === 'welcome')).view.bracket;
    expect(shown.focus).toBe(court.m1);   // 다음 경기(m2)는 대진이 아니라서 지금 경기의 대진
    expect(shown.matches.map((m) => [m.id, m.number, m.next?.id ?? null])).toEqual([[court.m1, '101', m3], [m3, '103', null]]);
    expect(shown.matches[1]).toMatchObject({ hongName: '합성선수 홍3', status: 'pending' });
    expect(judge.welcome.view).not.toHaveProperty('bracket');

    await cmd(op, { type: 'board-bracket', on: false });
    expect((await board.take((m) => m.type === 'patch' && !('bracket' in m.view))).view.match.id).toBe(court.m1);   // 그 앞 patch(부심 연결)는 건너뛴다
    op.send({ type: 'resync' });
    expect((await op.take((m) => m.type === 'welcome')).view).toMatchObject({ bracketShow: false, hasBracket: true });
  });

  it('진행 중인 경기가 있으면 다른 경기를 불러올 수 없고, 손대지 않은 경기는 바꿀 수 있다', async () => {
    const { court, op } = await readyCourt();

    expect((await cmd(op, { type: 'load', matchId: court.m2 })).ok).toBe(true);
    expect((await env.DB.prepare('SELECT status FROM matches WHERE id = ?').bind(court.m1).first()).status).toBe('pending');
    await cmd(op, { type: 'penalty', color: 'chung' });
    expect(await cmd(op, { type: 'load', matchId: court.m1 })).toMatchObject({ ok: false, error: { code: 'match_in_progress' } });
  });
});

describe('운영자 콘솔 자료 (계획 Task 17 — F-55, F-60)', () => {
  it('F-55 운영자는 다시 붙을 때(welcome) 경기 이벤트 전체를 받고, 부심·전광판은 받지 않는다', async () => {
    const { op, j1 } = await readyCourt();
    await cmd(op, { type: 'penalty', color: 'hong' });

    op.send({ type: 'resync' });
    j1.send({ type: 'resync' });
    const opWelcome = await op.take((m) => m.type === 'welcome');
    const judgeWelcome = await j1.take((m) => m.type === 'welcome');

    expect(opWelcome.events.map((e) => e.kind)).toContain('penalty');
    expect(judgeWelcome).not.toHaveProperty('events');
  });

  it('C-114 부심이 누르면 운영자에게 그 자리가 무엇을 눌렀는지 알린다(부심에게는 알리지 않는다)', async () => {
    const { op, j1, j2 } = await readyCourt();
    await cmd(op, { type: 'start' });

    await press(j1, 'hong', 'head');
    const pressed = await op.take((m) => m.type === 'pressed');

    expect(pressed).toMatchObject({ seat: 1, color: 'hong', button: 'head', at: expect.any(Number) });
    expect(j2.all.some((m) => m.type === 'pressed')).toBe(false);
  });
});

describe('전광판 관리 (계획 Task 18 — F-25, F-26, F-66, C-130)', () => {
  async function boardOf(court, id, sound = false) {
    const board = await open(`/ws/board/${court.boardKey}`);
    await board.take((m) => m.type === 'welcome');
    board.send({ type: 'board', id, sound });
    return board;
  }

  it('전광판이 기기 id·소리 켜짐을 알리면 운영자 보기의 전광판 목록에 나온다', async () => {
    const { court, op } = await readyCourt();

    await boardOf(court, 'board-a', false);

    const patch = await op.take((m) => m.type === 'patch' && m.view.boards?.length === 1);
    expect(patch.view.boards).toEqual([{ id: 'board-a', connected: true, sound: false, flipped: false }]);
  });

  it('운영자가 좌우를 바꾸면 그 전광판만 바뀌고, 다시 붙어도 그대로다(F-27)', async () => {
    const { court, op } = await readyCourt();
    const a = await boardOf(court, 'board-a', true);
    const b = await boardOf(court, 'board-b', true);
    await op.take((m) => m.type === 'patch' && m.view.boards?.length === 2);

    expect((await cmd(op, { type: 'board-flip', board: 'board-a', flipped: true })).ok).toBe(true);

    expect((await a.take((m) => m.type === 'patch' && m.view.flipped === true)).view.flipped).toBe(true);
    expect((await b.take((m) => m.type === 'patch')).view.flipped).toBe(false);
    a.close();
    const again = await boardOf(court, 'board-a', true);
    expect((await again.take((m) => m.type === 'welcome' && m.view.flipped === true)).view.flipped).toBe(true);
  });

  it('버저 시험은 고른 전광판에만 소리 신호를 보낸다', async () => {
    const { court, op } = await readyCourt();
    const a = await boardOf(court, 'board-a', true);
    const b = await boardOf(court, 'board-b', true);

    await cmd(op, { type: 'board-buzz', board: 'board-a' });

    expect(await a.take((m) => m.type === 'sound')).toMatchObject({ sound: 'buzzer', test: true });
    await new Promise((r) => setTimeout(r, 200));
    expect(b.all.some((m) => m.type === 'sound')).toBe(false);
  });

  it('C-130 전광판이 끊기면 운영자 목록에서 빠진다', async () => {
    const { court, op } = await readyCourt();
    const a = await boardOf(court, 'board-a', true);
    await op.take((m) => m.type === 'patch' && m.view.boards?.length === 1);

    a.close();

    expect((await op.take((m) => m.type === 'patch' && m.view.boards?.length === 0)).view.boards).toEqual([]);
  });

  it('C-130 닫힘 처리 중에도 소켓이 목록에 남아 있는 런타임에서, 운영자에게 보내는 목록은 그 전광판을 뺀다', async () => {
    const { court, op } = await readyCourt();
    const a = await boardOf(court, 'board-a', true);
    await op.take((m) => m.type === 'patch' && m.view.boards?.length === 1);
    const before = a.all.length;

    // 로컬 workerd(브라우저 탭 닫기)에서는 webSocketClose 때 그 소켓이 아직 getWebSockets() 에 있다 — 그 상태를 그대로 만든다.
    await runInDurableObject(env.COURT.get(env.COURT.idFromName(court.c)), async (room, state) => {
      const ws = state.getWebSockets().find((s) => s.deserializeAttachment()?.boardId === 'board-a');
      await room.webSocketClose(ws, 1006, '', false);
    });

    const patch = await op.take((m) => m.type === 'patch');
    expect(patch.view.boards).toEqual([]);
    expect(a.all.slice(before).some((m) => m.type === 'patch')).toBe(false);   // 닫히는 소켓에는 보내지 않는다
  });
});

describe('C-76 운영자의 경기 정보 수정·번외 경기 (F-50 — 자기 코트의 시작 전 경기만)', () => {
  const names = { chungName: '합성선수 청가', chungTeam: '가상중', hongName: '합성선수 홍가', hongTeam: '가상고' };
  const rowOf = (id) => env.DB.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
  // 코트는 방송(patch)을 ack 보다 먼저 보내므로, cmd() 가 ack 를 기다리며 지나친 메시지까지 받은 순서대로 찾는다
  const lastPatch = (d, match) => d.all.filter((m) => m.type === 'patch' && match(m.view)).at(-1);
  async function shortPreset(court) {
    const id = `${court.t}-short`;
    await env.DB.prepare('INSERT INTO presets (id, tournament_id, name, rules, builtin, is_default) VALUES (?, ?, ?, ?, NULL, 0)')
      .bind(id, court.t, '합성 1분 30초', JSON.stringify({ ...WT_2026_06, id, name: '합성 1분 30초', roundMs: 90_000 })).run();
    return id;
  }

  it('대기 중인 경기의 선수 이름·소속을 고치면 D1 과 운영자 대기 목록에 바로 보인다', async () => {
    const { court, op } = await readyCourt();

    const ack = await cmd(op, { type: 'edit-match', matchId: court.m2, ...names });

    expect(ack.ok).toBe(true);
    expect(await rowOf(court.m2)).toMatchObject({ chung_name: '합성선수 청가', hong_team: '가상고', status: 'pending' });
    const patch = lastPatch(op, (v) => v.queue?.some((q) => q.chung.name === '합성선수 청가'));
    expect(patch.view.queue[0]).toMatchObject({ id: court.m2, hong: { name: '합성선수 홍가', team: '가상고' }, presetId: `${court.t}-p` });
    expect(patch.view.presets).toEqual([{ id: `${court.t}-p`, name: 'WT 2026-06', inUse: true, judges: 3 }]);   // 고를 프리셋(이름과 [사용] — C-151, 부심 수 — C-161)
  });

  it('불러왔지만 시작하지 않은 경기는 고칠 수 있고, 프리셋을 바꾸면 새 규칙으로 다시 준비된다', async () => {
    const { court, op } = await readyCourt();
    const presetId = await shortPreset(court);

    const ack = await cmd(op, { type: 'edit-match', matchId: court.m1, ...names, presetId });

    expect(ack.ok).toBe(true);
    const patch = lastPatch(op, (v) => v.match?.chung.name === '합성선수 청가');
    expect(patch.view).toMatchObject({ phase: 'ready', remainingMs: 90_000, match: { id: court.m1, hong: { name: '합성선수 홍가' } } });
    expect(await rowOf(court.m1)).toMatchObject({ preset_id: presetId, status: 'live' });
  });

  it('시작한 경기, 다른 코트의 경기, 다른 대회의 프리셋은 고치지 못한다', async () => {
    const { court, op } = await readyCourt();
    const other = await setupCourt();
    await cmd(op, { type: 'settings', solo: true });
    await cmd(op, { type: 'start' });

    expect((await cmd(op, { type: 'edit-match', matchId: court.m1, ...names })).error.code).toBe('match_started');
    expect((await cmd(op, { type: 'edit-match', matchId: other.m2, ...names })).error.code).toBe('not_found');
    expect((await cmd(op, { type: 'edit-match', matchId: court.m2, ...names, presetId: `${other.t}-p` })).ok).toBe(false);
    expect(await rowOf(court.m2)).toMatchObject({ chung_name: '합성선수 청2' });
  });

  it('번외 경기를 만들면 이 코트의 대기 목록 맨 앞에 서고(대기가 20개를 넘어도 바로 불러온다) 번외로 표시된다(F-70)', async () => {
    const { court, op } = await readyCourt();
    await env.DB.batch(Array.from({ length: 22 }, (_, i) => env.DB.prepare(
      'INSERT INTO matches (id, tournament_id, court_id, number, position, division, preset_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).bind(`${court.c}-q${i}`, court.t, court.c, `9${String(i).padStart(2, '0')}`, 10 + i, '합성 부문', `${court.t}-p`)));

    const ack = await cmd(op, { type: 'extra-match', division: '시범 경기', ...names });

    expect(ack.ok).toBe(true);
    const row = await env.DB.prepare("SELECT * FROM matches WHERE court_id = ? AND division = '시범 경기'").bind(court.c).first();
    expect(row).toMatchObject({ extra: 1, status: 'pending', chung_name: '합성선수 청가', preset_id: `${court.t}-p` });
    const patch = lastPatch(op, (v) => v.queue?.some((q) => q.id === row.id));
    expect(patch.view.queue[0]).toMatchObject({ id: row.id, extra: true });
  });

  it('프리셋을 고르지 않고 이름만 고치면 지금 프리셋(기본이 아니어도)을 그대로 둔다', async () => {
    const { court, op } = await readyCourt();
    const presetId = await shortPreset(court);
    await env.DB.prepare('UPDATE matches SET preset_id = ? WHERE id = ?').bind(presetId, court.m2).run();

    expect((await cmd(op, { type: 'edit-match', matchId: court.m2, chungName: '합성선수 청나' })).ok).toBe(true);

    expect(await rowOf(court.m2)).toMatchObject({ chung_name: '합성선수 청나', chung_team: '가상중', preset_id: presetId });
  });

  it('C-53 같은 번호의 번외 경기 명령을 두 번 보내도 경기는 하나만 생긴다', async () => {
    const { court, op } = await readyCourt();

    op.send({ type: 'cmd', id: 'extra-1', command: { type: 'extra-match', division: '합성 시범' } });
    op.send({ type: 'cmd', id: 'extra-1', command: { type: 'extra-match', division: '합성 시범' } });

    expect(await op.take((m) => m.type === 'ack' && m.id === 'extra-1')).toMatchObject({ ok: true });
    expect(await op.take((m) => m.type === 'ack' && m.id === 'extra-1')).toMatchObject({ ok: true, duplicate: true });
    const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM matches WHERE court_id = ? AND division = '합성 시범'").bind(court.c).first();
    expect(n).toBe(1);
  });

  it('칸이 너무 길면 거부한다', async () => {
    const { op } = await readyCourt();

    expect((await cmd(op, { type: 'extra-match', division: '가'.repeat(41) })).ok).toBe(false);
  });
});

describe('C-127 경기 사이 대기 화면 (F-48, F-24)', () => {
  it('운영자보다 먼저 붙은 부심·전광판도 코트 이름과 다음 경기를 받는다', async () => {
    const court = await setupCourt();

    const judge = await device(court, 'judge');
    const board = await open(`/ws/board/${court.boardKey}`);
    const boardWelcome = await board.take((m) => m.type === 'welcome');

    expect(judge.welcome.view).toMatchObject({ phase: 'idle', court: { name: '1코트', tournament: '합성 대회' }, next: { number: '101' } });
    expect(boardWelcome.view).toMatchObject({ phase: 'idle', court: { name: '1코트' }, next: { number: '101', chung: { name: '합성선수 청1' } } });
  });
});

describe('노트북 한 대 운영 (F-67)', () => {
  /** 기록원 토큰으로 '전광판으로' 인사한 연결 — 링크 없이 그 코트의 전광판이 된다. */
  async function laptopBoard(court, token) {
    const board = await open(`/ws/court/${court.code}`);
    board.send({ type: 'hello', token, clientAt: Date.now(), as: 'board' });
    board.first = await board.take((m) => m.type === 'welcome' || m.type === 'error');
    return board;
  }

  it('C-132 기록원 토큰으로 전광판 창을 열면 전광판 보기를 받고 기록원 연결은 그대로다. 부심 토큰은 거부', async () => {
    const { court, op, j1 } = await readyCourt();

    const board = await laptopBoard(court, op.token);
    expect(board.first).toMatchObject({ type: 'welcome', view: { flipped: false } });
    expect(board.first.view).not.toHaveProperty('queue');   // 기록원 보기가 아니다
    board.send({ type: 'board', id: 'b-laptop0000000000', sound: true });
    const patch = await op.take((m) => m.type === 'patch' && m.view.boards?.length === 1);
    expect(patch.view.boards[0]).toMatchObject({ id: 'b-laptop0000000000', connected: true, sound: true });
    expect(op.closedCode).toBe(null);
    expect((await cmd(op, { type: 'start' })).ok).toBe(true);   // 기록원은 계속 조작한다
    board.send({ type: 'cmd', id: 'x1', command: { type: 'stop' } });
    expect(await board.take((m) => m.type === 'error')).toMatchObject({ code: 'forbidden' });

    const fake = await laptopBoard(court, j1.token);
    expect(fake.first).toMatchObject({ type: 'error', code: 'unauthorized' });
  });

  it('C-132 다른 코트의 기록원 토큰, 전광판이 아닌 as 값은 거부되고, 붙은 뒤 다시 인사해도 기록원이 되지 않는다', async () => {
    const { court, op } = await readyCourt();
    const other = await setupCourt();
    const otherOp = await device(other, 'operator');

    expect((await laptopBoard(court, otherOp.token)).first).toMatchObject({ type: 'error', code: 'unauthorized' });
    for (const as of ['operator', 'judge', '']) {
      const d = await open(`/ws/court/${court.code}`);
      d.send({ type: 'hello', token: op.token, clientAt: Date.now(), as });
      expect(await d.take((m) => m.type === 'welcome' || m.type === 'error')).toMatchObject({ type: 'error', code: 'unauthorized' });
    }
    const board = await laptopBoard(court, op.token);
    board.send({ type: 'hello', token: op.token, clientAt: Date.now() });
    expect(await board.take((m) => m.type === 'error')).toMatchObject({ code: 'invalid' });
    board.send({ type: 'cmd', id: 'x2', command: { type: 'one-device', on: true } });
    expect(await board.take((m) => m.type === 'error')).toMatchObject({ code: 'forbidden' });
  });

  it('C-133 PIN 을 재발급하면 전광판 링크는 그대로여도 기록원 권한으로 연 전광판은 끊긴다', async () => {
    const { court, op } = await readyCourt();
    const linked = await open(`/ws/board/${court.boardKey}`);
    await linked.take((m) => m.type === 'welcome');
    const laptop = await laptopBoard(court, op.token);

    await env.COURT.get(env.COURT.idFromName(court.c)).fetch('https://court/kick', { method: 'POST' });

    expect(await laptop.waitClosed()).toBe(4001);
    expect(linked.closedCode).toBe(null);
  });

  it('C-134 노트북 한 대 운영을 켜면 불러오는 경기가 기록원 직접 입력으로 시작하고, 끄면 원래대로', async () => {
    const court = await setupCourt();
    const op = await device(court, 'operator');

    const lastView = () => op.all.filter((m) => m.view).at(-1).view;   // cmd 는 ack 앞의 메시지를 비우므로 받은 전체에서 본다
    expect((await cmd(op, { type: 'one-device', on: true })).ok).toBe(true);
    expect(lastView().oneDevice).toBe(true);
    expect((await cmd(op, { type: 'load', matchId: court.m1 })).ok).toBe(true);
    expect(lastView()).toMatchObject({ id: court.m1, settings: { solo: true } });
    expect((await cmd(op, { type: 'start' })).ok).toBe(true);   // 부심이 없어도 시작된다

    expect((await cmd(op, { type: 'one-device', on: false })).ok).toBe(true);
    expect(lastView().oneDevice).toBe(false);
  });

  it('C-134 코트 서버가 잠들었다 깨어나도 켜 둔 한 대 운영이 남고, 규칙을 바꿔 다시 준비한 경기도 직접 입력이다', async () => {
    const court = await setupCourt();
    const op = await device(court, 'operator');
    const short = `${court.t}-short`;
    await env.DB.prepare('INSERT INTO presets (id, tournament_id, name, rules, builtin, is_default) VALUES (?, ?, ?, ?, NULL, 0)')
      .bind(short, court.t, '합성 1분 30초', JSON.stringify({ ...WT_2026_06, id: short, name: '합성 1분 30초', roundMs: 90_000 })).run();
    expect((await cmd(op, { type: 'one-device', on: true })).ok).toBe(true);

    await evictDurableObject(env.COURT.get(env.COURT.idFromName(court.c)));
    expect((await cmd(op, { type: 'load', matchId: court.m1 })).ok).toBe(true);
    expect((await cmd(op, { type: 'edit-match', matchId: court.m1, presetId: short })).ok).toBe(true);

    op.send({ type: 'resync' });
    const { view } = await op.take((m) => m.type === 'welcome');
    expect(view).toMatchObject({ oneDevice: true, remainingMs: 90_000, settings: { solo: true } });
  });
});

describe('재발급 (C-62)', () => {
  it('PIN 을 재발급하면 운영자·부심 연결이 끊기고 이전 토큰으로 들어올 수 없다', async () => {
    const { court, j1 } = await readyCourt();
    await env.DB.prepare('UPDATE courts SET pin_version = pin_version + 1 WHERE id = ?').bind(court.c).run();

    await env.COURT.get(env.COURT.idFromName(court.c)).fetch('https://court/kick', { method: 'POST' });

    expect(await j1.waitClosed()).toBe(4001);
    expect((await device(court, 'judge', j1.token)).welcome).toMatchObject({ type: 'error', code: 'unauthorized' });
  });
});

describe('M3 리뷰 회귀 시험', () => {
  it('HIGH-1 틀린 PIN 을 동시에 많이 보내도 잠금이 걸린다', async () => {
    const court = await setupCourt();

    const statuses = await Promise.all(Array.from({ length: 30 }, () =>
      post('/api/join', { code: court.code, role: 'judge', pin: '000000' }).then((r) => r.status)));

    expect(statuses.filter((s) => s === 403).length).toBeLessThanOrEqual(5);
    expect((await post('/api/join', { code: court.code, role: 'judge', pin: JUDGE_PIN })).status).toBe(429);
  });

  it('맞는 PIN 으로 여러 기기가 참여해도 코트 합산 한도에 걸리지 않는다', async () => {
    const court = await setupCourt();

    const statuses = await Promise.all(Array.from({ length: 40 }, () =>
      post('/api/join', { code: court.code, role: 'judge', pin: JUDGE_PIN }).then((r) => r.status)));

    expect(statuses.every((s) => s === 200)).toBe(true);
  });

  it('MEDIUM-2 전광판이 하트비트에 답해도 문제없이 이어진다', async () => {
    const court = await setupCourt();
    const board = await open(`/ws/board/${court.boardKey}`);
    await board.take((m) => m.type === 'welcome');

    board.send({ type: 'beat' });
    const ping = await board.take((m) => m.type === 'ping');
    board.send({ type: 'pong', t0: ping.t0, clientAt: Date.now() });
    board.send({ type: 'resync' });

    expect(await board.take((m) => m.type === 'welcome')).toMatchObject({ role: 'board' });
  });

  it('MEDIUM-1 코트 서버가 잠들었다 깨어나도(연결 유지) 운영자 대기 목록이 그대로다', async () => {
    const { court, op } = await readyCourt();

    await evictDurableObject(env.COURT.get(env.COURT.idFromName(court.c)));
    op.send({ type: 'resync' });

    expect((await op.take((m) => m.type === 'welcome')).view.queue.map((q) => q.id)).toEqual([court.m2]);
  });

  it('MEDIUM-3 S-20 하트비트가 3초 끊긴 부심은 서버도 끊김으로 보고, 다시 말을 걸면 연결됨으로 돌아온다', async () => {
    const { op, j1 } = await readyCourt();
    const keepAlive = setInterval(() => { op.send({ type: 'beat' }); j1.send({ type: 'beat' }); }, 500);
    try {
      await op.take((m) => m.type === 'patch' && m.view.seats?.['2']?.connected === false, 6_000);
      expect(await cmd(op, { type: 'start' })).toMatchObject({ ok: false, error: { code: 'judges_missing' } });
    } finally {
      clearInterval(keepAlive);
    }
  }, 10_000);

  it('MEDIUM-6 C-62 전광판 키를 재발급하면 전광판도 끊긴다', async () => {
    const court = await setupCourt();
    const board = await open(`/ws/board/${court.boardKey}`);
    await board.take((m) => m.type === 'welcome');

    await env.COURT.get(env.COURT.idFromName(court.c)).fetch('https://court/kick?boards=1', { method: 'POST' });

    expect(await board.waitClosed()).toBe(4001);
  });

  it('LOW F-60 시계가 도는 중에는 자리를 비울 수 없다', async () => {
    const { op } = await readyCourt();
    await cmd(op, { type: 'start' });

    expect(await cmd(op, { type: 'free-seat', seat: 1 })).toMatchObject({ ok: false, error: { code: 'clock_running' } });
  });

  it('MEDIUM-5 한 기기가 쓰기 메시지를 너무 빨리 보내면 빈도 제한에 걸린다', async () => {
    const { j1 } = await readyCourt();

    for (let i = 0; i < 40; i += 1) j1.send({ type: 'test-press', id: `burst${i}`, button: 'body' });

    // 그 메시지의 번호를 싣는다 — 기록원 화면은 그 명령의 기다림만 푼다(C-160 리뷰 MEDIUM)
    expect(await j1.take((m) => m.type === 'error')).toMatchObject({ code: 'rate_limited', id: expect.stringMatching(/^burst/) });
  });

  it('Worker 는 WebSocket 이 아닌 연결 요청을 D1 조회 전에 거부한다', async () => {
    expect((await SELF.fetch(`${BASE}/ws/court/COURT1`)).status).toBe(400);
  });
});

describe('C-161 부심 수 밖의 자리 (F-14, F-60)', () => {
  it('경기를 불러오기 전에는 다음 경기 규칙의 부심 수만큼 고르고, 부심 수 밖의 자리는 서버도 거절한다', async () => {
    const court = await setupCourt();
    const j = await device(court, 'judge');

    expect(j.welcome.view).toMatchObject({ phase: 'idle', judges: 3 });   // 다음 경기 규칙(WT 2026-06)의 부심 수
    expect(await seat(j, 4)).toMatchObject({ type: 'error', code: 'seat_unused' });
    expect(await seat(j, 3)).toMatchObject({ type: 'seat', seat: 3 });
  });

  it('부심 수를 줄여 밖이 된 자리는 지켜 두고(누름은 거절), 기록원에게는 seatLimit 과 그 자리가 보이며, 다시 늘리면 그대로 쓴다', async () => {
    const { court, op } = await readyCourt();
    expect((await cmd(op, { type: 'settings', judges: 4 })).ok).toBe(true);
    const j4 = await device(court, 'judge');
    expect(await seat(j4, 4)).toMatchObject({ type: 'seat', seat: 4 });

    expect((await cmd(op, { type: 'settings', judges: 3 })).ok).toBe(true);

    expect((await j4.take((m) => m.type === 'patch' && m.view.judges === 3)).view.seat).toBe(4);
    const opView = op.all.filter((m) => m.type === 'patch' && m.view.seatLimit === 3).at(-1).view;   // 방송은 ack 보다 먼저 온다
    expect(opView.seats['4']).toMatchObject({ connected: true });
    expect(await press(j4, 'chung', 'body')).toMatchObject({ ok: false, error: { code: 'invalid_seat' } });
    const other = await device(court, 'judge');
    expect(await seat(other, 4)).toMatchObject({ type: 'error', code: 'seat_unused' });

    expect((await cmd(op, { type: 'settings', judges: 4 })).ok).toBe(true);
    expect((await j4.take((m) => m.type === 'patch' && m.view.judges === 4)).view.seat).toBe(4);
  });
});

describe('C-160 기록원 시작·정지 응답 (F-52)', () => {
  it('명령의 ack 에는 그 명령을 반영한 순번(seq)이 실리고, 그 순번의 방송(patch)이 ack 보다 먼저 온다', async () => {
    const { op } = await readyCourt();

    const ack = await cmd(op, { type: 'start' });

    const before = op.all.slice(0, op.all.indexOf(ack)).filter((m) => m.type === 'patch').at(-1);
    expect(ack.seq).toBe(before.seq);
    expect(before.view.running).toBe(true);
  });
});

describe('C-161 배포 전에 저장된 코트 상태 (리뷰 MEDIUM)', () => {
  it('규칙 목록에 부심 수가 없는 옛 상태여도, 기록원보다 먼저 붙은 부심이 다음 경기 규칙의 부심 수를 받는다', async () => {
    const court = await setupCourt();
    await env.DB.prepare('UPDATE presets SET rules = ? WHERE id = ?').bind(JSON.stringify({ ...WT_2026_06, judges: 4, quorum: 3 }), `${court.t}-p`).run();
    expect((await device(court, 'judge')).welcome.view.judges).toBe(4);
    await runInDurableObject(env.COURT.get(env.COURT.idFromName(court.c)), async (room, state) => {
      room.room = { ...room.room, presets: room.room.presets.map(({ judges, ...old }) => old) };   // 이 변경 전의 저장 형식
      await state.storage.put('room', room.room);
    });

    const late = await device(court, 'judge');

    expect(late.welcome.view.judges).toBe(4);
    expect(await seat(late, 4)).toMatchObject({ type: 'seat', seat: 4 });
  });
});

describe('C-164 스스로 나간 부심의 자리 (F-13, F-14)', () => {
  it('[이 기기에서 나가기]를 알리면 자리를 바로 비워, 다른 기기가 기다리지 않고 그 자리를 고른다', async () => {
    const { court, op, j1 } = await readyCourt();

    j1.send({ type: 'leave' });

    expect(await j1.take((m) => m.type === 'left')).toEqual({ type: 'left' });
    await op.take((m) => m.type === 'patch' && m.view.seats?.['1'] === undefined);
    const again = await device(court, 'judge');
    expect(await seat(again, 1)).toEqual({ type: 'seat', seat: 1 });
  });

  it('끊긴 기기를 위해 지키는 자리를 고르면 남은 시간(waitMs)을 함께 알린다', async () => {
    const { court, op, j1 } = await readyCourt();
    j1.close();
    await op.take((m) => m.type === 'patch' && m.view.seats?.['1']?.connected === false);

    const other = await device(court, 'judge');
    const refused = await seat(other, 1);

    expect(refused).toMatchObject({ type: 'error', code: 'seat_reserved' });
    expect(refused.waitMs).toBeGreaterThan(0);
    expect(refused.waitMs).toBeLessThanOrEqual(10_000);
  });
});
