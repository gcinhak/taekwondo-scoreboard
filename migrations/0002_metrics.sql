-- 측정 기록(PRD F-74 — 계획 Task 20). 경기마다 코트 DO 가 모은 개수·표본(public/shared/metrics.js toStored)을 결과와 함께 남긴다.
-- 자리 번호·시각·개수만 — 선수 이름·PIN·키·토큰은 없다(C-83, N-41). 대회와 함께 지워진다(경기 행의 칸).
ALTER TABLE matches ADD COLUMN metrics TEXT;
