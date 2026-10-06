// D1 오류 판별. D1 은 오류를 메시지 문자열로만 알려 준다("D1_ERROR: UNIQUE constraint failed: courts.code: SQLITE_CONSTRAINT").

/** 고유 제약(UNIQUE·PRIMARY KEY)에 걸린 오류인지. 이름 중복은 409, 무작위 코드 충돌은 다시 만들기에 쓴다. */
export const isUniqueViolation = (err) => /UNIQUE constraint failed/.test(String(err?.message ?? ''));
