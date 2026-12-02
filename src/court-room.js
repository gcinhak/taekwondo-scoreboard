// 코트 하나의 Durable Object(계획 Task 10, PRD §7). 코트의 서버 상태는 이것 하나다(S-01).
// - 상태를 바꾸는 처리는 하나씩 줄을 세워(serial) 받은 순서대로 적용하고, 모든 방송에 새 순번을 붙인다(S-02).
//   같은 id 의 명령·누름은 한 번만(S-03).
// - 저장(S-05) → 알람 → 방송을 먼저 하고, 경기 결과의 D1 기록은 그 뒤에 한다. 실패하면 알람으로 다시 시도한다.
// - 기기는 WebSocket(Hibernation)으로 붙고, hello + 기기 토큰으로 역할을 정한다. 전광판은 주소의 키로 들어온다.
// - 하트비트가 3초 끊기면 서버도 그 기기를 끊긴 것으로 본다(S-20).
// 경기 규칙·판정은 public/shared/match.js 가 하고, 여기서는 저장·알람·방송·자리·D1 기록만 한다.
import { DurableObject } from 'cloudflare:workers';
import { addSample, createSync, isReliable, toServerTime } from '../public/shared/clock-sync.js';
import { createMetrics, observeLink, observeOutcome, observePress, report, toStored } from '../public/shared/metrics.js';
import { apply, createMatch, nextAlarm, tick, view } from '../public/shared/match.js';
import { WT_2026_06, validatePreset } from '../public/shared/preset.js';
import { parseClientMessage, viewFor } from '../public/shared/protocol.js';
import { tallyRound } from '../public/shared/tally.js';
import { isRunning } from '../public/shared/timer.js';
import { advanceAfter } from './lib/advance.js';
import { bracketAround } from './lib/bracket-board.js';
import { boardList, boardsKey, flipBoard } from './lib/boards.js';
import { requeueCourts } from './lib/court-calls.js';
import { findDevice, hashToken } from './lib/devices.js';
import { HttpError, fail } from './lib/http.js';
import { addExtraMatch, operatorEditMatch } from './lib/matches.js';
import { verifyJoin } from './routes/join.js';
import { claimSeat, connectedJudges, freeSeat, markConnected, markDisconnected, releaseDevice, seatLimit, seatOf } from './lib/seats.js';

const ROOM_KEY = 'room';
const RECENT_IDS = 500;           // 중복 확인에 남기는 최근 명령·누름 id 수(S-03)
const QUEUE_LIMIT = 20;           // 운영자에게 보이는 다음 경기 수(F-50)
const MAX_EVENTS = 3_000;         // 한 경기의 이벤트 상한 — 저장 값이 한없이 커지지 않게
const STALE_MS = 3_000;           // 하트비트가 이만큼 없으면 끊김(S-20)
const HELLO_TIMEOUT_MS = 5_000;   // 연결만 열고 hello 를 보내지 않는 소켓을 닫는다
const RESULT_RETRY_MS = 5_000;    // 결과 D1 기록을 다시 시도하는 간격
const BUCKET = Object.freeze({ size: 20, perSecond: 10 }); // 기기별 쓰기 메시지 빈도 제한
const RATE_LIMITED_TYPES = new Set(['press', 'test-press', 'claim', 'cmd']);
const CLOSE_REPLACED = 4000;      // 같은 기기가 새 창에서 들어옴(F-13)
const CLOSE_REISSUED = 4001;      // PIN·전광판 키 재발급, 대회 종료·삭제(C-62)
const CLOSE_UNAUTHORIZED = 4003;
const DEVICE_KEY_CHARS = 16;

const emptyRoom = () => ({
  courtId: null, tournamentId: null, court: null, match: null, meta: null, queue: [], seq: 0, seats: {}, recentIds: [], resultSynced: true,
  boards: {}, boardsSeen: '',   // 전광판별 방향(F-26)과 운영자에게 마지막으로 알린 전광판 목록
  oneDevice: false,             // 노트북 한 대 운영(F-67) — 켜 있으면 불러오는 경기를 기록원 직접 입력으로 시작한다
});
const send = (ws, message) => { try { ws.send(JSON.stringify(message)); } catch { /* 이미 닫힌 소켓 */ } };
const errorOf = (code, message) => ({ error: { code, message } });
const SERVER_ERROR = errorOf('server_error', '일시적인 오류가 발생했습니다. 다시 보내 주십시오.');

/** 부심 입력을 받는 구간(J-07, F-41) — 시계가 가는 동안과 멈춘 직후 유예. until 은 유예가 끝나는 서버 시각. */
function inputWindow(match, now) {
  const closed = { open: false, until: null };
  if (!match || match.settings.solo || (match.phase !== 'round' && match.phase !== 'round-end')) return closed;
  const last = match.runs[match.runs.length - 1];
  if (!last) return closed;
  if (last.end === null) return { open: true, until: null };
  const until = last.end + match.preset.windowMs;
  return now <= until ? { open: true, until } : closed;
}

/** 기기별 빈도 제한(토큰 버킷). 새 버킷과 통과 여부를 돌려준다. */
function takeToken(bucket, now) {
  const b = bucket ?? { tokens: BUCKET.size, at: now };
  const tokens = Math.min(BUCKET.size, b.tokens + ((now - b.at) / 1_000) * BUCKET.perSecond);
  return tokens >= 1 ? { ok: true, bucket: { tokens: tokens - 1, at: now } } : { ok: false, bucket: { tokens, at: now } };
}

