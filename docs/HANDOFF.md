# 세션 인계 — 2026-10-06(세 번째 구현 세션)

새 세션은 이 문서 → `CLAUDE.md` → 계획서 `docs/plans/2026-10-06-tkd-m1-m7.md`(M5 절 — Task 17의 '남은 것', 끝의 '구현 결정' K1~K19) 순서로 읽고 시작합니다.
**사용자에게는 한국어로 답합니다**(`~/.claude/CLAUDE.md`). 세션 시작 때 "2절 0번(운영자의 경기 정보 수정·번외 경기)부터 한다"고 한 줄로 알리고 바로 진행합니다 — 사용자는 "이어서 진행"을 원한다.
**사용자 요청(2026-10-06):** 대화가 80% 이상 차면 새 세션에서 이어 갈 수 있게 정리(커밋·이 문서 갱신)하고 알린다.

## 1. 지금 상태

- PRD `docs/PRD.md` **v0.3 승인(2026-10-06).** 구현 계획 `docs/plans/2026-10-06-tkd-m1-m7.md`.
- **M1~M4 끝, M5 Task 15~19 끝(리뷰 반영까지), 커밋됨(main).** 배포 전(운영 D1·DO·도메인 없음). `npm test` 570건 통과(약 1분 — 통합 시험이 실제 WebSocket·실제 시간을 쓴다).
  - M5 화면: `public/js/`(`home`·`judge*`·`operator*`·`board*`·`admin*`·`qr-node`·`conn`·`dom`·`tokens`), `public/style/`, `src/pages/*.html`. 화면 쪽 순수 로직은 `public/shared/`(`display.js`·`board-alerts.js`·`admin-view.js`·`qr.js` 등)에 두고 시험한다 — `public/js` 는 브라우저 확인.
  - 대회 관리 화면(`/admin`)의 구조는 계획서 Task 19 줄. 로컬 확인은 아래 '로컬 확인 방법'의 합성 관리자 세션으로.
  - M1 판정 핵심 `public/shared/`: `preset.js`, `timer.js`, `tally.js`, `judging.js`, `clock-sync.js`. M2 `public/shared/match.js`(경기 진행 리듀서).
  - M3 `src/court-room.js`(코트 DO — 내부 경로 `/connect`·`/join`·`/kick`·`/wipe`·`/queue`·`/summary`), `src/routes/join.js`, `public/shared/protocol.js`, `migrations/0001_init.sql`.
  - M4 대회 관리 API(모두 `/api/admin/*`, `currentAdmin` 통과 필수): `src/routes/{admin,admin-matches,admin-results,auth}.js`, `src/lib/{tournaments,preset-store,matches,results,cleanup,court-calls,audit,db}.js`, 공용 `public/shared/{csv,match-list,export}.js`. 경로 목록은 계획서 Task 12~14의 'API(구현)' 줄. 크론 매일 03:00 KST(D14).
- 마일스톤마다 독립 코드 리뷰(`ecc:code-reviewer` 에이전트, 백그라운드)를 돌려 지적을 고쳤다 — M1(MEDIUM 3), M2(HIGH 5), M3(HIGH 2·MEDIUM 7), M4(MEDIUM 3·LOW 4 — 지난 날짜 대회 거부, 연결 끊기 실패해도 새 PIN 돌려줌(`kicked:false`), 변경과 감사 기록을 한 batch로(`auditIfChanged`), 수정 때 프리셋 유지 등). 이 관행을 이어 간다.

## 2. 다음 세션이 할 일(순서대로)

0. **M5 진행 상황(2026-10-06):** Task 15~19 끝(화면 골격·참여·부심·운영자 콘솔·전광판·대회 관리 화면). 남은 일을 이 순서로:
   1. **운영자의 경기 정보 수정·번외 경기**(F-50 일부, C-76, PRD §3 권한 표 '자기 코트의 시작 전 경기 정보 수정, 번외 경기 추가만'). 서버 명령부터 — 코트 DO 의 운영자 명령으로 시작 전 경기의 선수 이름·소속·프리셋을 고치고(불러온 경기면 DO 의 경기 정보도 함께), 번외 경기를 만든다(D1 `matches.extra = 1`, 결과 파일에서 구분 — F-70). 시험을 먼저 쓰고(RED), 운영자 콘솔(`operator-dialogs.js`·`operator-lists.js` 대기 목록)에 화면을 더한다.
   2. M5 끝나면 독립 코드 리뷰(`ecc:code-reviewer`) → 반영 → 커밋 → M6.
   - **관리 화면 로컬 확인:** 클라이언트 ID가 없으므로 `node --input-type=module -e "import { signSession } from './src/lib/session.js'; console.log(await signSession('boot@gvcs-mg.org', '<.dev.vars 의 SESSION_SECRET>', 7200));"`로 합성 세션 값을 만들어 `/admin` 페이지에서 `document.cookie = '__Host-tkd_session=<값>; Path=/; Secure; SameSite=Lax'` 로 넣고 새로 고친다(127.0.0.1 에서도 붙는다). 모듈은 캐시되므로 코드를 고친 뒤에는 캐시를 무시하고 새로 고친다.
   - **로컬 확인 방법:** `.dev.vars`(합성 비밀 — gitignore, 없으면 만든다: `PIN_SECRET`·`SESSION_SECRET` 32자 이상, `ADMIN_EMAILS=boot@gvcs-mg.org`, 세션 비밀은 `scripts/dev/seed.mjs` 안의 값과 같게) → `npx wrangler d1 migrations apply tkd --local` → `npx wrangler dev --port 8787 --ip 127.0.0.1`(백그라운드) → `node scripts/dev/seed.mjs`(합성 대회·경기, 코드·PIN 출력) → `node scripts/dev/op.mjs '[{"type":"load","matchId":"101"},{"type":"start"}]' 30`(운영자 흉내, 끝나도 프로세스가 남으면 `pkill -f op.mjs`). 화면은 Chrome DevTools MCP 로 연다(부심 844×390, 운영자 1366×768, 전광판 1280×720). 정족수 2를 채우려면 부심 화면을 두 개(`isolatedContext` 를 달리) 연다.
