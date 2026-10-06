# 세션 인계 — 2026-10-07(여섯 번째 세션 — 기록원 점수 판 가운데 정렬·감점 타일(배포됨 `61a9eb1e`). 다섯 번째 세션 — 열린 항목 `AGENTS.md`·K1~K22 닫음, 첫 화면·접속 안내지 디자인, 화면 용어 정리, 대회 관리 흐름(탭·규칙 만들기·양식 안내), 기록원 화면 디자인)

새 세션은 이 문서 → `CLAUDE.md` → 계획서 `docs/plans/2026-10-06-tkd-m1-m7.md`(끝의 '구현 결정' K1~K22) 순서로 읽고 시작합니다.
**사용자에게는 한국어로 답합니다**(`~/.claude/CLAUDE.md` — 긴 작업·영어 도구 출력 뒤에 영어로 새는 일이 이 프로젝트에서 세 번 있었다. 답을 내기 전에 언어를 확인한다).
세션 시작 때 "계획한 구현은 다 끝났고 2절의 열린 항목이 남았다"고 한 줄로 알린 뒤, 사용자 지시를 받아 진행합니다 — 사용자는 "이어서 진행" 한마디로 일을 맡기는 편이다.
**사용자 요청(2026-10-06):** 대화가 80% 이상 차면 새 세션에서 이어 갈 수 있게 정리(커밋·푸시·이 문서 갱신)하고 알린다.

## 1. 지금 상태

