// D1 오류 판별. D1 은 오류를 메시지 문자열로만 알려 준다("D1_ERROR: UNIQUE constraint failed: courts.code: SQLITE_CONSTRAINT").

import { HttpError } from './http.js';

/** 고유 제약(UNIQUE·PRIMARY KEY)에 걸린 오류인지. 이름 중복은 409, 무작위 코드 충돌은 다시 만들기에 쓴다. */
export const isUniqueViolation = (err) => /UNIQUE constraint failed/.test(String(err?.message ?? ''));

/** 문장들을 한 batch 로 실행한다. 고유 제약에 걸리면 409(문구는 부르는 쪽이 정한다). batch 결과를 돌려준다. */
export async function batchUnique(db, statements, conflictMessage) {
  try {
    return await db.batch(statements);
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError('conflict', conflictMessage);
    throw err;
  }
}
