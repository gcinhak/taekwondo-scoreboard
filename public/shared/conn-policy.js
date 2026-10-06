// 화면 연결 규칙(PRD §7.4). 순수 모듈 — 브라우저 연결 모듈(public/js/conn.js)이 쓰고, 시험은 workerd 에서 한다.

/** 재접속 간격(S-21): 즉시 → 0.5초 → 1초 → 2초 → 그 뒤로는 5초마다, 포기하지 않는다. */
export const RETRY_DELAYS_MS = Object.freeze([0, 500, 1_000, 2_000, 5_000]);
export const HEARTBEAT_MS = 2_000;   // 하트비트 간격(K16)
export const STALE_MS = 3_000;       // 이만큼 아무 메시지가 없으면 스스로 끊김으로 본다(S-20)

/** attempt 번째(0부터) 재접속 전에 기다릴 시간. */
export const retryDelay = (attempt) => RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];

/**
 * 받은 patch 를 어떻게 할지(S-02, S-22). 바로 다음 순번이면 적용, 이미 본 순번이면 버림,
 * 건너뛰었거나 아직 전체 상태가 없으면 전체 상태를 다시 청한다(C-56).
 * @param {number|null} lastSeq 마지막으로 적용한 순번
 * @param {number} seq 받은 순번
 * @returns {'apply'|'stale'|'resync'}
 */
export function seqAction(lastSeq, seq) {
  if (lastSeq === null) return 'resync';
  if (seq <= lastSeq) return 'stale';
  return seq === lastSeq + 1 ? 'apply' : 'resync';
}

export const CONNECT_TIMEOUT_MS = 4_000;   // 연결 중(CONNECTING)에 이보다 오래 멈추면 버리고 다시 붙는다(응답 없는 공유기 — S-21)

/** 서버가 이 코드로 닫으면 다시 붙지 않는다 — 다른 창에서 열림·재발급(대회 종료)·권한 없음. */
export const CLOSE = Object.freeze({ replaced: 4000, reissued: 4001, unauthorized: 4003 });
const FINAL_CODES = new Set(Object.values(CLOSE));

/**
 * 0.5초마다의 하트비트 판단(S-20, S-21). 연결 중에 오래 멈췄거나 열린 뒤 3초 넘게 소식이 없으면 버리고(drop),
 * 마지막 beat 뒤 간격이 지났으면 beat 를 보낸다. 소켓이 없거나 닫히는 중이면 닫힘 처리에 맡긴다.
 * @param {{ socket: 'connecting'|'open'|'closing'|null, now: number, openedAt: number, lastHeard: number, lastBeat: number }} s
 * @returns {'drop'|'beat'|'none'}
 */
export function tickAction({ socket, now, openedAt, lastHeard, lastBeat }) {
  if (socket === 'connecting') return now - openedAt > CONNECT_TIMEOUT_MS ? 'drop' : 'none';
  if (socket !== 'open') return 'none';
  if (now - lastHeard > STALE_MS) return 'drop';
  return now - lastBeat >= HEARTBEAT_MS ? 'beat' : 'none';
}

/** 닫혔을 때 — 최종 코드면 다시 붙지 않고(final), 그 밖이면 다시 붙는다(retry — S-21). */
export const closeAction = (code) => (FINAL_CODES.has(code) ? 'final' : 'retry');
