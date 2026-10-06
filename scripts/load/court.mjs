// 부하 시험의 코트 하나(계획 Task 22 — N-20, C-91). 운영자 2·부심 4·전광판 2·여유 4 를 실제 WebSocket 으로 붙이고,
// 1초마다 부심 3명이 같은 기술을 눌러(초당 3회 입력) 한 번씩 인정받게 한다. 청·홍을 번갈아 점수 차가 벌어지지 않게 하고,
// 라운드(2분)가 끝나기 전에 운영자가 멈춤 → 시간 되돌림 → 시작으로 경기를 계속 이어 간다. 합성 대회만 쓴다(N-45).
import { setTimeout as sleep } from 'node:timers/promises';

const SEATS = 4;
const SPARES = 4;
const BOARDS = 2;
const OPERATORS = 2;
const HEARTBEAT_MS = 1_500;        // S-20 — 3초 동안 소식이 없으면 서버가 끊김으로 본다
const EVENT_MS = 1_000;            // 1초마다 기술 하나 — 부심 3명이 누르므로 초당 3회 입력
const PRESS_GAP_MS = 100;          // 한 기술 안 부심 사이 간격(묶음 창 1초 안)
const ROUND_REFRESH_MS = 100_000;  // 라운드 2분이 끝나기 전에 시간을 되돌린다
const ROUND_MS = 120_000;
const ACK_TIMEOUT_MS = 5_000;
const WELCOME_TIMEOUT_MS = 10_000;
const SETTLE_MS = 2_000;           // 끝낸 뒤 마지막 방송을 기다린다
const OVERSIZED_CHARS = 5_000;     // 서버 한도(4,096자)를 넘는 잡음

/** 코트 하나의 측정 그릇. */
export function createStats() {
  return { pressRtt: [], cmdRtt: [], took: [], boardLatency: [], clockLatency: [], errors: {}, lost: 0, drops: 0, events: 0, noise: 0, noiseRejected: 0 };
}

const countError = (stats, code) => { stats.errors[code] = (stats.errors[code] ?? 0) + 1; };

/** WebSocket 기기 하나 — ack 를 기다리고 왕복·서버 처리 시간을 모은다. 끊기면 drops 로 센다. */
function openDevice(ctx, path, { role, noisy = false }) {
  const { stats } = ctx;
  const ws = new WebSocket(`${ctx.wsBase}${path}`);
  const pending = new Map();
  const listeners = [];
  let closing = false;
  let seq = 0;
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'ping' && role === 'judge') ws.send(JSON.stringify({ type: 'pong', t0: m.t0, clientAt: Date.now() }));
    if (m.type === 'ack') pending.get(m.id)?.(m);
    if (m.type === 'error' && !noisy) countError(stats, m.code);
    if (noisy && (m.type === 'error' || (m.type === 'ack' && !m.ok))) stats.noiseRejected += 1;   // 서버가 잡음을 받아 거부했다
    for (const fn of listeners) fn(m);
  });
  ws.addEventListener('close', () => {
    if (!closing) stats.drops += noisy ? 0 : 1;
    for (const resolve of pending.values()) resolve(null);
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('연결 실패')), { once: true });
  });
  const send = (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
  const waitFor = (match, ms = WELCOME_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('응답을 기다리다 시간이 지났습니다')), ms);
    listeners.push((m) => { if (match(m)) { clearTimeout(timer); resolve(m); } });
  });
  /** id 를 붙여 보내고 ack 를 기다린다. 오지 않으면 lost. */
  const request = (body, samples) => new Promise((resolve) => {
    seq += 1;
    const id = `${role}${seq}`;
    const sentAt = Date.now();
    const timer = setTimeout(() => { pending.delete(id); stats.lost += 1; resolve(null); }, ACK_TIMEOUT_MS);
    pending.set(id, (ack) => {
      clearTimeout(timer);
      pending.delete(id);
      if (ack) {
        samples.push(Date.now() - sentAt);
        if (Number.isFinite(ack.took)) stats.took.push(ack.took);
        if (!ack.ok) countError(stats, ack.error?.code ?? 'unknown');
      }
      resolve(ack);
    });
    send({ ...body, id });
  });
  const beat = setInterval(() => send({ type: 'beat' }), HEARTBEAT_MS);
  const close = () => { closing = true; clearInterval(beat); ws.close(1000); };
  const device = { opened, send, waitFor, request, close, onMessage: (fn) => listeners.push(fn) };
  ctx.devices.push(device);
  return device;
}

