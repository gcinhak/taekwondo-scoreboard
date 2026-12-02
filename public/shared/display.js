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

const SIDES = Object.freeze([['chung', '청'], ['hong', '홍']]);

/**
 * 선수가 정해지지 않은 경기(F-50, C-167) — 이름이 빈 쪽을 알린다. 기록원이 불러오기 전에 확인하고, 불러온 동안 경고 띠로 보인다.
 * @param {{number:number|string, chung?:{name?:string}, hong?:{name?:string}}|null} match
 * @returns {string} 둘 다 정해졌거나 경기가 없으면 빈 글
 */
export function undecidedNotice(match) {
  if (!match) return '';
  const missing = SIDES.filter(([color]) => !(match[color]?.name ?? '').trim()).map(([, label]) => label);
  if (missing.length === 0) return '';
  return `제${match.number}경기는 ${missing.join('·')} 선수가 아직 정해지지 않았습니다 — 앞 경기 결과를 기다리는 자리일 수 있습니다.`;
}