1. **M5 화면** — 계획서 M5 절. 전광판(F-20~F-29), 부심(F-40~F-48), 운영자 콘솔(F-50~F-66), 참여(F-10·F-11), **대회 관리 화면**(M4 API를 쓰는 화면: 대회 만들기·코트·프리셋 편집·발급과 인쇄용 한 장(QR — 형제 앱 `public/shared/qr.js` 복사)·CSV 가져오기 미리보기(`decodeCsv`→`parseCsv`→`/matches/import` `dryRun`)·현황(5초 간격)·결과 수정·내보내기·종료·삭제(두 번 확인 + 대회 이름)). HTML은 `src/pages/*.html`(요청별 CSP nonce — 형제 앱 `page()`), DOM은 `createElement`·`textContent`만(N-46).
   - 먼저 확인 시나리오(E 시험 대상 C 항목)를 적고 하나씩 통과시킨다. 시험 도구는 K6(M6에서 정함) — M5는 Chrome 헤드리스 스크린샷과 수동 점검.
2. 그다음 M6(측정·보안·부하·종단) → M7(배포·현장). 계획서 각 절 참고.

## 3. 사용자에게 받을 것·확인 대기

- **구현 결정 K1~K19**(계획서 끝) 확인 — 이번 세션에 K17(내장 프리셋 보호·코드 글자·두 PIN 다르게), K18(경기 목록 CSV 규칙), K19(결과 수정·수기 입력·종료·삭제, 알려진 한계 하나)를 더했다. 답이 없으면 그대로 진행.
- **Google OAuth 클라이언트 ID** — `wrangler.jsonc`의 `GOOGLE_CLIENT_ID`가 빈 값이라 운영에서는 로그인이 500으로 닫힌다. 형제 앱처럼 GCP GVCSMG official에 새 웹 클라이언트(승인 원본 `https://tkd.gvcs.site`·`http://localhost:8787`)를 만들어 받는다. 사용자 수작업. M5 대회 관리 화면을 실제로 띄워 보려면 필요(시험은 합성 서명 토큰으로 진행 가능).
- PRD §14.2(대회 준비 때 정할 4건)·§14.3(현장 실측)은 구현을 막지 않는다.

## 4. 이 환경의 주의점

- **새 파일·첫 편집 게이트(ECC GateGuard 훅):** `Write`로 처음 만드는 파일과 세션에서 **처음 고치는 파일(Edit)**은 첫 시도가 거부된다. 거부 메시지가 요구하는 사실(가져다 쓰는 곳·영향 API·데이터 형식·사용자 지시 원문)을 답에 적고 **같은 호출을 다시** 하면 통과한다. 여러 편집을 한 번에 보내면 첫 것만 막히고 나머지는 적용되므로, 막힌 것만 다시 한다. 첫 Bash 명령, 명령 안에 `DELETE` 같은 글자가 있을 때도 같은 식이다.
- 시험: `npm test`(전체), `npx vitest run test/<파일>`, `npm run test:cov`(커버리지 — `public/shared` 90%, 나머지 80%). 통합 시험(`court-room`·`admin`·`matches`·`results`)은 실제 시간 대기가 있어 `timeout 300` 정도로 돌린다.
- 시험의 합성 비밀은 `vitest.config.js`(PIN·세션 비밀, 관리자 `boot@gvcs-mg.org`). 관리 API 시험 도우미는 `test/admin-helpers.js`(`api`·`adminFetch`·`createTournament`·`join`·`connectOperator`). 시험 데이터는 합성 이름만.
- `Response.text()`는 UTF-8 BOM을 떼어 버린다 — BOM 확인은 바이트로(`test/results.test.js`의 `csvOf`).
- **로컬 workerd 는 `webSocketClose` 중에도 그 소켓을 `getWebSockets()`에 남긴다**(브라우저 탭 닫기). 시험의 `ws.close()`로는 재현되지 않아, `runInDurableObject`로 열린 소켓에 `webSocketClose`를 직접 불러 재현한다(`court-room.test.js` 마지막 C-130 시험). 소켓 목록을 쓰는 새 코드는 닫히는 소켓을 빼고 계산한다.
- Chrome DevTools MCP 는 도구 호출 사이가 3초를 넘기도 한다 — 짧게 떴다 사라지는 표시(강조·버저 시험 배지)는 페이지 안 `MutationObserver`로 시각을 기록해 잰다. 네트워크 끊김은 `emulate`의 `Offline`으로.
- 커밋: 사용자가 시킬 때. 형식 `<type>: <한국어 설명>`, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 마일스톤·Task 단위로 나누되, 각 커밋이 혼자서도 시험을 통과하게 한다.
- 형제 앱 참고: `~/dev/projects/gvcs-signage-cf`(로그인 화면·HTTP 도우미·QR·CSP `page()`·크론·배포 절차).

## 5. 세션을 마칠 때

이 문서의 1·2절과 `CLAUDE.md` '현재 상태'·'다음 할 일', 계획서 체크 표시를 갱신하고 커밋한다.
