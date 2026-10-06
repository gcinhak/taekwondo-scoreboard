// 코트 WebSocket 연결(PRD §7.4). 부심·운영자·전광판 화면이 함께 쓴다. 판단 규칙은 /shared/conn-policy.js(시험됨).
// - 열리면 hello(기기 토큰)를 보내고, 2초마다 beat — 3초 동안 아무것도 못 받으면 스스로 끊김으로 보고 다시 붙는다(S-20).
// - 끊기면 즉시 → 0.5 → 1 → 2 → 5초 간격으로 포기하지 않고 다시 붙고, 네트워크가 돌아오면 바로 붙는다(S-21).
// - 다시 붙으면 전체 상태(welcome)로 맞춘다. 순번이 건너뛰면 resync 를 청한다(S-22, C-56).
// - 서버가 '다른 창에서 열림'(4000)·'재발급·대회 종료'(4001)·'권한 없음'(4003)으로 닫으면 다시 붙지 않는다.
import { HEARTBEAT_MS, STALE_MS, retryDelay, seqAction } from '/shared/conn-policy.js';

export const CLOSE = Object.freeze({ replaced: 4000, reissued: 4001, unauthorized: 4003 });
const FINAL_CODES = new Set(Object.values(CLOSE));
const CHECK_MS = 500;
const CONNECT_TIMEOUT_MS = 4_000;   // 연결 중(CONNECTING)에 이보다 오래 멈추면 버리고 다시 붙는다(응답 없는 공유기 — S-21)

/**
 * 받은 뒤 흐른 시간을 재는 시계 — 기기 시계를 맞추거나(NTP) 사람이 바꿔도 흔들리지 않는다(D11).
 * receivedAt 과 비교하는 곳(시계 표시·입력 창)은 모두 이것을 쓴다.
 */
export const clientNow = () => performance.now();

/**
 * @param {{
 *   path: string,                         // '/ws/court/<코드>' 또는 '/ws/board/<키>'
 *   hello?: () => object|null,            // 열릴 때 보낼 첫 메시지(전광판은 없음)
 *   onView: (view: object, meta: { seq: number, at: number, receivedAt: number, full: boolean, msg: object }) => void,
 *   onMessage?: (msg: object) => void,    // welcome·patch·ping 밖의 메시지(ack·seat·notify·test·error …)
 *   onStatus: (status: 'connecting'|'open'|'down'|'final', detail?: { code?: number }) => void,
 * }} opts
 * @returns {{ send: (msg: object) => boolean, close: () => void }}
 */
export function connect({ path, hello = () => null, onView, onMessage = () => {}, onStatus }) {
  let ws = null;
  let attempt = 0;
  let lastSeq = null;
  let lastHeard = 0;
  let retryTimer = null;
  let stopped = false;

  const url = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`;
  const send = (msg) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };

  let resyncAsked = false;   // 전체 상태를 청했으면 welcome 이 올 때까지 다시 청하지 않는다

  function askResync() {
    if (resyncAsked) return;
    resyncAsked = send({ type: 'resync' });
  }

  function handleView(msg) {
    const full = msg.type === 'welcome';
    const action = full ? 'apply' : seqAction(lastSeq, msg.seq);
    if (action === 'resync') return askResync();
    if (action === 'stale') return undefined;
    if (full) resyncAsked = false;
    lastSeq = msg.seq;
    return onView(msg.view, { seq: msg.seq, at: msg.at, receivedAt: clientNow(), full, msg });
  }

  function handle(msg) {
    lastHeard = clientNow();
    if (msg.type === 'welcome' || msg.type === 'patch') return handleView(msg);
    if (msg.type === 'ping') return send({ type: 'pong', t0: msg.t0, clientAt: Date.now() });
    return onMessage(msg);
  }

  function schedule() {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; open(); }, retryDelay(attempt));
    attempt += 1;
  }

  /** 이 소켓을 버리고 다시 붙을 준비 — 죽은 연결의 닫기 신호를 기다리지 않는다. */
  function drop(socket, code) {
    if (ws !== socket) return;
    ws = null;
    try { socket.close(); } catch { /* 이미 닫힘 */ }
    if (FINAL_CODES.has(code)) {
      stop();
      onStatus('final', { code });
      return;
    }
    onStatus('down', { code });
    schedule();
  }

  let openedAt = 0;
  function open() {
    if (stopped) return;
    onStatus('connecting');
    lastSeq = null;
    resyncAsked = false;
    const socket = new WebSocket(url());
    ws = socket;
    openedAt = clientNow();
    socket.addEventListener('open', () => {
      attempt = 0;
      lastHeard = clientNow();
      const first = hello();
      if (first) send(first);
      onStatus('open');
    });
    socket.addEventListener('message', (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }   // 형식이 틀린 메시지는 버린다
      try {
        handle(msg);
      } catch (err) {
        // 화면 코드 오류 — 조용히 넘기지 않고 남긴 뒤, 낡은 화면이 남지 않게 전체 상태를 다시 청한다
        console.error('screen_update_failed', err instanceof Error ? err.name : 'unknown');
        askResync();
      }
    });
    socket.addEventListener('close', (e) => drop(socket, e.code));
  }

  // 하트비트와 끊김 판단(S-20) — 끊김은 0.5초마다 보고(3초 기준을 늦지 않게), beat 는 2초마다 보낸다.
  let lastBeat = 0;
  const beat = setInterval(() => {
    if (!ws) return;
    const now = clientNow();
    if (ws.readyState === WebSocket.CONNECTING) {
      if (now - openedAt > CONNECT_TIMEOUT_MS) drop(ws);
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) return;
    if (now - lastHeard > STALE_MS) { drop(ws); return; }
    if (now - lastBeat < HEARTBEAT_MS) return;
    lastBeat = now;
    send({ type: 'beat' });
  }, CHECK_MS);

  const onOnline = () => {
    if (stopped) return;
    if (ws?.readyState === WebSocket.OPEN) return;
    if (ws) drop(ws);   // 연결 중에 멈춘 소켓은 버리고 바로 다시
    clearTimeout(retryTimer);
    retryTimer = null;
    attempt = 0;
    open();
  };
  window.addEventListener('online', onOnline);

  /** 다시 붙지 않는다 — 타이머와 리스너도 치운다(다시 참여할 때 쌓이지 않게). */
  function stop() {
    stopped = true;
    clearInterval(beat);
    clearTimeout(retryTimer);
    window.removeEventListener('online', onOnline);
  }

  open();
  return {
    send,
    close() { stop(); ws?.close(1000); },
  };
}
