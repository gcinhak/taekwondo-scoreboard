# gvcs-tkd-scoreboard-cf — 태권도 겨루기 전광판

브라우저에서 동작하는 태권도 겨루기 전광판 시스템. 화면은 전광판(관중용), 부심 채점 입력, 운영자 콘솔, 대회 관리. Cloudflare Worker + D1 배포, 실시간 동기화는 코트마다 Durable Object 하나 + WebSocket(계획 확정).

## 현재 상태 (2026-10-06)

- **새 세션은 `docs/HANDOFF.md`부터 읽는다**(지금 상태, 바로 할 일, 사용자에게 받을 것, 이 환경의 훅·시험 주의점). 세션을 마칠 때 갱신한다.

- `docs/PRD.md` **v0.3 승인(2026-10-06).** 확정된 결정은 §3(Q1~Q20)과 §3.1(기본값 D1~D19), 실제 시스템 반영 내역은 §3.2.
- 구현 계획 `docs/plans/2026-10-06-tkd-m1-m7.md`. **M1~M4 끝**(판정 핵심, 경기 진행 리듀서, 코트 Durable Object·참여·WebSocket, 대회 관리 API — 로그인·대회·코트·프리셋·발급·경기 목록 CSV·현황·결과 수정·내보내기·종료·삭제·크론). 시험 741건(종단 17건 따로 — 2026-12-02 기준). **M5 끝**(화면 — 참여·부심·운영자 콘솔·전광판·대회 관리, 운영자의 경기 정보 수정·번외 경기, 리뷰 반영). **M6 끝**(측정 기록·진단, 보안 점검, 부하 시험 `scripts/load/run.mjs`, 화면 종단 시험 Playwright, 커버리지 97%). **M7 운영 배포 끝**(`https://tkd.gvcs.site`, D1 `tkd`, 운영 첫 로그인 됨, 운영 부하 시험은 하지 않기로 함) — 남은 것은 현장 점검(사람, 추후). 그 뒤 사용자 요청으로 **사용자 매뉴얼**(앱 `/manual/`, 원본 `public/manual/index.html`)과 **관리 화면 디자인 개선**(`public/style/admin.css`)까지 끝. 다섯 번째 세션: **첫 화면 디자인**, **접속 안내지**(인쇄 양식 — 코트마다 부심·전광판·기록원 세 조각), **화면 용어 정리**(PRD 머리 '화면 용어' 줄 — 프리셋 → 규칙, 운영자 → 기록원 등) — 운영 배포·공유 매뉴얼 재게시까지 끝. 그 뒤 '대회 종료' 탭·규칙 탭 [규칙 만들기]·탭 흐름 순서·경기 목록 양식의 규칙 안내(배포됨), **기록원 화면 디자인 개선**(`operator.css` 전면 — 배포됨). 여섯 번째 세션(2026-10-07): **점수 판 가운데 정렬·감점 타일**(`scorePanel`·`operator.css` — 사용자 요청, 매뉴얼 사진 다시 찍음, 배포됨). 이어서 **규칙 만들기 창 개선**(고르는 창 꼬리표·다른 값 강조, 편집 창 네 묶음·칸 단위 오류·'바뀜'·붙는 단추 — `admin-presets.js`·`admin-view.js`·`admin.css`, 매뉴얼 사진 33장, 배포됨·공유 매뉴얼 10판). 2026-12-02: 기록원 직접 입력을 머리 줄의 켜고 끄는 단추로, **노트북 한 대 운영**(PRD F-67, 구현 결정 K23 — TV 전광판 창을 기록원 권한으로) — 배포됨 `b0e55653`·공유 매뉴얼 11판. 같은 날 이어서(배포 전): 엑셀(.xlsx) 경기 목록 올리기(F-03 C-135), **명단으로 대진 짜기·승자 자동 진출**(PRD F-09, C-136~C-140 — 체급·토너먼트·코트 자동, 미리보기에서 자리·코트 바꾸기, 경기 목록 양식 CSV·엑셀로 내려받기, 3·4위전 선택, 단체전 대진(명단의 '팀' 칸, 2~5명), 4명 조 토너먼트, 이전 `0003_bracket.sql` — 배포 전에 `migrate:remote` 먼저).
- git 저장소(main, 원격 github.com/gcinhak/gvcs-tkd-scoreboard-cf 비공개). 커밋은 사용자가 시킬 때 한다 — 사용자가 2026-10-06 "커밋하고, 이어서 진행"으로 마일스톤별 커밋을 시켰다.
- 계획 끝의 '구현 결정' K1~K23(PRD가 정하지 않아 구현에서 정한 것)은 사용자 확인 끝(K1~K22 2026-10-06, K23 2026-12-02). Google OAuth 클라이언트 ID 는 받았다(`wrangler.jsonc`).
- 남은 PRD 항목: §14.2(대회를 준비할 때 정할 4건 — 구현을 막지 않는다), §14.1(규칙 확인 필요 — 처리 방식은 정해 둠), §14.3(현장 실측).