export class CourtRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = emptyRoom();
    this.chain = Promise.resolve();
    ctx.blockConcurrencyWhile(async () => {
      this.room = { ...emptyRoom(), ...((await ctx.storage.get(ROOM_KEY)) ?? {}) };
    });
  }

  /** 상태를 바꾸는 처리를 하나씩 줄 세운다 — D1 을 기다리는 동안 다른 메시지가 끼어들지 않게. */
  serial(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  // ── 연결 ──────────────────────────────────────────────────────────

  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/kick') return this.serial(() => this.kick(searchParams.get('boards') === '1'));
    if (pathname === '/wipe') return this.serial(() => this.wipe());
    if (pathname === '/join') return this.serial(() => this.join(request));
    if (pathname === '/queue') return this.serial(() => this.requeue());
    if (pathname === '/summary') return this.summary();
    if (request.headers.get('upgrade') !== 'websocket') return new Response(null, { status: 426 });
    await this.serial(() => this.bindCourt(request));
    const [client, server] = Object.values(new WebSocketPair());
    const board = request.headers.get('x-board') === '1';
    const now = Date.now();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(board ? { authed: true, role: 'board', lastSeen: now } : { authed: false, openedAt: now });
    if (board) this.welcome(server, server.deserializeAttachment(), now);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** 처음 붙을 때 코트·대회 id 를 기억하고, 대기 목록·코트 이름을 읽는다(전광판·부심이 운영자보다 먼저 붙어도 보이게). */
  async bindCourt(request) {
    const presetsKnown = (this.room.presets ?? []).every((p) => Number.isInteger(p.judges));   // 부심 수(C-161)가 없는 옛 저장 상태면 다시 읽는다
    if (this.room.courtId && this.room.court && presetsKnown) return;
    if (!this.room.courtId) {
      this.room = { ...this.room, courtId: request.headers.get('x-court-id'), tournamentId: request.headers.get('x-tournament-id') };
    }
    await this.refreshQueue();
    await this.save();
  }

  /** PIN 재발급·대회 종료(C-62) — 운영자·부심 연결을 끊고 자리를 비운다. 전광판 키 재발급이면 전광판도. */
  async kick(boards) {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      // 기록원 권한 전광판(F-67)은 기록원 토큰으로 붙었으므로 PIN 과 함께 끊는다. 재발급은 늘 PIN 을 바꾸고(전광판 링크는 선택), 대회 종료도 여기로 온다
      if (boards || att?.role !== 'board' || att.via === 'operator') ws.close(CLOSE_REISSUED, 'reissued');
    }
    this.room = { ...this.room, seats: {} };
    await this.save();
    return new Response(null, { status: 204 });
  }

  /** 참여 확인(F-15) — 이 코트의 참여를 하나씩 처리해 잠금 계산이 동시 요청에 흔들리지 않게 한다. */
  async join(request) {
    try {
      return await verifyJoin(this.env, await request.json(), Date.now());
    } catch (err) {
      console.error('join_error', err instanceof Error ? err.name : 'unknown');
      return fail('server_error');
    }
  }

  /** 관리자가 경기 목록을 바꿨다(F-50) — 대기 목록을 다시 읽어 알린다. 아직 아무도 붙지 않은 코트면 할 일이 없다. */
  async requeue() {
    if (this.room.courtId) {
      await this.refreshQueue();
      await this.publish([], Date.now());
    }
    return new Response(null, { status: 204 });
  }

  /** 대회 현황(F-06, C-63) — 지금 경기·단계·연결된 기기 수·부심 자리 연결. 읽기만 한다. */
  summary() {
    const devices = this.ctx.getWebSockets().reduce((counts, ws) => {
      const att = ws.deserializeAttachment();
      return att?.authed && att.role in counts ? { ...counts, [att.role]: counts[att.role] + 1 } : counts;
    }, { operator: 0, judge: 0, board: 0 });
    const { match, meta, seats } = this.room;
    const seatsShown = Object.fromEntries(Object.entries(seats).map(([seat, s]) => [seat, { connected: s.connected }]));
    return Response.json({
      live: match && meta ? { id: meta.id, number: meta.number } : null, phase: match?.phase ?? 'idle', devices, seats: seatsShown,
    });
  }

  /** 대회 삭제(D14) — 모든 연결을 끊고 저장소(선수 이름 포함)를 비운다. */
  async wipe() {
    for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE_REISSUED, 'deleted');
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.room = emptyRoom();
    return new Response(null, { status: 204 });
  }

  webSocketMessage(ws, raw) {
    const arrivedAt = Date.now();   // 줄 서기 전 — ack 의 took 에 대기 시간도 넣는다(N-22)
    return this.serial(async () => {
      try {
        await this.handle(ws, raw, Date.now(), arrivedAt);
      } catch (err) {
        console.error('court_room_error', err instanceof Error ? err.name : 'unknown'); // 입력값·이름은 남기지 않는다(N-41)
        send(ws, { type: 'error', code: 'server_error' });
      }
    });
  }

  async handle(ws, raw, now, arrivedAt = now) {
    const att = ws.deserializeAttachment() ?? { authed: false };
    if (typeof raw !== 'string') return send(ws, { type: 'error', code: 'invalid' });
    if (!att.authed) return this.hello(ws, raw, now);
    const parsed = parseClientMessage(raw, att.role);
    if (!parsed.ok) return send(ws, { type: 'error', code: parsed.code });
    const limited = RATE_LIMITED_TYPES.has(parsed.msg.type) ? takeToken(att.bucket, now) : { ok: true, bucket: att.bucket };
    const seen = { ...att, lastSeen: now, bucket: limited.bucket };
    ws.serializeAttachment(seen);
    // 번호를 싣는다 — 기록원 화면은 그 명령의 기다림만 풀고(C-160), 부심 패드는 그 누름의 실패로 알린다
    if (!limited.ok) return send(ws, { type: 'error', code: 'rate_limited', ...(parsed.msg.id ? { id: parsed.msg.id } : {}) });
    await this.revive(seen.device, now);
    return this[HANDLERS[parsed.msg.type]](ws, seen, parsed.msg, now, arrivedAt);
  }

  /** 끊김으로 표시된 자리의 기기가 다시 말을 걸면 연결됨으로 되돌린다. */
  async revive(device, now) {
    const seat = device ? seatOf(this.room.seats, device) : null;
    if (seat === null || this.room.seats[seat].connected) return;
    this.room = { ...this.room, seats: markConnected(this.room.seats, device, now), metrics: this.linkMetrics(this.room.metrics, seat, true, now) };
    await this.publish([], now);
  }

  /** 자리 연결 변화를 이 경기의 측정에 더한다 — 불러온 경기가 있을 때만(F-74). */
  linkMetrics(metrics, seat, connected, now) {
    return this.room.match ? observeLink(metrics ?? createMetrics(), { seat, connected, now }) : metrics;
  }

  /** 운영자 진단 자료(F-64, F-60, J-12) — 자리별 왕복 지연(가장 짧은 표본)·시각 보정 신뢰 여부와 이 경기의 측정 보고. */
  diag() {
    const seats = {};
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      const seat = att?.device ? seatOf(this.room.seats, att.device) : null;
      if (seat === null) continue;
      const rtts = (att.sync?.samples ?? []).map((s) => s.rtt);
      seats[seat] = { rtt: rtts.length ? Math.min(...rtts) : null, reliable: att.sync ? isReliable(att.sync) : false };
    }
    return { seats, match: report(this.room.metrics ?? createMetrics()) };
  }

  webSocketClose(ws) { return this.serial(() => this.sweep(Date.now(), ws)); }

  webSocketError(ws) { return this.serial(() => this.sweep(Date.now(), ws)); }

  /**
   * 끊긴 기기 정리(S-20): 하트비트가 3초 없는 소켓과 닫힌 소켓의 자리를 끊김으로 표시하고,
   * hello 없이 5초가 지난 소켓은 닫는다. 바뀐 것이 있으면 알린다.
   */
  async sweep(now, closing = null) {
    const live = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (!att?.authed && now - (att?.openedAt ?? now) > HELLO_TIMEOUT_MS) ws.close(CLOSE_UNAUTHORIZED, 'no hello');
      if (ws !== closing && att?.device && now - att.lastSeen <= STALE_MS) live.add(att.device);
    }
    const staleSeats = Object.entries(this.room.seats).filter(([, s]) => s.connected && !live.has(s.device));
    const seats = staleSeats.reduce((acc, [, s]) => markDisconnected(acc, s.device, now), this.room.seats);
    const boardsSeen = boardsKey(this.boards(now, closing));
    if (staleSeats.length === 0 && boardsSeen === this.room.boardsSeen) return;
    const metrics = staleSeats.reduce((m, [n]) => this.linkMetrics(m, Number(n), false, now), this.room.metrics);   // 끊김 횟수·시간(F-74)
    this.room = { ...this.room, seats, boardsSeen, metrics };   // 전광판이 끊기거나 소리가 바뀌어도 운영자에게 알린다(C-130)
    await this.publish([], now, closing);
  }

  /** 지금 붙어 있는 전광판 목록(F-66). closing 은 닫히는 중인 소켓 — 목록에서 뺀다. */
  boards(now, closing = null) {
    const attachments = this.ctx.getWebSockets().filter((ws) => ws !== closing).map((ws) => ws.deserializeAttachment());
    return boardList(attachments, this.room.boards, now, STALE_MS);
  }

  /** 전광판이 기기 id·소리 켜짐을 알린다(F-25). 그 전광판의 방향으로 전체 상태를 다시 보내고 운영자 목록을 갱신한다. */
  async onBoard(ws, att, msg, now) {
    const next = { ...att, boardId: msg.id, sound: msg.sound };
    ws.serializeAttachment(next);
    this.welcome(ws, next, now);
    await this.sweep(now);
  }

  /** 전광판 좌우 바꾸기·버저 시험(F-66). 버저는 고른 전광판에만 소리 신호를 보낸다. */
  async boardCommand(command, now, key) {
    if (command.type === 'board-buzz') {
      for (const ws of this.ctx.getWebSockets()) {
        if (ws.deserializeAttachment()?.boardId === command.board) send(ws, { type: 'sound', sound: 'buzzer', test: true });
      }
      return {};
    }
    this.room = { ...this.room, boards: flipBoard(this.room.boards, command.board, command.flipped), recentIds: this.remember(key) };
    this.room = { ...this.room, boardsSeen: boardsKey(this.boards(now)) };
    await this.publish([], now);
    return {};
  }

  /**
   * 기록원 권한으로 연 전광판 창(F-67, K23) — 전광판 역할로만 붙는다(읽기만, 기록원 연결을 밀어내지 않고 자리를 갖지 않는다. 현황의 전광판 수에는 든다).
   * 기록원은 전광판보다 많은 것을 보므로 새로 드러나는 정보는 없다. PIN 을 재발급하면 kick 이 함께 끊는다.
   */
  laptopBoard(ws, now) {
    const att = { authed: true, role: 'board', via: 'operator', lastSeen: now };
    ws.serializeAttachment(att);
    this.welcome(ws, att, now);
  }

  /** 첫 메시지는 hello + 기기 토큰이어야 한다. 이 코트의 기기가 아니면 끊는다. */
  async hello(ws, raw, now) {
    const parsed = parseClientMessage(raw, 'judge');
    const device = parsed.ok && parsed.msg.type === 'hello' ? await findDevice(this.env.DB, parsed.msg.token, now) : null;
    const asBoard = parsed.ok && parsed.msg.as === 'board';
    if (!device || device.courtId !== this.room.courtId || (asBoard && device.role !== 'operator')) {
      send(ws, { type: 'error', code: 'unauthorized' });
      return ws.close(CLOSE_UNAUTHORIZED, 'unauthorized');
    }
    if (asBoard) return this.laptopBoard(ws, now);
    const key = (await hashToken(parsed.msg.token)).slice(0, DEVICE_KEY_CHARS);
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && other.deserializeAttachment()?.device === key) {
        send(other, { type: 'notify', reason: 'replaced' }); // 같은 기기의 나중 창이 자리를 갖는다(F-13)
        other.serializeAttachment({ ...other.deserializeAttachment(), device: null });
        other.close(CLOSE_REPLACED, 'replaced');
      }
    }
    const att = { authed: true, role: device.role, device: key, sync: createSync(), lastSeen: now, pingAt: now };
    ws.serializeAttachment(att);
    if (seatOf(this.room.seats, key) !== null) this.room = { ...this.room, seats: markConnected(this.room.seats, key, now) };
    if (device.role === 'operator') await this.refreshQueue();
    this.welcome(ws, att, now);
    await this.publish([], now);
  }

  // ── 메시지 처리 ───────────────────────────────────────────────────

  async onBeat(ws, att, msg, now) {
    ws.serializeAttachment({ ...att, pingAt: now });
    send(ws, { type: 'ping', t0: now });
    await this.sweep(now);
  }

  /** 서버가 보낸 핑에 대한 답만 시각 보정 표본으로 쓴다(J-12). 전광판은 화면 쪽에서만 보정한다. */
  async onPong(ws, att, msg, now) {
    if (!att.sync || msg.t0 !== att.pingAt) return;
    ws.serializeAttachment({ ...att, sync: addSample(att.sync, { serverSent: msg.t0, clientAt: msg.clientAt, serverReceived: now }) });
  }

  async onResync(ws, att, msg, now) { this.welcome(ws, att, now); }

  async onHelloAgain(ws) { send(ws, { type: 'error', code: 'invalid' }); }

  async onClaim(ws, att, msg, now) {
    await this.sweep(now);
    if (msg.seat > this.seatLimit()) return send(ws, { type: 'error', code: 'seat_unused' });   // 부심 수 밖의 자리(C-161)
    const r = claimSeat(this.room.seats, msg.seat, att.device, now);
    if (!r.ok) return send(ws, { type: 'error', code: r.reason, ...(r.waitMs === undefined ? {} : { waitMs: r.waitMs }) });
    this.room = { ...this.room, seats: r.seats };
    send(ws, { type: 'seat', seat: msg.seat });
    await this.publish([], now);
  }

  async onPress(ws, att, msg, now, arrivedAt = now) {
    const seat = seatOf(this.room.seats, att.device);
    const key = `${att.device}:${msg.id}`;
    if (seat === null) return send(ws, { type: 'ack', id: msg.id, ok: false, error: { code: 'no_seat' } });
    if (this.seen(key)) return send(ws, { type: 'ack', id: msg.id, ok: true, duplicate: true });
    const { at } = toServerTime(att.sync, msg.clientAt, now); // 믿을 수 없는 기기는 받은 시각(J-12)
    const command = { type: 'press', id: msg.id, seat, color: msg.color, button: msg.button, pressedAt: at, receivedAt: now };
    this.toOperators({ type: 'pressed', seat, color: msg.color, button: msg.button, at: now }); // 자리 표시등(F-60, C-114)
    const r = await this.applyCommand(command, now, key);
    send(ws, ackOf(msg.id, r, arrivedAt, this.room.seq)); // 전송 확인(F-42)
  }

  /** 부심이 [이 기기에서 나가기]로 나간다(C-164) — 그 기기는 토큰을 지워 돌아오지 않으므로 자리를 10초 지키지 않고 바로 비운다. */
  async onLeave(ws, att, msg, now) {
    const seated = seatOf(this.room.seats, att.device) !== null;
    if (seated) this.room = { ...this.room, seats: releaseDevice(this.room.seats, att.device) };
    send(ws, { type: 'left' });
    if (seated) await this.publish([], now);
  }

  /** 시험 입력(F-16) — 경기 상태를 거치지 않고 운영자 콘솔에만 보인다(C-117). */
  async onTestPress(ws, att, msg, now) {
    const seat = seatOf(this.room.seats, att.device);
    this.toOperators({ type: 'test', seat, button: msg.button, at: now });
    send(ws, { type: 'ack', id: msg.id, ok: true, test: true });
  }

  /** 운영자 콘솔에만 보내는 알림(시험 입력, 자리 표시등). 부심·전광판에는 가지 않는다(D8). */
  toOperators(message) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()?.role === 'operator') send(ws, message);
    }
  }

  async onCmd(ws, att, msg, now, arrivedAt = now) {
    const key = `op:${msg.id}`;
    if (this.seen(key)) return send(ws, { type: 'ack', id: msg.id, ok: true, duplicate: true });
    let r;
    try {
      r = await this.runCommand(msg.command, now, key);
    } catch (err) {
      console.error('court_command_error', err instanceof Error ? err.name : 'unknown');
      r = SERVER_ERROR; // id 를 기억하지 않았으므로 다시 보내면 다시 처리된다
    }
    send(ws, ackOf(msg.id, r, arrivedAt, this.room.seq));
  }

  runCommand(command, now, key) {
    if (command.type === 'load') return this.load(command.matchId, now, key);
    if (command.type === 'free-seat') return this.freeSeatCommand(command.seat, now, key);
    if (command.type === 'board-flip' || command.type === 'board-buzz') return this.boardCommand(command, now, key);
    if (command.type === 'edit-match' || command.type === 'extra-match') return this.matchInfoCommand(command, now, key);
    if (command.type === 'one-device') return this.oneDeviceCommand(command.on, now, key);
    if (command.type === 'board-bracket') return this.bracketCommand(command.on, now, key);
    return this.applyCommand(command, now, key);
  }

  /** 노트북 한 대 운영 켜고 끄기(F-67). 이미 불러온 경기의 직접 입력은 화면이 따로 settings 로 바꾼다(시계가 멈춘 동안만). */
  async oneDeviceCommand(on, now, key) {
    this.room = { ...this.room, oneDevice: on, recentIds: this.remember(key) };
    await this.publish([], now);
    return {};
  }

  /** 전광판 대진표 보이기 켜고 끄기(F-09, C-146). */
  async bracketCommand(on, now, key) {
    this.room = { ...this.room, bracketShow: on, recentIds: this.remember(key) };
    await this.publish([], now);
    return {};
  }

  /** 새로 준비하는 경기의 설정 — 노트북 한 대 운영 중이면 기록원 직접 입력(F-67). */
  newMatch(row) {
    return createMatch({ id: row.id, preset: presetOf(row.rules), settings: this.room.oneDevice ? { solo: true } : {} });
  }

  /**
   * 운영자의 시작 전 경기 정보 고치기·번외 경기(F-50, C-76 — 자기 코트만). 불러온 경기는 손대기 전(준비·이벤트 없음)에만 고치고,
   * 프리셋이 바뀌면 새 규칙으로 다시 준비한다(부심 수·간이 모드 설정도 새 프리셋 값으로 돌아간다).
   */
  async matchInfoCommand(command, now, key) {
    const { type, matchId, ...input } = command;
    const db = this.env.DB;
    const base = { tournamentId: this.room.tournamentId, courtId: this.room.courtId, input, actor: `operator:${this.room.courtId}`, now };
    const current = this.room.match;
    const loaded = type === 'edit-match' && current?.id === matchId;
    if (loaded && !(current.phase === 'ready' && current.events.length === 0)) return errorOf('match_started', '시작한 경기는 고칠 수 없습니다.');
    let changed;
    try {
      changed = type === 'edit-match' ? await operatorEditMatch(db, { ...base, matchId, loaded }) : await addExtraMatch(db, base);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      const code = type === 'edit-match' && err.code === 'conflict' ? 'match_started' : err.code;
      return errorOf(code, err.userMessage ?? '처리하지 못했습니다.');
    }
    // D1 에는 이미 썼다 — 같은 명령 id 를 다시 받아도 번외 경기를 또 만들지 않게 먼저 기억한다
    this.room = { ...this.room, recentIds: this.remember(key) };
    try {
      await this.refreshQueue();
    } catch (err) {
      console.error('queue_refresh_failed', err instanceof Error ? err.name : 'unknown');   // 대기 목록은 다음 갱신 때 맞춰진다
    }
    if (!loaded) {
      await this.publish([], now);
      return {};
    }
    const row = await db.prepare('SELECT m.*, p.rules FROM matches m LEFT JOIN presets p ON p.id = m.preset_id WHERE m.id = ?').bind(matchId).first();
    const match = changed.presetChanged ? this.newMatch(row) : current;
    await this.commit({ match, meta: metaOf(row) }, [], now, null);   // 명령 id 는 위에서 기억했다
    return {};
  }

  seen(key) { return this.room.recentIds.includes(key); }

  remember(key) { return [...this.room.recentIds, key].slice(-RECENT_IDS); }

  async applyCommand(command, now, key) {
    const { match } = this.room;
    if (!match) return errorOf('no_match', '불러온 경기가 없습니다.');
    if (match.events.length >= MAX_EVENTS) return errorOf('too_many_events', '이 경기의 기록이 너무 많습니다.');
    if (command.type === 'start') await this.sweep(now); // 끊긴 부심을 정족수에 세지 않게(S-26)
    const ctx = { connectedJudges: connectedJudges(this.room.seats, match.settings.judges) };
    const r = apply(match, command, now, ctx);
    if (r.error) return { error: r.error };
    await this.commit({ match: r.state }, r.out, now, key, command.type === 'press' ? command : null);
    return {};
  }

  /** 자리 비우기(F-60) — 시계가 멈춘 동안에만. */
  async freeSeatCommand(seat, now, key) {
    if (this.room.match && isRunning(this.room.match.clock)) return errorOf('clock_running', '시계를 멈춘 뒤에 자리를 비울 수 있습니다.');
    this.room = { ...this.room, seats: freeSeat(this.room.seats, seat), recentIds: this.remember(key) };
    await this.publish([], now);
    return {};
  }

  // ── 상태 저장·방송·알람 ───────────────────────────────────────────

  async save() { await this.ctx.storage.put(ROOM_KEY, this.room); }

  /**
   * 순번을 올려 저장하고 모든 기기에 알린다. closing 은 닫히는 중인 소켓 — 런타임에 따라 아직 getWebSockets() 에 남아 있어,
   * 그 소켓에는 보내지 않고 전광판 목록에서도 뺀다.
   */
  async publish(out, now, closing = null) {
    this.room = { ...this.room, seq: this.room.seq + 1 };
    await this.save();
    this.broadcast(out, now, closing);
  }

  /** 상태를 바꾸고 저장·알람·방송한 뒤, 경기 결과를 D1 에 맞춘다(실패하면 알람으로 다시). */
  /** pressed — 이 변경을 낸 부심 누름(있으면). 누름·이벤트·알림을 이 경기의 측정에 더한다(F-74). */
  async commit(changes, out, now, key, pressed = null) {
    const finalNow = changes.match.phase === 'final';
    const synced = this.room.resultSynced && (this.room.match?.phase === 'final') === finalNow;
    const recentIds = key ? this.remember(key) : this.room.recentIds;
    const base = changes.metrics ?? this.room.metrics ?? createMetrics();
    const metrics = observeOutcome(pressed ? observePress(base, pressed) : base, { out, pressedAt: pressed?.pressedAt, now });
    this.room = { ...this.room, ...changes, metrics, recentIds, resultSynced: synced };
    await this.publish(out, now);
    await this.scheduleAlarm(now);
    await this.syncResult(now);
  }

  async scheduleAlarm(now) {
    const { match, resultSynced } = this.room;
    const times = [match ? nextAlarm(match) : null, resultSynced ? null : now + RESULT_RETRY_MS].filter((t) => t !== null);
    if (times.length === 0) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(Math.min(...times), now));
  }

  alarm() {
    return this.serial(async () => {
      const now = Date.now();
      const { match } = this.room;
      if (match && match.phase !== 'final' && nextAlarm(match) !== null && nextAlarm(match) <= now) {
        const r = tick(match, now);
        await this.commit({ match: r.state }, r.out, now, null);
        return;
      }
      await this.syncResult(now);
      await this.scheduleAlarm(now);
    });
  }

  /** 경기 결과를 D1 에 맞춘다 — 끝난 경기는 기록하고, 확정을 되돌린 경기는 지운다. 멱등. */
  async syncResult(now) {
    const { match, resultSynced } = this.room;
    if (resultSynced || !match) return;
    try {
      if (match.phase === 'final') await this.persistResult(match, now);
      else await this.revertResult(match, now);
      this.room = { ...this.room, resultSynced: true };
      await this.save();
    } catch (err) {
      console.error('result_sync_failed', err instanceof Error ? err.name : 'unknown');
      await this.scheduleAlarm(now);
    }
  }

  /** 부심이 고를 수 있는 자리 수(F-14, C-161) — 불러온 경기의 부심 수, 없으면 다음 경기 규칙의 부심 수. */
  seatLimit() {
    const { match, queue, presets } = this.room;
    return seatLimit({ match, next: queue[0] ?? null, presets: presets ?? [] });
  }

  viewOf(att, now, cache = new Map()) {
    const { match, meta, seats, queue, court } = this.room;
    if (!cache.has('view')) cache.set('view', match ? view(match, now) : null);
    if (!cache.has('seatLimit')) cache.set('seatLimit', this.seatLimit());
    const seatsShown = Object.fromEntries(Object.entries(seats).map(([seat, s]) => [seat, { connected: s.connected, since: s.since }]));
    if (att.role === 'operator' && !cache.has('boards')) cache.set('boards', this.boards(now));
    if (att.role === 'operator' && !cache.has('diag')) cache.set('diag', this.diag());
    return viewFor(att.role, cache.get('view'), {
      meta, court: court ?? null, next: queue[0] ?? null,
      seat: att.device ? seatOf(seats, att.device) : null, input: inputWindow(match, now), seats: seatsShown, queue,
      boards: cache.get('boards'), flipped: this.room.boards[att.boardId]?.flipped === true, presets: this.room.presets ?? [], diag: cache.get('diag'),
      oneDevice: this.room.oneDevice === true, bracket: this.room.bracket ?? null, bracketShow: this.room.bracketShow !== false,
      seatLimit: cache.get('seatLimit'),
    });
  }

  /** 전체 상태(S-22). 운영자에게는 경기 이벤트 전체도 — 다시 붙어도 이벤트 목록·정정 대상을 잃지 않게(F-55). 그 뒤로는 patch.events 로 더한다. */
  welcome(ws, att, now) {
    const message = { type: 'welcome', seq: this.room.seq, role: att.role, at: now, view: this.viewOf(att, now) };
    send(ws, att.role === 'operator' ? { ...message, events: this.room.match?.events ?? [] } : message);
    if (att.role !== 'board') send(ws, { type: 'ping', t0: att.pingAt ?? now });
  }

  /** 역할별 보기를 모든 기기에 보낸다. 운영자는 새 이벤트(F-55), 전광판은 소리(F-25), 부심은 자기 알림만. */
  broadcast(out, now, closing = null) {
    const events = out.filter((o) => o.type === 'event').map((o) => o.event);
    const sounds = out.filter((o) => o.type === 'sound').map((o) => o.sound);
    const notices = out.filter((o) => o.type === 'notify');
    const cache = new Map([['boards', this.boards(now, closing)]]);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === closing) continue;
      const att = ws.deserializeAttachment();
      if (!att?.authed) continue;
      const patch = { type: 'patch', seq: this.room.seq, at: now, view: this.viewOf(att, now, cache) };
      if (att.role === 'operator' && events.length > 0) patch.events = events;
      if (att.role === 'board' && sounds.length > 0) patch.sounds = sounds;
      send(ws, patch);
      const seat = att.role === 'judge' ? seatOf(this.room.seats, att.device) : null;
      for (const n of notices) if (n.seat === seat) send(ws, { type: 'notify', reason: n.reason, pressId: n.pressId });
    }
  }

  // ── 경기 불러오기·결과 기록(D1) ───────────────────────────────────

  /** 대기 목록(F-50)과 코트·대회 이름(화면 머리 — F-20, F-24)을 D1 에서 다시 읽는다. */
  async refreshQueue() {
    const [rows, court, presets] = await this.env.DB.batch([
      this.env.DB.prepare(
        `SELECT id, number, division, chung_name, chung_team, hong_name, hong_team, extra, preset_id FROM matches
         WHERE tournament_id = ? AND court_id = ? AND status = 'pending' ORDER BY position, rowid LIMIT ?`,
      ).bind(this.room.tournamentId, this.room.courtId, QUEUE_LIMIT),
      this.env.DB.prepare('SELECT c.name, t.name AS tournament FROM courts c JOIN tournaments t ON t.id = c.tournament_id WHERE c.id = ?')
        .bind(this.room.courtId),
      // 운영자가 경기 정보를 고칠 때 고를 프리셋(F-50) — 이름과 [사용](C-151). 끈 규칙은 화면이 고르지 못하게 하되, 고치는 경기의 지금 규칙이면 보인다.
      // 부심 수는 경기 전 부심이 고를 수 있는 자리 수(C-161)에 쓴다
      this.env.DB.prepare('SELECT id, name, in_use, is_default, rules FROM presets WHERE tournament_id = ? ORDER BY is_default DESC, builtin IS NULL, name')
        .bind(this.room.tournamentId),
    ]);
    const info = court.results[0];
    const queue = rows.results.map(metaOf);
    // 전광판 대진표(C-146) — 다음 경기가 속한 대진, 대진이 아니면 지금(방금 끝난) 경기의 대진
    const bracket = await bracketAround(this.env.DB, { tournamentId: this.room.tournamentId, candidates: [queue[0]?.id, this.room.match?.id] });
    this.room = {
      ...this.room, queue, court: info ? { name: info.name, tournament: info.tournament } : null,
      presets: presets.results.map((p) => ({ id: p.id, name: p.name, inUse: p.in_use !== 0 || p.is_default === 1, judges: presetOf(p.rules).judges })), bracket,
    };
  }

  /** 경기 불러오기(F-50). 이 코트(또는 코트가 정해지지 않은) 경기만. 한 경기는 한 코트에서만(F-04, C-118). */
  async load(matchId, now, key) {
    const current = this.room.match;
    const untouched = current && current.phase === 'ready' && current.events.length === 0;
    if (current && current.phase !== 'final' && !untouched) return errorOf('match_in_progress', '진행 중인 경기를 먼저 끝내야 합니다.');
    if (current && !this.room.resultSynced) return errorOf('result_pending', '앞 경기 결과를 기록하는 중입니다. 잠시 뒤 다시 시도하세요.');
    const row = await this.env.DB.prepare(
      `SELECT m.*, p.rules FROM matches m LEFT JOIN presets p ON p.id = m.preset_id
       WHERE m.id = ? AND m.tournament_id = ? AND (m.court_id = ? OR m.court_id IS NULL)`,
    ).bind(matchId, this.room.tournamentId, this.room.courtId).first();
    if (!row) return errorOf('not_found', '이 코트의 경기를 찾을 수 없습니다.');
    const claimed = await this.env.DB.prepare(
      `UPDATE matches SET status = 'live', court_id = ?, started_at = ?
       WHERE id = ? AND (status = 'pending' OR (status = 'live' AND court_id = ?))`,
    ).bind(this.room.courtId, now, matchId, this.room.courtId).run();
    if (claimed.meta.changes !== 1) return errorOf('match_busy', '다른 코트에서 진행 중이거나 끝난 경기입니다.');
    if (untouched && current.id !== matchId) {
      await this.env.DB.prepare(`UPDATE matches SET status = 'pending', started_at = NULL WHERE id = ? AND status = 'live'`).bind(current.id).run();
    }
    await this.refreshQueue();
    // 대진표(C-146) — 대기 목록을 읽을 때는 아직 이 경기가 '지금 경기'가 아니므로, 불러오는 경기를 후보로 다시 정한다
    const bracket = await bracketAround(this.env.DB, { tournamentId: this.room.tournamentId, candidates: [this.room.queue[0]?.id, row.id] });
    this.room = { ...this.room, bracket };
    const match = this.newMatch(row);
    await this.commit({ match, meta: metaOf(row), metrics: createMetrics() }, [], now, key);   // 측정은 경기마다 새로
    return {};
  }

  /** 결과·이벤트를 한 batch(트랜잭션)로 쓴다 — 중간에 실패해도 반쯤 쓴 상태가 남지 않는다. */
  async persistResult(match, now) {
    const db = this.env.DB;
    await db.batch([
      db.prepare(`UPDATE matches SET status = 'done', result = ?, ended_at = ?, metrics = ? WHERE id = ?`)
        .bind(JSON.stringify(resultOf(match)), now, JSON.stringify(toStored(this.room.metrics ?? createMetrics())), match.id),
      db.prepare('DELETE FROM match_events WHERE match_id = ?').bind(match.id),
      ...match.events.map((e, i) => db.prepare('INSERT INTO match_events (match_id, seq, event) VALUES (?, ?, ?)').bind(match.id, i + 1, JSON.stringify(e))),
    ]);
    await this.advance(match, now);
  }

  /** 경기 확정을 되돌리면(F-58) 기록도 되돌리고, 다음 경기 칸도 비운다(F-09). */
  async revertResult(match, now) {
    await this.env.DB.batch([
      this.env.DB.prepare(`UPDATE matches SET status = 'live', result = NULL, ended_at = NULL WHERE id = ?`).bind(match.id),
      this.env.DB.prepare('DELETE FROM match_events WHERE match_id = ?').bind(match.id),
    ]);
    await this.advance(match, now);
  }

  /**
   * 승자 자동 진출(F-09, C-138) — D1 에 쓴 결과대로 다음 경기 칸을 채우거나 비우고 대기 목록을 다시 읽는다. 다른 코트의 경기가 바뀌었으면
   * 그 코트에도 알린다(자기 코트는 빼고 — 자기에게 요청하면 serial 줄에서 기다리다 멈춘다). 멱등 — 실패하면 syncResult 가 다시 한다.
   */
  async advance(match, now) {
    const courtIds = await advanceAfter(this.env.DB, { tournamentId: this.room.tournamentId, matchId: match.id, now });
    await this.refreshQueue();
    await requeueCourts(this.env, courtIds.filter((id) => id !== this.room.courtId));
  }
}

