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