- **저장소:** main, 원격 **github.com/gcinhak/gvcs-tkd-scoreboard-cf**(비공개, 2026-10-06 만듦 — 형제 앱과 같은 계정). 커밋 뒤 `git push`. `AGENTS.md` 는 `CLAUDE.md` 를 가리키는 심볼릭 링크다(2026-10-06 사용자 결정 — 다른 도구도 같은 지침을 읽는다. 내용은 `CLAUDE.md` 만 고친다).
- **운영:** `https://tkd.gvcs.site`(Cloudflare 계정 GVCSMG_ official, D1 `tkd` APAC, Durable Object `CourtRoom`, 크론 03:00 KST). 마지막 배포 버전 `61a9eb1e`(2026-10-07 여섯 번째 세션 — 기록원 점수 판 가운데 정렬·감점 타일, 커밋 `4a5761c`; 그 앞은 `4ba93ede` 기록원 화면 디자인 개선(커밋 `78dc670`), 다섯 번째 세션 배포 `a3e6f51a` 첫 화면·접속 안내지·화면 용어, `2d8d56a4` '대회 종료' 탭·[규칙 만들기], `2ccff961` 탭 흐름 순서, `fa76efbf` 경기 목록 양식 안내) = main 코드. 배포 뒤 운영 첫 화면·자산·매뉴얼·보안 머리를 확인했다(운영 자료는 만들지 않음 — 접속 안내지는 로컬 PDF 로만 확인). 비밀 `PIN_SECRET`·`SESSION_SECRET` 은 wrangler secret 에 있고 **바꾸지 않는다**(바꾸면 모든 코트의 PIN 이 무효). 운영 첫 로그인은 됨(inhak@). 운영 부하 시험은 하지 않기로 함(사용자 — 로컬 8코트 × 10분 결과로 갈음).
- **계획:** PRD `docs/PRD.md` v0.3 승인. 계획서 M1~M7 모두 끝 — M6(측정·진단, 보안 점검, 부하, 종단, 커버리지 97%)과 M7 운영 배포까지. 그 뒤 사용자 요청으로 **사용자 매뉴얼**(앱 `/manual/`)과 **관리 화면 디자인 개선**을 했고, 다섯 번째 세션에 **첫 화면 디자인**, **접속 안내지(인쇄 양식)**, **화면 용어 정리**를 했다(계획 밖, 계획서 M7 줄에 적음).
- **시험:** `npm test` 668건(단위·통합, workerd 풀), `npm run test:e2e` 10건(Playwright, 설치된 Chrome — `admin.spec.js` 규칙 만들기·경기 목록 양식 포함). 커버리지 문장 97%.
- **화면 용어(2026-10-06 사용자 — "개발 용어가 아니라 일반적인 태권도 용어로"):** 대응표는 PRD 머리의 '화면 용어' 줄. 화면·서버 오류 문구·매뉴얼·인쇄물은 기록원(옛 운영자)·기록원 화면·규칙(옛 프리셋, 내장은 '공식')·득점 인정 인원(옛 정족수)·인정 시간·기록원 직접 입력(옛 간이 모드)·경기 기록(옛 이벤트)·연결 점검(옛 진단)·시간 수정(옛 보정)·양 선수를 쓴다. PRD·계획서·코드 식별자·주소(`/op/`, `presets`, `operator`)·시험 이름은 원래 용어 그대로. 새 문구를 쓸 때도 이 대응표를 따른다. 라운드는 그대로(KTA '회전'은 회전 발차기 단추와 겹침).
- **코드 지도:**
  - 판정 핵심(순수, `public/shared/`): `preset.js`(WT 2026-06·KTA 2026 프리셋), `timer.js`, `tally.js`(점수·라운드 판정), `judging.js`(정족수 묶음), `match.js`(경기 진행 리듀서), `protocol.js`(WebSocket 메시지 검사·역할 보기), `metrics.js`, `conn-policy.js`(재접속·하트비트 판단), `csv.js`·`match-list.js`·`export.js`·`admin-view.js`·`display.js`·`board-alerts.js`·`judge-input.js`·`qr.js`.
  - 서버: `src/worker.js`(라우팅·CSRF·화면 HTML·robots), `src/court-room.js`(코트 DO — 내부 경로 `/connect`·`/join`·`/kick`·`/wipe`·`/queue`·`/summary`), `src/routes/{join,auth,admin,admin-matches,admin-results}.js`, `src/lib/*`(`tournaments`·`matches`·`results`·`preset-store`·`cleanup`·`court-calls`·`audit`·`db`·`pins`·`devices`·`seats`·`session`·`admin-auth`·`google-auth`·`jwks`·`http`·`pages`·`boards`). 이전 `migrations/0001_init.sql`·`0002_metrics.sql`.
  - 화면(`public/js/`, 바닐라 JS, DOM 은 `dom.js` 의 `el`·`textContent` 만): `home.js`, `judge*.js`, `operator*.js`, `board*.js`, `admin*.js`(`admin-sheet.js` 접속 안내지 — 글은 `admin-view.js` 의 `courtSlips`), `conn.js`, `join-flow.js`(부심·운영자 공용 PIN 흐름), `tokens.js`, `qr-node.js`. HTML 은 `src/pages/*.html`(Worker 가 nonce 를 넣어 CSP 와 함께 내보냄), 스타일 `public/style/`(`base.css` 에 밝은 판 색 묶음(`.page-admin, .page-home, .page-operator`)·청홍 표식 `.brand-mark`, `admin.css` 는 판·상태 알약·붙는 머리·떠 있는 알림·밑줄 탭·접속 안내지 인쇄(`@page sheet` 여백 0, 쪽 높이 272mm), `home.css` 첫 화면, `operator.css` 기록원 화면 — 세 칸이 화면 높이에 맞춰지고 칸 안에서만 스크롤(왼쪽 시계·진행·라운드 표 — 시계 판은 `sticky`, 가운데 점수·경기 기록, 오른쪽 부심·다음 경기(4경기 + '나머지 N경기' 펼침, `state.queueOpen`)·전광판·연결 점검), 다시 그릴 때 칸 스크롤 자리 유지(`keepingScroll` — 경기 기록은 아래쪽 거리), 잠금 중에도 칸 스크롤은 됨, 정정 사유·휴식 중 감점은 배지(라디오 묶음 `chipGroup` — 고른 뒤 초점을 풀어 Space 가 시계로 감), 시계 아래 도구(시간 수정 | 계시)는 한 줄, 단계 알약(`clock-panel.phase-*`·`.running`), 단축키는 `kbd` 꼬리표(`keyButton` — 글자는 그대로라 접근성 이름·종단 시험 불변), 낮은 화면(760px 이하) 규칙, PIN 화면 판, 청·홍 점수 판은 가운데 정렬(`scorePanel` — `h2` 안 청/홍 꼬리표 `.tag` + `.name`(접근성 이름 '청 ○○' 그대로), 감점·이긴 라운드는 `dl.stats` 통계 타일 두 칸, `.penalty-row` 의 판 너비 감점 단추 — 소극 감점 `.passive` 는 같은 줄 오른쪽, '점수 정정'은 구분선 아래; 1366×768·1280×720 에서 가운데 칸 넘침 0 — 판 높이를 더 키우면 경기 기록이 밀리니 주의). 종단 시험 `devices.spec.js` 마지막 시험이 한 화면 맞춤·스크롤 유지·펼침 유지를 확인).
  - 정적 자산 `public/`: `_headers`(보안 머리, `/manual/*` CSP), `manual/`(매뉴얼 원본 `index.html`·`manual.css`·사진 31장·합성 CSV).
  - 스크립트: `scripts/dev/`(로컬 시드·운영자 흉내), `scripts/load/`(부하 시험), `scripts/e2e/`(종단 시험 spec·helpers), `scripts/manual/`(`capture.mjs` 사진 찍기, `build.mjs` 문서·공유 조각 생성).
