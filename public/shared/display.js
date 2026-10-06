// 화면 표시 규칙(PRD D11, §7.4). 순수 모듈 — 운영자 콘솔·전광판이 쓴다. 화면은 점수를 계산하지 않고,
// 서버가 보낸 남은 시간에서 받은 뒤 흐른 시간만 빼서 시계를 그린다(서버가 시계의 주인이다 — T-03).

/**
 * 지금 그릴 남은 시간(ms). 값이 없으면 null.
 * @param {{ ms: number|null, running: boolean, receivedAt: number }} clock 서버 값과 받은 기기 시각
 * @param {number} now 기기 시각
 */
export function clockAt({ ms, running, receivedAt }, now) {
  if (ms === null || ms === undefined) return null;
  return running ? Math.max(0, ms - (now - receivedAt)) : ms;
}