async function join(ctx, role) {
  const pin = role === 'operator' ? ctx.court.operatorPin : ctx.court.judgePin;
  const res = await fetch(`${ctx.base}/api/join`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: ctx.court.code, role, pin }),
  });
  if (!res.ok) throw new Error(`참여 실패(${role}) ${res.status}`);
  return (await res.json()).token;
}

/** 참여 → 연결 → hello. welcome 기다림은 먼저 걸어 두되, 연결이 실패하면 처리되지 않은 거부가 남지 않게 막는다. */
async function helloDevice(ctx, role, { noisy = false } = {}) {
  const token = await join(ctx, role);
  const d = openDevice(ctx, `/ws/court/${ctx.court.code}`, { role, noisy });
  const welcome = d.waitFor((m) => m.type === 'welcome');
  welcome.catch(() => {});
  await d.opened;
  d.send({ type: 'hello', token, clientAt: Date.now() });
  await welcome;
  return d;
}

async function boardDevice(ctx, n) {
  const d = openDevice(ctx, `/ws/board/${ctx.court.boardKey}`, { role: 'board' });
  const welcome = d.waitFor((m) => m.type === 'welcome');
  welcome.catch(() => {});
  await d.opened;
  await welcome;
  d.send({ type: 'board', id: `load-board-${n}`, sound: false });
  return d;
}

const op = (d, stats, command) => d.request({ type: 'cmd', command }, stats.cmdRtt);

/**
 * 전광판이 본 점수 변화 → 그 기술의 마지막(정족수를 채운) 누름부터 걸린 시간. 한 기술 = 1점(punch)이라 k번째 점수가 k번째 기술이다
 * (누름이 거부되면 짝이 어긋나 지연이 크게 나온다 — 실패 쪽으로 틀린다). 시계 켜짐·꺼짐 변화도 잰다. 모든 전광판을 본다.
 */
function watchBoard(board, ctx) {
  const seen = { chung: 0, hong: 0, running: null };
  board.onMessage((m) => {
    if ((m.type !== 'patch' && m.type !== 'welcome') || !m.view?.chung) return;
    const now = Date.now();
    for (const color of ['chung', 'hong']) {
      for (let k = seen[color] + 1; k <= m.view[color].score; k += 1) {
        const sentAt = ctx.lastPressAt[color][k - 1];
        if (sentAt !== undefined) ctx.stats.boardLatency.push(now - sentAt);
      }
      seen[color] = Math.max(seen[color], m.view[color].score);
    }
    const sentAt = ctx.clockSentAt.get(board);
    if (seen.running !== null && m.view.running !== seen.running && sentAt !== undefined) {
      ctx.stats.clockLatency.push(now - sentAt);
      ctx.clockSentAt.delete(board);
    }
    seen.running = m.view.running;
  });
  return seen;
}

/** 시계 명령 — 전광판마다 바뀐 시계를 볼 때까지 잰다(§7.2 시계 시작·정지 → 전광판 p95 300ms). */
async function clock(ctx, operator, boards, command) {
  const now = Date.now();
  for (const b of boards) ctx.clockSentAt.set(b, now);
  return op(operator, ctx.stats, command);
}

/** 기술 하나 — 자리 하나(k % 4 — 청은 1·3번, 홍은 2·4번 자리가 번갈아 쉰다)는 쉬고 셋이 PRESS_GAP_MS 간격으로 같은 기술을 누른다. */
async function scoreOnce(ctx, judges, k) {
  const color = k % 2 === 0 ? 'chung' : 'hong';
  const pressers = judges.filter((_, i) => i !== k % SEATS);
  const presses = [];
  for (const [i, judge] of pressers.entries()) {
    if (i > 0) await sleep(PRESS_GAP_MS);
    if (i === pressers.length - 1) ctx.lastPressAt[color].push(Date.now());
    presses.push(judge.request({ type: 'press', color, button: 'punch', clientAt: Date.now() }, ctx.stats.pressRtt));
  }
  await Promise.all(presses);
  ctx.stats.events += 1;
}

