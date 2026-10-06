// 대회 지우기(PRD F-73, D14, C-82)와 매일 정리(크론). 선수 이름은 D1(대회 행에서 연쇄 삭제)과 코트 DO 저장소 두 곳에 있다 — 둘 다 비운다.
// 순서: ① 대회를 닫아 새 참여·연결을 막고 ② 코트 DO 를 비우고(하나라도 실패하면 멈춘다 — 대회는 닫힌 채 남고 다시 지우면 된다)
// ③ D1 대회 행을 지운다. ③ 을 먼저 하면 ② 가 실패했을 때 코트 id 를 잃어 DO 에 이름이 남는다.
import { auditStatement } from './audit.js';
import { wipeCourt } from './court-calls.js';

export const CRON_ACTOR = 'system:cron';
const PIN_ATTEMPT_KEEP_MS = 86_400_000;   // 잠금이 풀리고 하루 지난 PIN 시도 기록은 지운다

/** 대회 하나를 통째로 지운다. 없으면 false. 감사 기록은 대회와 함께 지워지지 않게 대회 id 없이 남긴다. */
export async function deleteTournament(env, { tournamentId, actor, now }) {
  const db = env.DB;
  const closed = await db.prepare('UPDATE tournaments SET closed_at = COALESCE(closed_at, ?) WHERE id = ? RETURNING id')
    .bind(now, tournamentId).first();
  if (!closed) return false;
  const { results: courts } = await db.prepare('SELECT id FROM courts WHERE tournament_id = ?').bind(tournamentId).all();
  await Promise.all(courts.map((c) => wipeCourt(env, c.id)));
  await db.batch([
    db.prepare('DELETE FROM tournaments WHERE id = ?').bind(tournamentId),
    auditStatement(db, { tournamentId: null, actor, action: 'tournament.delete', target: tournamentId, detail: { courts: courts.length }, now }),
  ]);
  return true;
}

/** 매일 정리 — 삭제 기한(D14)이 지난 대회를 지우고(하나가 실패해도 나머지는 지운다), 오래된 PIN 시도 기록을 지운다. */
export async function runCleanup(env, now) {
  const { results } = await env.DB.prepare('SELECT id FROM tournaments WHERE delete_after <= ?').bind(now).all();
  for (const { id } of results) {
    try {
      await deleteTournament(env, { tournamentId: id, actor: CRON_ACTOR, now });
    } catch (err) {
      console.error('cleanup_failed', err instanceof Error ? err.name : 'unknown'); // 대회 id·이름은 남기지 않는다
    }
  }
  const cutoff = now - PIN_ATTEMPT_KEEP_MS;
  await env.DB.prepare('DELETE FROM pin_attempts WHERE locked_until <= ? AND updated_at <= ?').bind(cutoff, cutoff).run();
}
