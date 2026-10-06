-- 태권도 전광판 D1 스키마(계획 Task 7). 시각은 epoch ms 정수, 날짜는 'YYYY-MM-DD'(KST).
-- 선수 이름·소속은 학생 개인정보다(PRD §9.5) — 대회를 지우면 그 대회의 모든 행이 함께 지워지도록 외래 키를 연쇄 삭제로 건다(D14, C-82).
-- 경기 진행 중의 상태는 코트 Durable Object 에 있고, 여기에는 목록·결과·확정된 이벤트 사본만 둔다.

CREATE TABLE tournaments (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  starts_on    TEXT NOT NULL,
  ends_on      TEXT NOT NULL,
  delete_after INTEGER NOT NULL,             -- 마지막 날부터 30일(D14, Q19)
  closed_at    INTEGER,                      -- 대회 종료 처리(모든 PIN·키·세션 무효 — §4.3)
  created_at   INTEGER NOT NULL
);

CREATE TABLE courts (
  id                TEXT PRIMARY KEY,
  tournament_id     TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  position          INTEGER NOT NULL,
  code              TEXT NOT NULL UNIQUE,     -- 코트 코드(QR·손 입력 — F-10)
  operator_pin_hash TEXT NOT NULL,
  judge_pin_hash    TEXT NOT NULL,
  board_key_hash    TEXT NOT NULL UNIQUE,     -- 전광판 링크의 키(F-12)
  pin_version       INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tournament_id, position)
);

CREATE TABLE presets (
  id            TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  rules         TEXT NOT NULL,                -- validatePreset 을 통과한 값(JSON)
  builtin       TEXT,                         -- 'wt-2026-06' | 'kta-2026' | NULL(복사해 만든 것)
  is_default    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tournament_id, name)
);

CREATE TABLE matches (
  id            TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  court_id      TEXT REFERENCES courts(id) ON DELETE SET NULL,
  number        TEXT NOT NULL,                -- 경기 번호(F-03)
  position      INTEGER NOT NULL,             -- 코트 안의 순서
  division      TEXT NOT NULL DEFAULT '',
  chung_name    TEXT NOT NULL DEFAULT '',
  chung_team    TEXT NOT NULL DEFAULT '',
  hong_name     TEXT NOT NULL DEFAULT '',
  hong_team     TEXT NOT NULL DEFAULT '',
  preset_id     TEXT REFERENCES presets(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'live', 'done')),
  extra         INTEGER NOT NULL DEFAULT 0,   -- 번외 경기(F-50)
  manual        INTEGER NOT NULL DEFAULT 0,   -- 결과 수기 입력(F-61)
  result        TEXT,                         -- 결과(JSON — F-70)
  started_at    INTEGER,
  ended_at      INTEGER,
  UNIQUE (tournament_id, number)
);
CREATE INDEX matches_court_order ON matches (court_id, position);

CREATE TABLE match_events (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq      INTEGER NOT NULL,
  event    TEXT NOT NULL,                     -- 이벤트(JSON — F-71)
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE devices (
  token_hash    TEXT PRIMARY KEY,             -- 기기 토큰의 SHA-256(토큰 자체는 두지 않는다)
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  court_id      TEXT NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('operator', 'judge')),
  pin_version   INTEGER NOT NULL,             -- 재발급하면 이전 판의 토큰이 무효가 된다(C-62)
  created_at    INTEGER NOT NULL,
  last_seen     INTEGER NOT NULL
);
CREATE INDEX devices_court ON devices (court_id);

CREATE TABLE pin_attempts (
  key          TEXT PRIMARY KEY,              -- 코트·역할·접속 주소의 해시
  failures     INTEGER NOT NULL,
  lockouts     INTEGER NOT NULL DEFAULT 0,    -- 되풀이되면 잠금 시간을 늘린다(F-15)
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE audit (
  id            TEXT PRIMARY KEY,
  tournament_id TEXT REFERENCES tournaments(id) ON DELETE CASCADE,
  at            INTEGER NOT NULL,
  actor         TEXT NOT NULL,                -- 관리자 계정 또는 'court:<코트 id>:<역할>'
  action        TEXT NOT NULL,
  target        TEXT,
  detail        TEXT                          -- id·필드 이름·건수만(선수 이름·PIN 없음 — N-41)
);
CREATE INDEX audit_tournament ON audit (tournament_id, at);
