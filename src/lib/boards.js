// 전광판 관리(PRD F-25, F-26, F-66, C-130) — 코트 DO 가 쓰는 순수 함수. 전광판은 기기마다 무작위 id 를 두고(localStorage),
// 그 id 로 청·홍 좌우를 서버에 기억한다 — 새로고침·재시작해도 같은 방향으로 돌아온다(F-27).
export const MAX_BOARDS = 20;   // 기억하는 전광판 방향 수(코트당 — 오래된 것부터 잊는다)

/**
 * 운영자에게 보이는 전광판 목록 — 지금 붙어 있는 전광판 소켓마다 연결(하트비트)·소리·방향. 같은 id 는 하나만.
 * @param {{boardId?:string, sound?:boolean, lastSeen:number, role:string}[]} attachments 소켓 첨부(닫히는 소켓은 빼고 넘긴다)
 * @param {Record<string,{flipped:boolean}>} remembered
 * @param {number} now
 * @param {number} staleMs 이만큼 하트비트가 없으면 끊김
 */
export function boardList(attachments, remembered, now, staleMs) {
  const byId = new Map();
  for (const att of attachments) {
    if (att?.role !== 'board' || !att.boardId) continue;
    const entry = { id: att.boardId, connected: now - att.lastSeen <= staleMs, sound: att.sound === true, flipped: remembered[att.boardId]?.flipped === true };
    const seen = byId.get(entry.id);
    if (!seen || (entry.connected && !seen.connected)) byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** 전광판 하나의 방향을 바꾼 새 기억 표. 표가 넘치면 오래된 것부터 버린다. */
export function flipBoard(remembered, id, flipped) {
  const others = Object.entries(remembered).filter(([key]) => key !== id).slice(-(MAX_BOARDS - 1));
  return { ...Object.fromEntries(others), [id]: { flipped } };
}

/** 목록이 바뀌었는지 보는 열쇠(운영자에게 알릴지 정한다). */
export const boardsKey = (list) => list.map((b) => `${b.id}:${b.connected ? 1 : 0}:${b.sound ? 1 : 0}:${b.flipped ? 1 : 0}`).join('|');
