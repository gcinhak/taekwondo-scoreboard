// 운영자 콘솔의 전광판 목록·경고(PRD F-25, F-66, C-70, C-130). 순수 모듈 — 운영자 콘솔과 전광판이 쓴다.

/** 전광판 이름 — 기기 id 의 끝 4자. 전광판의 '시작' 화면과 버저 시험 때 같은 이름이 보인다. */
const shortId = (id) => String(id).slice(-4);
export const boardName = (id) => `전광판 ${shortId(id)}`;

/**
 * 이번 세션에 본 전광판 목록 — 지금 붙은 것에 사라진 것(끊김)을 더한다. 서버는 소켓이 닫힌 전광판을 목록에서 빼므로(C-130).
 * @param {{id:string, connected:boolean, sound:boolean, flipped:boolean}[]} current 서버가 준 view.boards
 * @param {Record<string, object>} seen 이전에 본 전광판(id → 항목)
 */
export function mergeBoards(current, seen) {
  const now = new Set(current.map((b) => b.id));
  const gone = Object.values(seen).filter((b) => !now.has(b.id)).map((b) => ({ ...b, connected: false, gone: true }));
  return [...current, ...gone].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * 경고음을 정하는 열쇠 — 전광판·종류마다 하나(boardAlerts 와 같은 조건). 묶은 문구는 한 대가 돌아와도 바뀌므로 문구로 비교하지 않는다.
 * @param {{id:string, connected:boolean, sound:boolean}[]} boards
 * @param {boolean} matchLoaded
 */
export function boardAlertKeys(boards, matchLoaded) {
  if (boards.length === 0) return matchLoaded ? ['none'] : [];
  return boards.flatMap((b) => {
    if (!b.connected) return [`down:${b.id}`];
    return b.sound ? [] : [`muted:${b.id}`];
  });
}

/** 이전에 없던 경고 열쇠가 생겼는가 — 그때만 소리로 알린다(경고가 줄어들 때는 울리지 않는다). */
export const hasNewKey = (prev, next) => next.some((key) => !prev.includes(key));

/** 여러 전광판을 한 이름으로 — '전광판 0001·0002'. */
const namesOf = (list) => `전광판 ${list.map((b) => shortId(b.id)).join('·')}`;

/**
 * 전광판 경고 문구 — 끊김, 소리 꺼짐(끊긴 것은 끊김만). 같은 종류는 한 줄로 묶는다.
 * 경기를 불러왔는데 전광판이 하나도 없으면 그것도.
 * @param {{id:string, connected:boolean, sound:boolean}[]} boards mergeBoards 결과
 * @param {boolean} matchLoaded
 */
export function boardAlerts(boards, matchLoaded) {
  if (boards.length === 0) return matchLoaded ? ['연결된 전광판이 없습니다.'] : [];
  const down = boards.filter((b) => !b.connected);
  const muted = boards.filter((b) => b.connected && !b.sound);
  return [
    ...(down.length ? [`${namesOf(down)}의 연결이 끊겼습니다 — 전광판 기기와 네트워크를 확인하세요.`] : []),
    ...(muted.length ? [`${namesOf(muted)}의 소리가 꺼져 있습니다 — 전광판에서 '시작'을 누르세요.`] : []),
  ];
}
