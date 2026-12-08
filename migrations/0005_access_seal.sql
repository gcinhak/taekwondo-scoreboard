-- 접속 안내지 보관본(PRD F-05, 구현 결정 K25 — 2026-12-08 사용자 결정: 접속 탭에서 안내지를 몇 번이든 다시 인쇄).
-- 운영자·부심 PIN 과 전광판 키를 서버 비밀값 ACCESS_SECRET 으로 암호화한 글(src/lib/access-seal.js). 참여 확인은 지금처럼 해시 칸으로 한다.
-- 이 판 전에 발급한 코트와 비밀값이 없을 때는 NULL — 접속 탭이 PIN 재발급을 안내한다. 대회를 종료하면 NULL 로 지운다.
ALTER TABLE courts ADD COLUMN access_sealed TEXT;