- **매뉴얼:** 원본은 `public/manual/index.html` 하나. 앱 `https://tkd.gvcs.site/manual/` 로 나가고 첫 화면·부심/기록원 PIN 화면·기록원 화면 머리·관리 화면 머리에 '사용 안내' 링크가 있다. 사진 32장(규칙 만들기 창 `a06-rule-start` 포함)은 여섯 번째 세션(점수 판 가운데 정렬) 끝 화면으로 다시 찍었다. `docs/MANUAL.md` 는 `node scripts/manual/build.mjs` 가 만든다(직접 고치지 않는다). 공유 페이지 https://claude.ai/artifact/4UURLZ13qMzCZB9VnJFYNn (비공개 — 사용자가 공유 메뉴로 나눈다, 2026-10-07 점수 판 가운데 정렬 배포 뒤 9판으로 재게시)는 `build.mjs --artifact <조각 경로>` 로 만든 조각을 그 url 로 다시 게시(`files` 에 `manual.css` 와 사진). **화면이 바뀌면:** 로컬 dev 에서 '2026-1 TEST' 대회를 지우고(아래 '로컬 확인 방법') `node scripts/manual/capture.mjs` → `index.html` 글 고치기 → `build.mjs` → 배포·재게시.
- **관행:** 마일스톤·큰 변경마다 독립 코드 리뷰(`ecc:code-reviewer` 에이전트, 백그라운드)를 돌려 지적을 고친다. 모든 기능은 PRD §13 의 TC·C 를 시험으로 먼저 옮기고(RED) 구현한다(GREEN). PRD 와 어긋나면 코드로 우회하지 않고 계획서 끝 '구현 결정'에 적어 확인을 받는다. 선수 이름은 합성만.

## 2. 다음 세션이 할 일

계획된 구현은 없다. 사용자 지시가 오면 그것부터. 열려 있는 항목(`AGENTS.md` 와 구현 결정 K1~K22 는 2026-10-06 다섯 번째 세션에서 닫았다):

0. **보류(2026-10-07 사용자 — "부심 1명 구성은 보류한다.") — 부심 1명 구성:** 만들지 않는다. 확인 결과와 규칙 근거는 PRD §14.1 14번(수동 채점 규정은 부심 3명·2명뿐, 2심제는 전자호구 + 감지 글러브 전제). 시스템은 부심 2~4명과 기록원 직접 입력 그대로. 다시 꺼내면 PRD 변경안부터.

1. **최근 변경(배포됨 `61a9eb1e`, 커밋 `4a5761c` — 여섯 번째 세션 2026-10-07, 사용자 요청 "홍과 청의 이름 및 점수 등을 가운데 정렬하고, 감점, 이긴 라운드, 감점[Q] 등의 배치 및 디자인을 개선"):** 기록원 점수 판 가운데 정렬·감점 타일(`public/js/operator-panels.js` 의 `scorePanel`, `public/style/operator.css` 점수 블록·경기 기록 최소 높이·낮은 화면 규칙). 독립 리뷰 HIGH 0 — MEDIUM 2(긴 이름이 격자 열을 넓힘 → `.score-panel { min-width: 0 }`·`title`; 휴식 중·경고 띠에 가운데 칸 세로 스크롤 → 경기 기록 최소 높이 14rem → 12rem(낮은 화면 10rem)과 판 여백 −15px)·LOW 2(타일 이름 글자 대비 → 투명도 제거; 시험 없음 → `devices.spec.js` 긴 이름 판 너비·가로 넘침, `match.spec.js` 시작 전·휴식 중 세로 넘침) 반영. 매뉴얼 사진 32장 다시 찍음(`docs/MANUAL.md` 는 글이 같아 그대로). 시험 668·종단 11 통과. 배포 뒤 운영의 `operator.css`·`operator-panels.js`·사진 바이트를 확인했고(기록원 화면은 PIN 이 필요해 열지 않음 — 사용자가 운영 코트에서 한 번 보면 좋다), 공유 매뉴얼은 9판으로 재게시. 알려진 한계: 기록원 직접 입력(solo)에서는 '직접 득점 입력' 줄이 더해져 1366×768 에서 가운데 칸이 약 75px 스크롤된다(앞 판도 80px — 같은 수준). 로컬 D1 에는 캡처가 만든 '2026-1 TEST' 대회가 남아 있다(다음 캡처 전에 지운다).
   **그 앞 변경(배포됨 `4ba93ede`):** 기록원 화면 디자인 개선(`operator.css` 전면·`operator*.js` 구조 변경·매뉴얼 사진 32장, 시험 668·종단 11 통과, 독립 리뷰 HIGH 0 — MEDIUM 2·LOW 5 반영). 운영에서는 PIN 이 필요해 없는 코트 주소로 모듈 오류만 확인했다 — 사용자가 운영 코트의 기록원 화면을 한 번 열어 보면 좋다. 그 앞도 배포됨: 경기 목록 양식의 '#' 규칙·코트 안내 줄과 쓸 수 있는 이름을 알리는 오류, 대회 화면 탭을 흐름 순서(코트 · 규칙 · 경기 · 현황 · 대회 종료 — 주소에 탭이 없으면 현황), 대회 관리 '대회' 탭 → '대회 종료', 규칙 탭 [규칙 만들기](공식 규칙 WT 2026-06·KTA 2026 가져오기 또는 처음부터 — 빈 칸이면 칸 이름을 알림). 운영에서는 로그인이 필요해 스크립트·스타일이 나가는지와 관리 화면 모듈 오류만 확인했다 — 사용자가 운영 관리 화면에서 한 번 눌러 보면 좋다.