## 다음 할 일

1. 계획된 구현은 다 끝났다. 사용자 지시를 받아 진행한다(열린 항목은 `docs/HANDOFF.md` 2절 — 현장 점검은 사용자가 추후에).
2. 모든 Task는 PRD §13의 TC·C를 시험으로 먼저 옮기고(RED) 구현한다(GREEN). 시험 이름 앞에 TC·C 번호를 붙인다.
3. 구현 중 PRD와 어긋나는 점은 코드로 우회하지 않고 계획 끝 '구현 결정'에 적어 사용자 확인을 받는다.

## 명령

- `npm test` — 전체 시험(workerd 풀), `npm run test:cov` — 커버리지(`public/shared` 90%, 나머지 80%)
- `npm run test:e2e` — 화면 종단 시험(Playwright, 설치된 Chrome, `.dev.vars` 필요)
- `CLOUDFLARE_ACCOUNT_ID=<CLOUDFLARE_ACCOUNT_ID> npm run deploy` — 운영 배포, `npm run migrate:remote` — 운영 이전
- `node scripts/load/run.mjs` — 부하 시험(로컬 wrangler dev 위, 8코트 × 10분 기본)

## 문서

| 경로 | 내용 |
|---|---|
| `docs/HANDOFF.md` | 세션 인계 — 새 세션은 이것부터 |
| `public/manual/index.html` | 사용자 매뉴얼 원본(앱 `/manual/`). `docs/MANUAL.md` 는 `node scripts/manual/build.mjs` 가 만든다(직접 고치지 않음). 사진 다시 찍기 `node scripts/manual/capture.mjs` |
| `docs/plans/2026-10-06-tkd-m1-m7.md` | 구현 계획 — 아키텍처, 제약, 마일스톤 M1~M7, 구현 결정 K1~K22 |
| `docs/PRD.md` | 요구사항. 번호 체계: Q(질문 결정), D(기본값), R(규칙), T(시계), S(동기화), J(다중 심판 판정), F(기능, [MVP]/[이후]), N(비기능), C(점검 사항), TC(시험 사례) |
| `docs/research/wt-rules-research.md` | WT 2026-06-01 현행 규칙 검증 — 조항 번호·쪽수·원문 인용, KTA와의 차이, 문서 안의 불일치 |
| `docs/research/systems-commercial.md` | KPNP·Daedo 등 상용·공인 장비 조사 |
| `docs/research/systems-opensource.md` | GitHub 오픈소스 10종·앱 조사(함정 목록 포함) |
| `docs/research/sources/` | WT 현행 규칙·개정 대비표(2026-01, 2026-06), KTA 2026 규칙 PDF |

## 지켜야 할 것

- 사용자에게는 한국어로 쓴다. 문서도 한국어.
- **선수 이름·소속은 학생 개인정보다.** 리포·로그·테스트·문서에는 합성 이름만 쓴다.
- 규칙 값은 코드에 박지 않고 프리셋(PRD §5.6)으로 둔다. WT 규칙은 2026년에만 두 번 바뀌었다.
- 화면·매뉴얼·서버 오류 문구는 개발 용어 대신 일반적인 태권도 용어로 쓴다(PRD 머리 '화면 용어' 줄 — 사용자 요청 2026-10-06). 코드 식별자·주소는 그대로.
- 규칙 원문으로 확인하지 못한 것은 "확인 필요"로 표시하고 PRD §14.1에 모은다. 추측으로 메우지 않는다.
- 문서 형식과 학교 앱 관례(CF Worker + D1, 바닐라 JS, `*.gvcs.site`)는 형제 프로젝트를 따른다: `~/dev/projects/gvcs-signage-cf/docs/PRD.md`, `~/dev/projects/gvcs-std-photo-cf/docs/PRD.md`.
- PRD를 고친 뒤에는 번호 참조(F-, J-, C-, §)가 모두 정의되어 있는지 확인한다.
