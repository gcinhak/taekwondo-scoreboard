// 감사 기록(PRD §8.6, N-41) — 누가 언제 무엇을 했는지. detail 에는 id·필드 이름·건수만 넣는다(선수 이름·PIN·키 없음).

/**
 * 감사 기록 한 줄을 넣는 문장. 바뀐 내용과 같은 batch 로 묶어 함께 성공·실패하게 한다.
 * @param {D1Database} db
 * @param {{tournamentId:string|null, actor:string, action:string, target?:string, detail?:object, now:number}} entry
 */
export function auditStatement(db, { tournamentId, actor, action, target = null, detail = null, now }) {
  return db.prepare('INSERT INTO audit (id, tournament_id, at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), tournamentId, now, actor, action, target, detail ? JSON.stringify(detail) : null);
}

/**
 * 바로 앞 문장이 행을 바꿨을 때만 넣는 감사 기록 — 조건부 UPDATE·DELETE 와 같은 batch 에 바로 뒤에 둔다.
 * 조건에 걸려 아무것도 바뀌지 않으면 기록도 남지 않고, 감사 INSERT 가 실패하면 변경도 함께 취소된다.
 */
export function auditIfChanged(db, { tournamentId, actor, action, target = null, detail = null, now }) {
  return db.prepare(
    'INSERT INTO audit (id, tournament_id, at, actor, action, target, detail) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1',
  ).bind(crypto.randomUUID(), tournamentId, now, actor, action, target, detail ? JSON.stringify(detail) : null);
}
