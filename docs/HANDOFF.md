# 세션 인계 — 2026-10-06(네 번째 구현 세션 끝 — M6 끝, M7 운영 배포 끝)

새 세션은 이 문서 → `CLAUDE.md` → 계획서 `docs/plans/2026-10-06-tkd-m1-m7.md`(M6·M7 절, 끝의 '구현 결정' K1~K22) 순서로 읽고 시작합니다.
**사용자에게는 한국어로 답합니다**(`~/.claude/CLAUDE.md`). 세션 시작 때 "2절 1번(M7 — 운영 첫 로그인·부하 시험·현장 점검)부터 한다"고 한 줄로 알리고 바로 진행합니다 — 사용자는 "이어서 진행"을 원한다.
**사용자 요청(2026-10-06):** 대화가 80% 이상 차면 새 세션에서 이어 갈 수 있게 정리(커밋·이 문서 갱신)하고 알린다.

## 1. 지금 상태

- **원격 저장소: github.com/gcinhak/gvcs-tkd-scoreboard-cf(비공개, 2026-10-06 만듦 — 형제 앱과 같은 계정).** 커밋 뒤 `git push` 로 올린다.
- PRD `docs/PRD.md` **v0.3 승인(2026-10-06).** 구현 계획 `docs/plans/2026-10-06-tkd-m1-m7.md`.
- **M1~M6 끝, 커밋됨(main).** 로컬 D1 에는 이전 `0002_metrics.sql` 까지 적용함(새로 만들면 `npx wrangler d1 migrations apply tkd --local`). **운영 배포됨(2026-10-06): `https://tkd.gvcs.site`, D1 `tkd`(APAC), 버전 `afbf604b`** — 배포 명령 `CLOUDFLARE_ACCOUNT_ID=<CLOUDFLARE_ACCOUNT_ID> npm run deploy`, 이전 `npm run migrate:remote`. 로컬 D1 은 id 가 바뀌어 새 사본이다 — `npm run migrate:local` 을 다시 한다(합성 시드도 다시). `npm test` 650건 통과, `npm run test:e2e` 6건 통과(약 1분 — 통합 시험이 실제 WebSocket·실제 시간을 쓴다).
  - M5 화면: `public/js/`(`home`·`judge*`·`operator*`·`board*`·`admin*`·`qr-node`·`conn`·`dom`·`tokens`), `public/style/`, `src/pages/*.html`. 화면 쪽 순수 로직은 `public/shared/`(`display.js`·`board-alerts.js`·`admin-view.js`·`qr.js` 등)에 두고 시험한다 — `public/js` 는 브라우저 확인.
  - 대회 관리 화면(`/admin`)의 구조는 계획서 Task 19 줄. 로컬 확인은 아래 '로컬 확인 방법'의 합성 관리자 세션으로.
  - M1 판정 핵심 `public/shared/`: `preset.js`, `timer.js`, `tally.js`, `judging.js`, `clock-sync.js`. M2 `public/shared/match.js`(경기 진행 리듀서).
  - M3 `src/court-room.js`(코트 DO — 내부 경로 `/connect`·`/join`·`/kick`·`/wipe`·`/queue`·`/summary`), `src/routes/join.js`, `public/shared/protocol.js`, `migrations/0001_init.sql`.
  - M4 대회 관리 API(모두 `/api/admin/*`, `currentAdmin` 통과 필수): `src/routes/{admin,admin-matches,admin-results,auth}.js`, `src/lib/{tournaments,preset-store,matches,results,cleanup,court-calls,audit,db}.js`, 공용 `public/shared/{csv,match-list,export}.js`. 경로 목록은 계획서 Task 12~14의 'API(구현)' 줄. 크론 매일 03:00 KST(D14).