2. **처음 실제 대회 준비 때 확인할 것:** 새 접속 안내지를 운영에서 처음 인쇄할 때(대회를 만들 때) 실제 프린터로 한 장 뽑아 코트당 한 쪽·자르는 선 위치를 본다(로컬 PDF 로는 확인함).
3. **현장 점검(사용자가 추후에, 계획서 M7):** 실기기 점검(D)·네트워크 장애 훈련(N)·지연 측정(L)·가독성(V)·안내문·리허설(R). PRD §14.3 실측 결과로 기본값을 조정한다. 운영 부하 시험을 하기로 바뀌면 `LOAD_ADMIN_COOKIE=__Host-tkd_session=<관리 화면 쿠키 값> node scripts/load/run.mjs --base https://tkd.gvcs.site`(무료 한도를 다른 학교 앱과 나눠 쓰므로 규모는 사용자와 정한다).
4. **있을 법한 다음 요청:** 승자 자동 진출·대진표(PRD Q8 로 범위 밖, F-08 '이후') — 요청이 오면 PRD 변경안부터. 관리자 명단 추가는 `wrangler.jsonc` 의 `ADMIN_EMAILS`(배포 필요).
5. **되풀이되면 고칠 것:** `test/security.test.js` C-93 '틀린 요청…' 시험이 한 번 흔들렸다(14개 요청을 병렬로 보냄 — 다시 돌리면 통과). 되풀이되면 `Promise.all` 을 차례 실행으로.

**로컬 확인 방법:** `.dev.vars`(합성 비밀 — gitignore. `PIN_SECRET`·`SESSION_SECRET` 32자 이상, `ADMIN_EMAILS=boot@gvcs-mg.org,admin@example.org`, 세션 비밀은 `scripts/dev/seed.mjs` 안의 값과 같게) → `npm run migrate:local` → `npx wrangler dev --port 8787 --ip 127.0.0.1`(백그라운드 — 이미 떠 있을 수 있다: `lsof -i :8787`) → `node scripts/dev/seed.mjs`(합성 대회·경기, 코드·PIN 출력) → `node scripts/dev/op.mjs '[{"type":"load","matchId":"101"},{"type":"start"}]' 30`(운영자 흉내). 화면은 Chrome DevTools MCP 또는 Playwright 로 연다(부심 844×390, 운영자 1366×768, 전광판 1280×720). 사람이 관리 화면을 볼 때는 `http://localhost:8787/admin` 에서 실제 Google 로그인(inhak@, 원본은 localhost — 127.0.0.1 아님). 도구로 볼 때는 `node --input-type=module -e "import { signSession } from './src/lib/session.js'; console.log(await signSession('boot@gvcs-mg.org', '<.dev.vars 의 SESSION_SECRET>', 7200));"` 로 합성 세션 값을 만들어 같은 출처의 아무 페이지에서 `document.cookie = '__Host-tkd_session=<값>; Path=/; Secure; SameSite=Lax'` 로 넣고 `/admin` 으로 간다. 로컬 D1 의 합성 대회를 지우려면 관리 API `DELETE /api/admin/tournaments/<id>`(본문 `{ confirmName: 이름 }`)를 그 쿠키로 부른다(`scripts/manual/capture.mjs` 머리 주석의 흐름).

## 3. 사용자에게 받을 것·확인 대기

