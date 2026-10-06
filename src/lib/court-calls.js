// 대회 관리에서 코트 Durable Object 부르기. DO 는 바깥에서 직접 닿지 않고 Worker 만 부른다(주소는 DO 안의 경로일 뿐이다).
const stubOf = (env, courtId) => env.COURT.get(env.COURT.idFromName(courtId));

/**
 * 재발급·대회 종료(C-62) — 연결된 운영자·부심을 끊는다. 전광판 키도 바뀌었으면 전광판까지. 끊었으면 true.
 * 실패해도 던지지 않는다 — D1 은 이미 바뀌었고(이전 토큰은 다시 연결할 수 없다), 재발급이면 새 PIN 을 응답에서 잃으면 안 된다.
 */
export async function kickCourt(env, courtId, boards) {
  try {
    const res = await stubOf(env, courtId).fetch(`https://court/kick${boards ? '?boards=1' : ''}`, { method: 'POST' });
    if (!res.ok) throw new Error('kick_failed');
    return true;
  } catch (err) {
    console.error('kick_failed', err instanceof Error ? err.name : 'unknown'); // 코트 id 는 남기지 않는다
    return false;
  }
}

/** 대회 삭제(D14, C-82) — 연결을 끊고 저장소(선수 이름 포함)를 비운다. 실패하면 오류(D1 을 지우기 전에 멈추게). */
export async function wipeCourt(env, courtId) {
  const res = await stubOf(env, courtId).fetch('https://court/wipe', { method: 'POST' });
  if (!res.ok) throw new Error('wipe_failed');
}

/** 대회 현황(F-06) — 코트의 지금 경기·단계·연결된 기기 수. 닿지 않으면 null(현황 화면은 '알 수 없음'으로 보인다). */
export async function courtSummary(env, courtId) {
  try {
    const res = await stubOf(env, courtId).fetch('https://court/summary');
    if (!res.ok) throw new Error('summary_failed');
    return await res.json();
  } catch (err) {
    console.error('summary_failed', err instanceof Error ? err.name : 'unknown');
    return null;
  }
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
