-- 규칙의 [사용] 켜고 끄기(PRD F-02, C-151 — 2026-12-02 사용자 요청: 규칙 탭에서 사용하기로 한 규칙만 경기 목록 양식·화면에서 고른다).
-- 이미 있는 규칙은 모두 사용으로 둔다. 기본 규칙(is_default)은 늘 사용이다(끄기를 서버가 막는다).
ALTER TABLE presets ADD COLUMN in_use INTEGER NOT NULL DEFAULT 1 CHECK (in_use IN (0, 1));