- **관리 화면 디자인(2026-10-06, 사용자 요청):** `public/style/admin.css` 전면 — 옅은 회색 바탕 + 흰 판(`.panel`·`.tab-body`), 붙는 머리(깃발 표식), 떠 있는 알림(`#notice` fixed), 상태 알약(`.pill` — 대회 진행 중/종료됨, 경기 대기/진행/끝, 코트 단계), 밑줄 탭, 표 머리 연하게·작업 단추 작게, 대화상자 단추 [취소][확인] 순서, 대회 탭의 종료·삭제를 빨간 테두리 구역으로, 측정 요약을 타일로, 로그인 카드. 조작 색은 먹 하나(청·홍은 선수 칸에만). 표는 `min-width: 44rem` 으로 판 안에서 가로 스크롤(휴대폰 너비에서 칸이 뭉개지지 않게). 매뉴얼 사진은 다시 찍음.
- 마일스톤마다 독립 코드 리뷰(`ecc:code-reviewer` 에이전트, 백그라운드)를 돌려 지적을 고쳤다 — M1(MEDIUM 3), M2(HIGH 5), M3(HIGH 2·MEDIUM 7), M4(MEDIUM 3·LOW 4 — 지난 날짜 대회 거부, 연결 끊기 실패해도 새 PIN 돌려줌(`kicked:false`), 변경과 감사 기록을 한 batch로(`auditIfChanged`), 수정 때 프리셋 유지 등). 이 관행을 이어 간다.

## 2. 다음 세션이 할 일(순서대로)

0. **M6(측정·보안·부하·종단).** M5는 끝. M6 은 계획서에 Task 20~24 로 나눠 적었고 **Task 20(측정·진단)·Task 21(보안 점검 — `test/security.test.js`, 리뷰 MEDIUM 3·LOW 반영) 끝**(2026-10-06). **Task 22(부하 — `node scripts/load/run.mjs [--courts 8 --minutes 10 --noise 50]`, 로컬 8코트 × 10분 통과, 결과는 계획서 Task 22 줄) 끝.** **Task 23(화면 종단 — K6 Playwright 확정, `npm run test:e2e` 4건, 화면 버그 3건 고침 — 계획서 Task 23 줄) 끝.** **Task 24(커버리지 97%·연결 판단 순수 모듈·참여 흐름 합침·운영자 나가기·화면 읽기 알림 칸 — 계획서 Task 24 줄) 끝. M6 끝.**
   - **M5 리뷰에서 남긴 LOW(M6 에서 함께):** 부심·운영자 `#app` 의 `aria-live` 가 patch 마다 화면 전체를 다시 읽게 함(화면 전체 다시 그리기 — 대회 관리 화면은 뺐다), `judge.js`·`operator.js` 의 참여 흐름·표 중복, 운영자 '이 기기에서 나가기'(토큰 폐기 — F-13 요구는 아님), `conn.js` 재접속·ack 로직을 순수 모듈로 떼어 시험(L8), C-76 시험에 프리셋 유지·중복 id 사례.
   - **관리 화면 로컬 확인:** 사람이 볼 때는 `http://localhost:8787/admin` 에서 실제 Google 로그인(inhak@)을 쓴다. 도구(Chrome DevTools MCP)로 자동 확인할 때는 `node --input-type=module -e "import { signSession } from './src/lib/session.js'; console.log(await signSession('boot@gvcs-mg.org', '<.dev.vars 의 SESSION_SECRET>', 7200));"`로 합성 세션 값을 만들어 `/admin` 페이지에서 `document.cookie = '__Host-tkd_session=<값>; Path=/; Secure; SameSite=Lax'` 로 넣고 새로 고친다(127.0.0.1 에서도 붙는다). 모듈은 캐시되므로 코드를 고친 뒤에는 캐시를 무시하고 새로 고친다.
   - **로컬 확인 방법:** `.dev.vars`(합성 비밀 — gitignore, 없으면 만든다: `PIN_SECRET`·`SESSION_SECRET` 32자 이상, `ADMIN_EMAILS=boot@gvcs-mg.org,admin@example.org`(바꾸면 개발 서버를 다시 띄운다), 세션 비밀은 `scripts/dev/seed.mjs` 안의 값과 같게) → `npx wrangler d1 migrations apply tkd --local` → `npx wrangler dev --port 8787 --ip 127.0.0.1`(백그라운드) → `node scripts/dev/seed.mjs`(합성 대회·경기, 코드·PIN 출력) → `node scripts/dev/op.mjs '[{"type":"load","matchId":"101"},{"type":"start"}]' 30`(운영자 흉내, 끝나도 프로세스가 남으면 `pkill -f op.mjs`). 화면은 Chrome DevTools MCP 로 연다(부심 844×390, 운영자 1366×768, 전광판 1280×720). 정족수 2를 채우려면 부심 화면을 두 개(`isolatedContext` 를 달리) 연다.