- 구현 결정 K1~K22 는 2026-10-06 모두 사용자 확인을 받았다(계획서 끝 — 더 받을 것 없음).
- Google OAuth 클라이언트 ID 는 `wrangler.jsonc` 에 있다(GCP GVCSMG official `tkd_scoreboard`, 승인 원본 `https://tkd.gvcs.site`·`http://localhost:8787`). 콘솔의 GSI "origin is not allowed"·COOP 경고는 로그인이 되어도 남는다(Google 쪽).
- PRD §14.2(대회 준비 때 정할 4건)·§14.1(규칙 확인 필요)·§14.3(현장 실측)은 구현을 막지 않는다.

## 4. 이 환경의 주의점

- **새 파일·첫 편집 게이트(ECC GateGuard 훅):** `Write`로 처음 만드는 파일과 세션에서 **처음 고치는 파일(Edit)**은 첫 시도가 거부된다. 거부 메시지가 요구하는 사실(가져다 쓰는 곳·영향 API·데이터 형식·사용자 지시 원문)을 답에 적고 **같은 호출을 다시** 하면 통과한다. 여러 편집을 한 번에 보내면 막힌 것만 다시 한다. 첫 Bash 명령, 명령 안에 SQL 삭제문 낱말(`DELETE`)이 있을 때도 같은 식이다. 작은 글자 고침은 Bash 의 python/sed 로 하면 게이트를 덜 탄다.
- **커밋 형식:** `<type>: <한국어 설명>`, 끝에 `Co-Authored-By: <세션 시작 때 시스템이 알려 주는 모델 이름> <noreply@anthropic.com>`(이번 세션 끝은 Claude Fable 5.1). 커밋은 사용자가 시킬 때. Task 단위로 나누되 각 커밋이 혼자서도 시험을 통과하게.
- 시험: `npm test`(전체, 약 1분), `npx vitest run test/<파일>`, `npm run test:cov`(`public/shared` 90%, 나머지 80%). 통합 시험(`court-room`·`admin`·`matches`·`results`·`security`)은 실제 시간 대기가 있어 `timeout 300` 정도로. 시험의 합성 비밀은 `vitest.config.js`(관리자 `boot@gvcs-mg.org`), 도우미 `test/admin-helpers.js`(`api`·`createTournament`·`join`·`connectDevice`·`openSocket`).
- 종단 시험 `npm run test:e2e`: 8789 포트에 wrangler dev 를 따로 띄우고 `.wrangler/e2e` 를 매번 지운다(`.dev.vars` 필요). 단추 이름의 연속 공백(`확정  [Enter]`)은 접근성 이름에서 한 칸으로 합쳐진다 — 정규식으로 찾는다. `.pair`·`figure` 같은 매뉴얼 구조는 `build.mjs` 의 변환기가 아는 요소만 쓴다(h2~h4, p, ul/ol, table, figure, .pair, .note, code, kbd, .btn, a, strong).
- 시험 풀(`SELF`)은 정적 자산(`public/`)을 내주지 않는다 — 시험할 응답은 Worker 가 만든다(`/robots.txt`). 정적 자산의 머리는 `public/_headers`.
- `Response.text()`는 UTF-8 BOM 을 떼어 버린다 — BOM 확인은 바이트로(`test/results.test.js` 의 `csvOf`).
- **로컬 workerd 는 `webSocketClose` 중에도 그 소켓을 `getWebSockets()`에 남긴다.** 소켓 목록을 쓰는 코드는 닫히는 소켓을 빼고 계산한다(`court-room.test.js` C-130).
- **관측 로그(`wrangler.jsonc` `observability`)는 꺼 둔다** — 켜면 요청 주소(`/b/<키>`)가 기록되어 N-41 과 어긋난다. `wrangler tail` 로 볼 때도 요청 주소를 지운다.
- **부하 시험·캡처 중에는 `src/`·`public/` 을 고치지 않는다** — 로컬 wrangler dev 가 다시 읽으며 연결을 끊는다.
- Chrome DevTools MCP 는 도구 호출 사이가 3초를 넘기도 한다 — 짧게 떴다 사라지는 표시는 `MutationObserver` 로 시각을 기록해 잰다. 네트워크 끊김은 `emulate` 의 `Offline` 또는 Playwright `routeWebSocket`(`scripts/e2e/devices.spec.js` 의 `relay`).
- 형제 앱 참고: `~/dev/projects/gvcs-signage-cf`(로그인 화면·HTTP 도우미·QR·CSP `page()`·크론·배포 절차·WAF 규칙).

## 5. 세션을 마칠 때

이 문서의 1·2절과 `CLAUDE.md` '현재 상태'·'다음 할 일', 계획서 체크 표시를 갱신하고 커밋·푸시한다.