/** C-57 — 이 코트에만 잘못된 메시지·한도를 넘는 쓰기를 퍼붓는 기기. 오류는 이 기기 것이라 세지 않고, 서버가 거부한 수만 센다. */
async function startNoise(ctx, ratePerSecond) {
  const d = await helloDevice(ctx, 'judge', { noisy: true });
  const junk = ['{', JSON.stringify({ type: 'cmd', id: 'x', command: { type: 'start' } }), 'x'.repeat(OVERSIZED_CHARS),
    JSON.stringify({ type: 'press', id: 'n', color: 'chung', button: 'punch', clientAt: Date.now() })];
  let n = 0;
  const timer = setInterval(() => { d.send(junk[n % junk.length]); n += 1; ctx.stats.noise += 1; }, Math.max(1, Math.round(1_000 / ratePerSecond)));
  return () => clearInterval(timer);
}

async function connectAll(ctx) {
  const operators = [];
  for (let i = 0; i < OPERATORS; i += 1) operators.push(await helloDevice(ctx, 'operator'));
  const judges = [];
  for (let i = 0; i < SEATS + SPARES; i += 1) judges.push(await helloDevice(ctx, 'judge'));
  const boards = [];
  for (let i = 0; i < BOARDS; i += 1) boards.push(await boardDevice(ctx, i + 1));
  return { main: operators[0], seated: judges.slice(0, SEATS), boards };
}

async function play(ctx, { main, seated, boards }, durationMs) {
  const startedAt = Date.now();
  let refreshedAt = startedAt;
  for (let k = 0; Date.now() - startedAt < durationMs; k += 1) {
    const due = startedAt + (k + 1) * EVENT_MS;
    await scoreOnce(ctx, seated, k);
    if (Date.now() - refreshedAt >= ROUND_REFRESH_MS) {
      await clock(ctx, main, boards, { type: 'stop' });
      await op(main, ctx.stats, { type: 'adjust', remainingMs: ROUND_MS });
      await clock(ctx, main, boards, { type: 'start' });
      refreshedAt = Date.now();
    }
    await sleep(Math.max(0, due - Date.now()));
  }
}

/**
 * 코트 하나를 durationMs 동안 돌린다. 끝나면 운영자와 모든 전광판의 최종 점수가 보낸 기술 수와 같은지(유실 0) 본다.
 * 도중에 실패해도 소켓·타이머는 모두 닫는다.
 * @param {{base:string, wsBase:string, court:object, matchId:string, durationMs:number, noise?:number}} p noise = 초당 잡음 메시지 수(0 이면 없음)
 */
export async function runCourt({ base, wsBase, court, matchId, durationMs, noise = 0 }) {
  const ctx = { base, wsBase, court, stats: createStats(), lastPressAt: { chung: [], hong: [] }, clockSentAt: new Map(), devices: [] };
  let stopNoise = () => {};
  try {
    const devices = await connectAll(ctx);
    const seen = devices.boards.map((b) => watchBoard(b, ctx));
    await op(devices.main, ctx.stats, { type: 'load', matchId });
    await op(devices.main, ctx.stats, { type: 'settings', judges: SEATS });
    for (const [i, judge] of devices.seated.entries()) judge.send({ type: 'claim', seat: i + 1 });
    await Promise.all(devices.seated.map((judge) => judge.waitFor((m) => m.type === 'seat')));
    await clock(ctx, devices.main, devices.boards, { type: 'start' });
    if (noise > 0) stopNoise = await startNoise(ctx, noise);
    await play(ctx, devices, durationMs);
    stopNoise();
    await sleep(SETTLE_MS);

    const final = devices.main.waitFor((m) => m.type === 'welcome');
    devices.main.send({ type: 'resync' });
    const view = (await final).view;
    const boardScores = seen.map((s) => ({ chung: s.chung, hong: s.hong }));
    const consistent = boardScores.every((b) => b.chung === view.chung.score && b.hong === view.hong.score)
      && view.chung.score + view.hong.score === ctx.stats.events;
    return { ...ctx.stats, final: { chung: view.chung.score, hong: view.hong.score }, boards: boardScores, consistent };
  } finally {
    stopNoise();
    for (const d of ctx.devices) d.close();
  }
}
