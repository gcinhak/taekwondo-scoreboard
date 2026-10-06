// 대회 관리에서 코트 Durable Object 부르기. DO 는 바깥에서 직접 닿지 않고 Worker 만 부른다(주소는 DO 안의 경로일 뿐이다).
const stubOf = (env, courtId) => env.COURT.get(env.COURT.idFromName(courtId));

/** 재발급(C-62) — 연결된 운영자·부심을 끊는다. 전광판 키도 바뀌었으면 전광판까지. 실패하면 오류(재발급을 다시 하게). */
export async function kickCourt(env, courtId, boards) {
  const res = await stubOf(env, courtId).fetch(`https://court/kick${boards ? '?boards=1' : ''}`, { method: 'POST' });
  if (!res.ok) throw new Error('kick_failed');
}

/**
 * 경기 목록이 바뀐 코트들에 대기 목록을 다시 읽게 한다(F-50). D1 은 이미 바뀌었으므로 실패해도 요청은 성공으로 두고 남기기만 한다 —
 * 운영자가 다시 연결하거나 경기를 불러오면 어차피 새로 읽는다.
 */
export async function requeueCourts(env, courtIds) {
  const unique = [...new Set(courtIds.filter(Boolean))];
  await Promise.all(unique.map(async (courtId) => {
    try {
      const res = await stubOf(env, courtId).fetch('https://court/queue', { method: 'POST' });
      if (!res.ok) throw new Error('requeue_failed');
    } catch (err) {
      console.error('requeue_failed', err instanceof Error ? err.name : 'unknown'); // 코트 id·이름은 남기지 않는다
    }
  }));
}