const HANDLERS = Object.freeze({
  hello: 'onHelloAgain', beat: 'onBeat', pong: 'onPong', resync: 'onResync',
  claim: 'onClaim', leave: 'onLeave', press: 'onPress', 'test-press': 'onTestPress', cmd: 'onCmd', board: 'onBoard',
});

/** 처리 결과의 ack — 서버가 받아(줄 서기 전) 판정·방송까지 걸린 시간(took, ms — N-22)을 싣는다. workerd 의 시각은 I/O 사이에만
 * 흐르므로 CPU 시간은 빠지고 저장·대기 시간만 잡힌다 — 부하 시험은 참고 값으로만 쓴다.
 * seq 는 이 처리를 반영한 상태의 순번 — 방송(patch)은 ack 보다 먼저 가므로, 화면은 받은 상태가 이 순번에 닿았는지로 판단한다(C-160). */
function ackOf(id, r, arrivedAt, seq) {
  return { type: 'ack', id, ok: !r.error, ...(r.error ? { error: r.error } : {}), took: Date.now() - arrivedAt, seq };
}

function metaOf(row) {
  return {
    id: row.id, number: row.number, division: row.division,
    chung: { name: row.chung_name, team: row.chung_team }, hong: { name: row.hong_name, team: row.hong_team },
    extra: row.extra === 1,   // 번외 경기(F-50)
    presetId: row.preset_id ?? null,
  };
}

/** 경기에 적용할 규칙 — 저장된 프리셋이 검사를 통과하지 못하면 WT 2026-06 기본값(경기가 멈추지 않게). */
function presetOf(rules) {
  if (!rules) return WT_2026_06;
  try {
    const checked = validatePreset(JSON.parse(rules));
    return checked.ok ? checked.value : WT_2026_06;
  } catch {
    return WT_2026_06;
  }
}

/** 경기 기록(F-70) — 결과, 라운드별 점수·감점·승자·사유, 적용된 규칙값, 부심 수·정족수·간이 모드. */
function resultOf(match) {
  const rounds = Array.from({ length: match.round }, (_, i) => {
    const round = i + 1;
    const t = tallyRound(match.events, round, match.preset);
    const confirmed = match.rounds.find((r) => r.round === round);
    return {
      round, winner: confirmed?.winner ?? null, reason: confirmed?.reason ?? null,
      chung: { score: t.chung.score, penalties: t.chung.penalties }, hong: { score: t.hong.score, penalties: t.hong.penalties },
    };
  });
  return { ...match.result, rounds, preset: match.preset, settings: match.settings };
}
