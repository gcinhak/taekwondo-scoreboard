# 세션 인계 — 2026-10-06(첫 구현 세션)

새 세션은 이 문서 → `CLAUDE.md` → 계획서 `docs/plans/2026-10-06-tkd-m1-m7.md`(M4 절, 끝의 '구현 결정' K1~K16) 순서로 읽고 시작합니다.
**사용자에게는 한국어로 답합니다**(`~/.claude/CLAUDE.md`). 세션 시작 때 "2절 1번(M4 Task 11 라우팅 연결)부터 한다"고 한 줄로 알리고 바로 진행합니다 — 사용자는 "이어서 진행"을 원한다.

## 1. 지금 상태

- PRD `docs/PRD.md` **v0.3 승인(2026-10-06).** 구현 계획 `docs/plans/2026-10-06-tkd-m1-m7.md`.
- **M1·M2·M3 끝, 커밋됨(main, 8커밋, 작업 트리 깨끗).** 배포 전(운영 D1·DO·도메인 없음). `npm test` 408건 통과(약 1분, 통합 시험이 실제 WebSocket·실제 시간을 써서 느림).
  - M1 판정 핵심 `public/shared/`: `preset.js`(WT 2026-06·KTA 2026 내장), `timer.js`, `tally.js`(점수·동점·승자 제시), `judging.js`(다중 심판 J-01~J-14), `clock-sync.js`.
  - M2 `public/shared/match.js` — 경기 진행 리듀서(명령·알람 → 새 상태). 다시 확정 판단은 점수 요약 비교(K13).
  - M3 `src/court-room.js`(코트 DO), `src/routes/join.js`(PIN 확인은 코트 DO 안에서 줄 세워 — K15), `src/lib/{courts,seats,devices,pins,http}.js`, `public/shared/protocol.js`(메시지 검사·역할별 보기), `migrations/0001_init.sql`.
  - M4 Task 11 일부: `src/lib/{admin-auth,session,google-auth,jwks}.js`, `src/routes/auth.js`(형제 앱 `gvcs-signage-cf` 사본 + 허용 명단). **라우팅 연결 전.**
- 마일스톤마다 독립 코드 리뷰(`ecc:code-reviewer` 에이전트, 백그라운드)를 돌려 지적을 모두 고쳤다 — M1(MEDIUM 3), M2(HIGH 5), M3(HIGH 2·MEDIUM 7). 이 관행을 이어 간다(사용자 규칙: 코드 작성 뒤 리뷰).

## 2. 다음 세션이 할 일(순서대로)

1. **M4 Task 11 마무리** — `src/worker.js`에 `/api/login`(POST)·`/api/logout`(POST)·`/api/me`(GET) 연결, `/api/admin/*`는 `currentAdmin` 통과 필수(쿠키 없으면 401 — C-92). `wrangler.jsonc` vars `ALLOWED_DOMAIN: "gvcs-mg.org"`, `ADMIN_EMAILS`(부트스트랩 `admin@example.org`), `GOOGLE_CLIENT_ID`(사용자에게 받음 — 3절), 시크릿 `SESSION_SECRET`·`PIN_SECRET`(32자 이상). `vitest.config.js` bindings 에 합성 값 추가.
2. **Task 12** 대회·코트·프리셋·접속 수단 — 코트 코드 6자(헷갈리는 글자 제외), PIN·전광판 키 원문은 발급 응답에서만, 재발급은 코트 단위(K12): PIN 판 올리고 코트 DO `fetch('https://court/kick')`(전광판 키 재발급이면 `?boards=1`). 인쇄용 한 장(QR — 형제 앱 `public/shared/qr.js` 복사).
3. **Task 13** 경기 목록·CSV — UTF-8 `fatal` 디코더 → 실패하면 `TextDecoder('euc-kr')`(workerd 지원 확인함).
4. **Task 14** 현황·결과 수정·내보내기(UTF-8 BOM, WT 코드)·삭제(코트 DO `fetch('https://court/wipe')` + D1 대회 행 삭제 — 연쇄 삭제)·크론 자동 삭제(D14)와 `pin_attempts` 정리.
5. 그다음 M5(화면) → M6 → M7. 계획서 각 절 참고.

## 3. 사용자에게 받을 것·확인 대기

- **구현 결정 K1~K16**(계획서 끝) 확인 — 특히 K1(감점 한도가 점수차보다 앞섬), K3(회전 표시는 누른 시각 기준 그 전의 가장 최근 발차기), K8(조기 종료의 승자 제시는 집계 뒤 약 2초), K13(고친 라운드 재확정 전에는 다음 라운드 불가). 답이 없으면 그대로 진행.
- **Google OAuth 클라이언트 ID**(Task 11) — 형제 앱처럼 GCP GVCSMG official 에 새 웹 클라이언트를 만들지, 승인 원본 `https://tkd.gvcs.site`·`http://localhost:8787`. 사용자 수작업. 받기 전에는 시험(합성 서명 토큰)으로 진행 가능.
- PRD §14.2(대회 준비 때 정할 4건)·§14.3(현장 실측)은 구현을 막지 않는다.

## 4. 이 환경의 주의점

- **새 파일 게이트(ECC GateGuard 훅):** `Write`로 처음 만드는 파일은 첫 시도가 항상 거부된다. 거부 메시지가 요구하는 사실(호출하는 곳·영향 API·데이터 형식·사용자 지시 원문)을 답에 적고 **같은 호출을 다시** 하면 통과한다. 첫 Bash 명령, 그리고 명령 안에 `DELETE` 같은 글자가 있을 때도 같은 식으로 사실(바꾸는 파일·되돌리기·지시 원문)을 적고 다시 한다.
- 시험: `npm test`(전체), `npx vitest run test/<파일>`, `npm run test:cov`(커버리지 — `public/shared` 90%, 나머지 80%). 통합 시험 `test/court-room.test.js`는 실제 시간 대기(하트비트 3초 등)가 있어 `timeout 300` 정도로 돌린다.
- 시험의 PIN 비밀은 `vitest.config.js`의 합성 값 `test-pin-secret-0123456789abcdef`. 시험 데이터는 합성 이름만(선수 이름은 학생 개인정보).
- 커밋: 사용자가 시킬 때. 형식 `<type>: <한국어 설명>`, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`(형제 앱과 같음). 마일스톤·Task 단위로 나눈다.
- 형제 앱 참고: `~/dev/projects/gvcs-signage-cf`(로그인·HTTP 도우미·QR·CSP `page()`·크론·배포 절차·`docs/HANDOFF.md` 형식).
- 이 세션의 비용이 컸다(약 $50) — 리뷰 에이전트는 마일스톤 단위로 한 번씩만.

## 5. 세션을 마칠 때

이 문서의 1·2절과 `CLAUDE.md` '현재 상태'·'다음 할 일', 계획서 체크 표시를 갱신하고 커밋한다.