1. **M7(현장 — 사용자 수작업 포함).** 운영 배포는 끝(계획서 M7 줄). 운영 첫 로그인은 됨(2026-10-06), **운영 부하 시험은 하지 않기로 함**(사용자 — 로컬 결과로 갈음). 남은 것(사용자가 추후에): ② 운영 부하 시험(C-91 — 사용자가 관리 화면 쿠키 `__Host-tkd_session` 값을 주면 `LOAD_ADMIN_COOKIE=__Host-tkd_session=<값> node scripts/load/run.mjs --base https://tkd.gvcs.site`, 무료 한도(다른 학교 앱과 공유)를 쓰므로 규모는 사용자와 정한다) ③ 실기기 점검(D)·네트워크 훈련(N)·지연 측정(L)·가독성(V)·안내문·리허설(R) — 사람이 한다. **PIN_SECRET 은 바꾸지 않는다**(모든 PIN 이 무효가 된다). 로그를 볼 때는 `wrangler tail` 출력에서 요청 주소를 지운다(전광판 키 — N-41, 형제 앱 절차).

2. **사용자 매뉴얼 — 끝(2026-10-06, 보강·앱 게시까지).** 원본은 `public/manual/index.html`(+`manual.css`, 사진 31장, 합성 CSV) 하나이고 앱의 `https://tkd.gvcs.site/manual/` 로 나간다(정적 자산, `_headers` 의 `/manual/*` CSP). 첫 화면·부심/운영자 PIN 화면·운영자 콘솔 머리·관리 화면 머리에 '사용 안내' 링크. `docs/MANUAL.md` 는 `node scripts/manual/build.mjs` 가 원본에서 만든다(직접 고치지 않는다). 공유 페이지(https://claude.ai/artifact/4UURLZ13qMzCZB9VnJFYNn — 비공개)는 `node scripts/manual/build.mjs --artifact <조각 경로>` 로 만든 조각을 그 url 로 다시 게시(`files` 에 manual.css·사진). 화면이 바뀌면: 로컬 dev 에서 '2026-1 TEST' 를 지우고 `node scripts/manual/capture.mjs` → index.html 글 고치기 → build.mjs → 배포·재게시. 종단 시험 `scripts/e2e/manual.spec.js` 가 페이지·링크를 확인한다.

## 3. 사용자에게 받을 것·확인 대기

- **구현 결정 K1~K22**(계획서 끝) 확인 — K17(내장 프리셋 보호·코드 글자·두 PIN 다르게), K18(경기 목록 CSV 규칙), K19(결과 수정·수기 입력·종료·삭제, 알려진 한계 하나), K20(화면 주소 — 목록에 빠져 있던 것을 적음), K21(운영자의 경기 정보 수정·번외 경기 — 번외는 대기 목록 맨 앞, 프리셋을 바꾸면 부심 설정도 새 값으로), K22(측정 기록의 범위 — 서버가 잴 수 있는 구간만, 전광판까지는 M7 실측), K6 은 확정(Playwright — 2026-10-06 사용자 선택). 답이 없으면 그대로 진행.
- **Google OAuth 클라이언트 ID — 받음(2026-10-06, GCP GVCSMG official `tkd_scoreboard`, `wrangler.jsonc` 에 넣음).** **로컬에서 실제 Google 로그인 확인 끝(2026-10-06, inhak@ — 대회 목록까지).** 로컬은 `http://localhost:8787` 로 연다(127.0.0.1 은 원본이 아니다). 로컬 관리자 명단은 `.dev.vars` 의 `ADMIN_EMAILS`(boot@·inhak@) — 바꾸면 개발 서버를 다시 띄워야 읽는다. 콘솔의 GSI "origin is not allowed"·COOP 경고는 로그인이 되어도 남는다(Google 쪽 경고). 형제 앱처럼 GCP GVCSMG official에 새 웹 클라이언트(승인 원본 `https://tkd.gvcs.site`·`http://localhost:8787`)를 만들어 받는다. 사용자 수작업. M5 대회 관리 화면을 실제로 띄워 보려면 필요(시험은 합성 서명 토큰으로 진행 가능).
- PRD §14.2(대회 준비 때 정할 4건)·§14.3(현장 실측)은 구현을 막지 않는다.

## 4. 이 환경의 주의점

- **새 파일·첫 편집 게이트(ECC GateGuard 훅):** `Write`로 처음 만드는 파일과 세션에서 **처음 고치는 파일(Edit)**은 첫 시도가 거부된다. 거부 메시지가 요구하는 사실(가져다 쓰는 곳·영향 API·데이터 형식·사용자 지시 원문)을 답에 적고 **같은 호출을 다시** 하면 통과한다. 여러 편집을 한 번에 보내면 첫 것만 막히고 나머지는 적용되므로, 막힌 것만 다시 한다. 첫 Bash 명령, 명령 안에 `DELETE` 같은 글자가 있을 때도 같은 식이다.
- 화면 종단 시험: `npm run test:e2e`(설치된 Chrome, `.dev.vars` 필요 — 8789 포트에 wrangler dev 를 따로 띄우고 `.wrangler/e2e` 를 매번 지운다). 단추 이름의 연속 공백(`확정  [Enter]`)은 접근성 이름에서 한 칸으로 합쳐진다 — 정규식으로 찾는다.
- `test/security.test.js` 의 C-93 '틀린 요청…' 시험이 한 번 흔들렸다(14개 요청을 병렬로 보냄 — 다시 돌리면 통과). 되풀이되면 그 시험의 `Promise.all` 을 차례 실행으로 바꾼다.
- 시험: `npm test`(전체), `npx vitest run test/<파일>`, `npm run test:cov`(커버리지 — `public/shared` 90%, 나머지 80%). 통합 시험(`court-room`·`admin`·`matches`·`results`)은 실제 시간 대기가 있어 `timeout 300` 정도로 돌린다.
- 시험의 합성 비밀은 `vitest.config.js`(PIN·세션 비밀, 관리자 `boot@gvcs-mg.org`). 관리 API 시험 도우미는 `test/admin-helpers.js`(`api`·`adminFetch`·`createTournament`·`join`·`connectOperator`). 시험 데이터는 합성 이름만.
- `Response.text()`는 UTF-8 BOM을 떼어 버린다 — BOM 확인은 바이트로(`test/results.test.js`의 `csvOf`).
- **로컬 workerd 는 `webSocketClose` 중에도 그 소켓을 `getWebSockets()`에 남긴다**(브라우저 탭 닫기). 시험의 `ws.close()`로는 재현되지 않아, `runInDurableObject`로 열린 소켓에 `webSocketClose`를 직접 불러 재현한다(`court-room.test.js` 마지막 C-130 시험). 소켓 목록을 쓰는 새 코드는 닫히는 소켓을 빼고 계산한다.
- **관측 로그(`wrangler.jsonc` `observability`)는 꺼 둔다** — 켜면 요청 주소(`/b/<키>`·`/ws/board/<키>`)가 기록되어 N-41 과 어긋난다(Task 21 리뷰).
- **부하 시험 중에는 `src/`·`public/` 을 고치지 않는다** — 로컬 wrangler dev 가 다시 읽으며 연결을 끊어 측정이 흐려진다. 배포 환경에서는 `LOAD_ADMIN_COOKIE`(관리 화면 쿠키)를 줘야 돈다.
- 시험 풀(`SELF`)은 정적 자산(`public/`)을 내주지 않는다 — 시험할 응답은 Worker 가 만든다(`/robots.txt` 가 그렇다).
- Chrome DevTools MCP 는 도구 호출 사이가 3초를 넘기도 한다 — 짧게 떴다 사라지는 표시(강조·버저 시험 배지)는 페이지 안 `MutationObserver`로 시각을 기록해 잰다. 네트워크 끊김은 `emulate`의 `Offline`으로.
- 커밋: 사용자가 시킬 때. 형식 `<type>: <한국어 설명>`, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 마일스톤·Task 단위로 나누되, 각 커밋이 혼자서도 시험을 통과하게 한다.
- 형제 앱 참고: `~/dev/projects/gvcs-signage-cf`(로그인 화면·HTTP 도우미·QR·CSP `page()`·크론·배포 절차).

## 5. 세션을 마칠 때

이 문서의 1·2절과 `CLAUDE.md` '현재 상태'·'다음 할 일', 계획서 체크 표시를 갱신하고 커밋한다.
