-- 명단으로 대진 짜기·승자 자동 진출(PRD F-09, C-138, C-139 — 2026-12-02 사용자 요청).
-- 경기마다 다음 경기 연결: 승자는 next_match_id 의 next_slot(청·홍) 칸으로, 패자(준결승 → 3·4위전)는 loser_next_id 의 loser_next_slot 칸으로.
-- 칸이 부전승인지는 따로 두지 않고, 그 칸으로 오는 경기의 결과에서 매번 다시 계산한다(src/lib/advance.js).
ALTER TABLE matches ADD COLUMN next_match_id TEXT REFERENCES matches(id) ON DELETE SET NULL;
ALTER TABLE matches ADD COLUMN next_slot TEXT CHECK (next_slot IN ('chung', 'hong'));
ALTER TABLE matches ADD COLUMN loser_next_id TEXT REFERENCES matches(id) ON DELETE SET NULL;
ALTER TABLE matches ADD COLUMN loser_next_slot TEXT CHECK (loser_next_slot IN ('chung', 'hong'));

CREATE INDEX matches_next ON matches (next_match_id);
CREATE INDEX matches_loser_next ON matches (loser_next_id);
