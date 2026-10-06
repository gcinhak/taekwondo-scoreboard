# 여러 기기 부심 채점 — 오픈소스·앱 조사

- 조사일 2026-10-05. 비교 대상: `docs/PRD.md` v0.1(§3.1, §6~§9). 범위: GitHub 오픈소스와, 휴대폰을 부심 채점기로 쓰는 앱·웹 서비스. 공인 장비 업체와 유료 대회 플랫폼은 다루지 않았다.
- 방법: `gh search repos` 검색어 26개 → 저장소 36개의 파일 목록 확인 → 10개 프로젝트(저장소 12개)의 판정·동기화·시계 파일만 `gh api`로 받아 읽음. 코드 실행·설치·가입·로그인 없음.
- 표기: **[코드]** 소스를 직접 읽음 · **[문서]** README·설계 문서·스토어 설명 · **[이슈]** 이슈·PR·커밋 제목 · **[미확인]**. 줄 번호는 조사일의 기본 브랜치 기준이다.
- 읽을 때 주의: 다중 심판 합의를 구현한 저장소는 모두 별 0~1개짜리 개인 프로젝트다. 아래 '관행'은 널리 검증된 표준이 아니라 "서로 독립된 구현들이 같은 값을 골랐다"는 수준의 근거다. 동작은 코드를 읽어 판단했고 실행해 보지는 않았다.

## 1. 프로젝트·앱 요약

| ID | 이름 (주소는 `github.com/` 뒤) | 종류 | 구조 | 라이선스 | 활동성 |
|---|---|---|---|---|---|
| A | TTHaiDuong/Taekwondo-Scoring | WT 겨루기, 부심 휴대폰 합의 | Next.js 15 + Express + socket.io 4.8, 서버 메모리 상태 | 없음 | ★0, 커밋 10개, 2026-08-15 |
| B | CY-Cheung/TKD-scoreboard | WT 겨루기, 부심 휴대폰 합의 | React + Firebase RTDB(자체 서버 없음). 판정은 부심 기기의 DB 트랜잭션 | 없음 | ★1, 커밋 306개, 2026-08-14, CI 있음 |
| C | ChiranandanTM/kyorugicore-scoreboard, kyorugicore-score-app | 〃 | React + Firebase RTDB. 판정은 전광판 기기와 '리더 부심' 기기 | 없음 | ★0, 2026-06-21 |
| D | MickCrozier/TKD-Score-Server, TKD-Score-Web | 〃 (2014년 규칙) | Sails 0.11 + socket.io + AngularJS, 서버 판정 | AGPL-3.0 | ★0, 포크 3, 2015-09 |
| E | liamstrilchuk/taekwondo-scoring | 〃 (PC 1대 + 키보드로 인식되는 버튼) | 브라우저 단독 | 없음 | ★0, 2024-03 |
| F | 411432043-spec/taekwondo-scoreboard | 〃 | Express + HTTP 폴링(100ms). 판정은 운영 콘솔 브라우저 | 없음 | ★0, 2026-09-24 |
| G | Omartkd/Arbitraje_Taekwondo | 〃 | Express + socket.io, 전역 상태 1개 | 없음 | ★0, 2025-05 |
| H | axelboc/taekwon | ITF 겨루기(부심별 누적, 합의 없음) | Node + Primus/SockJS + NeDB | CC BY-NC-SA 4.0 | ★6, 이슈·PR 61번까지, 2017-09 |
| I | A1exanderShin/tkd-judge | ITF 겨루기 | Go + WebSocket 허브 | 없음 | ★0, 2026-01 |
| J | kbtaekwondo2004-sys/Advance-TKDscorer | 부심 앱(Expo) + 중계 서버 | socket.io | 없음 | ★0, 2026-08-17 |
| R | 참고: irzinfante/tkd-scoreboard(Rust, GPL-3.0, ★12, 2024-09) · kyorbit/platform(AGPL-3.0, ★1, 2026-09) · mikewongtkd/freescoretkd(GPL-2.0, ★14, 2026-05) · mikewongtkd/pilseungfighter(MIT, 2025-12) | 운영자 1인 전광판·대회 도구 | — | — | 다중 심판 겨루기 합의 코드 없음 |
| M1 | sparMaster Scoring (apps.apple.com/us/app/sparmaster-scoring/id733878876) | iOS·Mac 앱 | iPad/Mac 본체 + iPhone 리모컨, 같은 Wi-Fi | 유료 $15.99 | v5.3.1, 평점 5.0(7건) |
| M2 | TKD Scoring Wi-Fi | 서버(Android·PC) + 부심(Android·iOS) | 같은 Wi-Fi, 원격 전광판은 IP 멀티캐스트 | 부심 5대 $100(2015년 글) | 현재 상태 [미확인] |
| M3 | Total TKD+ (total-tkd-sparring.herokuapp.com) | 부심 앱 + 웹 전광판 | 인터넷 서버, 링 만들기·참가 | 무료 | 평점 5.0(2건) |
| M4 | Total TKD Scorer · Taekwondo Masterkit · Fitofan Touch | — | — | — | 대상 아님 또는 [미확인] (§2 M) |

검토 뒤 제외(다중 심판 합의 코드 없음): realsbd/tkd-scoring-app, noeyiue/tkd_scoring, walv/TaekwondoScoring, juliik12/Taekwondo-Scoreboard, n0xgg04/taekwondo-scoreboard(+socket-handler). 한국어 검색어(`태권도 전광판`·`태권도 채점`)는 0건이었다.

## 2. 프로젝트별 확인 내용

①~⑨는 요청서의 확인 항목 번호다(① 합의 ② 동기화 ③ 끊김 ④ 시계 ⑤ 화면 ⑥ 규칙 ⑦ 테스트 ⑧ 실제 문제 ⑨ 재사용).

### A. TTHaiDuong/Taekwondo-Scoring — [코드]
- ① 합의(`src/server/services/score.ts`): 표의 키가 `courtId|side|pointType`(L78-84) → 같은 버튼끼리만 묶인다. 첫 표가 열리면 서버 타이머 `setTimeout(…, config?.pendingVoteMs || 1000)`(L100-118). 기준은 서버가 받은 시각이고 기기 시각은 보내지 않는다. `pending.voters.size >= (config?.voteThreshold || 2) && !pending.scoreEvent`이면 **즉시** 가산(L136-145)하고, 표는 창이 끝날 때까지 남아 세 번째 부심을 흡수한다. 같은 부심의 재입력은 `if (pending.voters.has(judgeId)) return`(L133)으로 버린다.
- ① 회전: 부심 화면에는 1·2·3 버튼뿐이고 같은 버튼을 `pressBufferMs || 400`ms 안에 두 번 누르면 회전으로 합친다(`mergeCombos` L36-60, L256-311). 그래서 몸통·머리를 한 번 누르면 400ms를 기다린 뒤에야 표가 열린다(주먹만 즉시, L292). 별도 떨림 방지는 없다.
- ① 시계 연동: 새 표는 `!timer || timer.isRunning`일 때만 열린다(L99). 이미 열린 표에는 정지 뒤에도 합류할 수 있다(L132-134) — '열린 표에 한한 유예'.
- ② socket.io(websocket 전용). 상태는 서버 메모리 Map이고 저장하지 않는다. 순번·입력 ID·중복 제거 없음. 화면이 총점을 스스로 계산한다(`src/components/UseScore.ts` L19-22).
- ③ 서버 `pingInterval: 25000, pingTimeout: 60000`(`src/server/server.ts` L74-75) → 끊김을 길게는 85초쯤 모른다. 클라이언트는 1~5초 간격으로 무한 재접속(`src/scripts/global-client-io.ts` L37-40). 심판 식별이 `socket.id`라(`score.ts` L386, `src/server/services/match.ts` L257-266) 재접속하면 다른 심판이 되고 번호가 다시 매겨진다. 끊긴 동안의 `socket.emit`(`src/components/Judge.tsx` L491)을 막는 코드가 없어 socket.io 기본 동작대로 재접속 때 전송된다. 전광판 훅은 방 가입을 첫 접속에만 한다(`socket.once("connect")`, `UseScore.ts` L41) → 재접속 뒤 갱신이 끊길 수 있다(코드 읽기로 추론). 토큰 재가입(`judge:rejoin`)은 클라이언트에만 있고 서버 처리기를 찾지 못했다.
- ④ 서버가 센다. `startAt = Date.now()`와 `remainingMs`를 두고 50ms마다 남은 시간을 방송하며(`src/server/services/timer.ts` L82-102) 화면은 받은 값을 그린다. 보정은 정지 중에만 된다(L139-141). 만료 때 `isRunning = false`로 바꾸지만 `timer:isRunning:update`를 보내지 않는다(L95-101).
- ⑤ 부심: 색마다 1·2·3 세 버튼, 가로 고정·전체 화면, `onPointerDown`(L230), 누름 번쩍임 140ms + 클릭음. 운영·추적 화면에 부심별 표시등(누르면 노랑, 인정되면 초록 — `src/components/JudgePress.tsx` L101-104).
- ⑥ 3전다승(2승), 득점 1/2/3/4/6, 감점 1점·2점 구분(`src/scripts/match-types.ts` L43-49), 점수차 기본 12·감점 5(L112-118), 동점은 회전 머리 → 회전 몸통 → 머리 → 감점 순(L183-190).
- ⑦ 자동 테스트 없음. ⑧ 이슈 0건. ⑨ 라이선스 없음 → 코드 재사용 불가, 설계 참고만.

### B. CY-Cheung/TKD-scoreboard — [코드]·[문서]·[이슈]
- ① 합의(`src/domain/scoreTransaction.js`): `VOTE_WINDOW_MS = 1000`(L5). 표마다 시각을 저장하고 새 표가 올 때 `voteNow - v.timestamp <= voteWindowMs`인 표만 남긴다(L129-139) → '첫 입력부터'가 아니라 '최신 표에서 거꾸로 1초'. 시각은 `voteNow: Date.now() + globalServerTimeOffset`(`src/Api.js` L18-21, L40) — 서버 수신 시각이 아니라 Firebase 서버 오프셋으로 보정한 기기 시각이다. 일치 조건은 `v.side === side && v.index === index`(L141-143, index 0~4가 1·2·3·4·6점 버튼) → 같은 버튼끼리만. `uniqueSeats.size < 2`면 미인정(L144-148) → 부심 수와 무관하게 2명 고정(자리는 J1~J3). 인정 즉시 가산하고 그 조합의 표를 전부 지운다(L150-156). 같은 기기는 `deviceId` 집합으로 한 번만 센다. 떨림 방지 없음.
- ② 자체 서버 없이 Firebase RTDB. 판정 함수가 **각 부심 휴대폰에서** DB 트랜잭션으로 실행된다(`Api.js` L31-45, 설계 문서 §4 Phase D). 기준 상태는 DB의 `matchLive/{event}/{match}`. 입력 ID·순번 없음.
- ③ 자리 J1~J3를 트랜잭션으로 선점, `onDisconnect(seatRef).remove()`(`src/Pages/Controller/Controller.jsx` L156), 재접속 때마다 다시 등록(L166-172), 5초 하트비트·20초 무응답이면 빈자리(`seatGrab.js` L20·L27). 새로고침하면 자리를 새로 잡는다(토큰 복구는 '계획 중' — `docs/FIREBASE_MULTI_DEVICE_DESIGN.md` §9·§10). 접속 부심이 2명 미만이 되면 전광판이 **단일 심판 모드로 자동 전환**한다(`src/Pages/Screen/refereePresence.js` L19-28, `Screen.jsx` L149-164). 표의 시각을 트랜잭션 함수 안에서 찍으므로(`Api.js` L40) 재실행되면 새 시각이 된다. 끊긴 동안 누른 입력의 처리는 SDK에 맡겨져 있다 [미확인: 실측 안 함].
- ④ DB에 `timer`(남은 **정수 초**)·`isPaused`·`lastStartTime`을 두고 화면마다 `timer - floor((now - lastStartTime)/1000)`를 계산한다(`src/Pages/Screen/matchTimer.js` L10-13). `now`는 각 기기의 `Date.now()`다(L8 주석 "not server offset"). 정지할 때 경과를 초 단위로 버린다(L64-73). 만료는 전광판 기기의 rAF 루프가 판정해 DB에 쓴다(L43-49, `Screen.jsx` L264-276) → 전광판이 닫히면 라운드가 끝나지 않는다(설계 문서 §9 "大螢幕關閉 | 無 hostStatus 警示〔計劃中〕"). 계시 60초는 `startedAt`을 공유한다(`Api.js` L136-139).
- ⑤ 부심: 색마다 5버튼(바깥 열 6·4·1, 안쪽 열 3·2 — `controllerScoreActions.js` L6-49), 가로 고정, `onClick`. 득점이 인정되면 모든 부심 기기가 진동한다(`Controller.jsx` L326-336). 전광판: 이름·점수·감점·라운드 승·시계·투표 기록·부심 끊김 알림. 운영: Space로 시작/정지, 수동 가감·승자 선언·계시·기술카드/IVR 패널.
- ⑥ `POINT_WEIGHTS [1,2,3,4,6]`, 점수차 15, 감점 5, 2선승, 라운드 90초(`src/domain/defaultRules.js` L6-14) — 2026년 값 반영. 마지막 10초 2점은 운영자가 고르는 `gamjeomAvoiding`(`scoreTransaction.js` L48-56). 점수차·감점 한도에 닿으면 시계를 멈추고 사유(PTG/PUN)만 띄우며 승자는 사람이 선언한다(L77-110). 동점: 회전 점수 합 → 머리(3·6점) 횟수 → 몸통(2·4점) 횟수 → 주먹 → 감점 적은 쪽(`src/domain/matchRules.js` L47-66).
- ⑦ vitest 단위 테스트 파일 50개 남짓(판정 `scoreTransaction.test.js` 381줄, 시계 `matchTimer.test.js`, 자리 `seatGrab.test.js`), Firebase 에뮬레이터 보안 규칙 테스트, GitHub Actions(`npm test`·build·rules). 통합·E2E는 계획서(`docs/archive/4_Test_Plan.md` §5)만 있다.
- ⑧ [이슈] 유령 자리 수정이 반복됨("Fix J1 ghost connection", #16 "Fix seat reclaim: vacated J2 no longer skipped for J3", "Clear corner-judge seats when phone browser closes"), 삼성 기기 진동(#11, vibrate 인자 형식 수정), 데이터 도착 순서 때문에 전광판 공백(#36), 접속 때 경기 상태를 덮어씀("prevent overwriting match status on login"), 한 경기를 두 코트에 올리면 점수·시계가 섞임(#40).
- ⑨ 라이선스 파일 없음 → 코드 재사용 불가. 활동은 활발하다. 판정 함수의 형태와 테스트 구성은 참고 가치가 크다.

### C. ChiranandanTM/kyorugicore-scoreboard + score-app — [코드]
- ① `SYNC_WINDOW = 5000`ms(`kyorugicore-scoreboard/src/store/useMatchStore.js` L233). 그룹 키 `${s.player}__${s.points}__${s.action}`(L244) → 같은 버튼끼리만. 시각은 부심 기기의 `timestamp: Date.now()`를 보정 없이 쓴다(`kyorugicore-score-app/src/pages/ScoringUI.jsx` L270). 첫 표와 마지막 표의 차이가 창 이내여야 한다(L269-273). 인원은 등록 부심 수가 1이면 1명, 2면 2명, 3 이상이면 2명(L271-273). 10초 지난 표는 삭제(L264), 시계가 멈춰 있으면 판정하지 않는다(L266).
- ② 표를 RTDB `rooms/{id}/submissions`에 넣으면 전광판 기기와 '리더 부심'(ID 정렬 첫 번째, `ScoringUI.jsx` L294-301) 기기가 **각자** 검증한다. 이중 가산을 막으려고 트랜잭션으로 표 묶음을 선점한다(L297-304, 주석 "If two clients (scoreboard + referee lead device) both try to award the same group…").
- ③ 끊김 처리 코드 없음. ④ 전광판 기기에서 `setInterval(…, 1000)`으로 `timerTime - 1`(L613-616).
- ⑤ 부심: 영역을 누르면 머리 3·몸통 2·주먹 1, 쓸어 넘기면 머리 5·몸통 4(`ScoringUI.jsx` L14-19). 터치 뒤 합성 클릭의 이중 입력을 500ms 동안 막는다(L143-145).
- ⑥ 머리 회전 5점(2026년 미반영), 점수차 12에 닿으면 **자동으로 라운드 승자 선언**(L617-619), 감점 5도 자동(L505-506). ⑦ 테스트 없음. ⑧ 이슈 0건. ⑨ 라이선스 없음.

### D. MickCrozier/TKD-Score-Server + TKD-Score-Web — [코드]
- ① `agree` 기본 2, `scoreTimeout` 기본 1000ms(`api/models/Mat.js` L109-117). 선수별 버퍼 하나에(부위 구분 없음) 첫 표가 들어오면 서버 `setTimeout` 시작(L571-574), 같은 심판은 한 번만(L656-662), **창이 끝날 때** 판정한다(L577-628). 표가 `agree` 이상이면 가장 낮은 점수를 주고, 같은 점수가 `agree` 이상이면 그 점수를 준다(L601-624, 주석 "Set the score to be awarded as the lowest value given (just in case they don't all agree…"). `judgeTurning`을 켜면 회전으로 누른 심판 수가 `agree` 이상일 때만 회전을 인정한다(L581-590) — **부위와 회전을 따로 세는 유일한 구현**. 끄면 운영자가 `registerTurn`으로 표시한다(L508-525).
- ② Sails + socket.io, 서버 DB + 메모리 타이머. ③ 재접속 처리 코드를 찾지 못함 [미확인]. ④ 서버의 `timer-stopwatch`가 틱마다 `roundtime`(ms)을 방송(`api/services/MatService.js` L45-64).
- ⑤ 부심: 좌우 반분, 위 Head·아래 Body 두 영역(`app/Mat/views/template-judge.html`), 회전은 더블탭(`app/Mat/MatModule.js` L614-615). ⑥ 2014년 규칙(몸통 1, 머리 3, 회전 3·4).
- ⑦ mocha 통합 테스트(`test/integration/Mat.spec.js`): "2 judge scoring 2x BT (= 2 points)"(L66), "1xB and 1x BT (= 1 point)"(L111), "2x H with 1 late (= 0 points)"(L156), "should countdown, pause, then continue"(L309), "independant control over different mats"(L337). 실제 `setTimeout`으로 기다린다(L88-101).
- ⑧ 코드 주석 "CAN'T USE the 'mat' var here - it's the mat from a second ago! Get it from the db again"(L633-634). ⑨ AGPL-3.0, 10년 넘게 중단 → 재사용 부적합.

### E. liamstrilchuk/taekwondo-scoring — [코드]
- ① PRD의 '묶음'과 가장 가깝다. 색별 `scoringWindows` 목록의 각 창이 `{firstPressed, judges[], hasScored, points}`다(`match.js` L167-175). 새 입력은 "아직 안 끝났고, 점수가 같고, 이 부심이 아직 안 누른" **가장 오래된 창**에 들어가고(L145-161) 없으면 새 창을 연다. `judgesToScore`(기본 3명 중 2명)에 닿는 즉시 가산하고 `hasScored`로 중복을 막는다(L177-185). 같은 부심의 재입력은 다음 창이 된다(연속 타격). 창 길이 기본 2초(`app.js` L43-54), 시각은 채점 PC의 `Date.now()`.
- ② PC 한 대, 부심 기기는 키보드로 인식되는 버튼이고 부심·색·점수별 키를 지정한다(`app.js` L59-66) — PRD F-46과 같은 방식. ④ 50ms마다 `Date.now()` 차이를 누적(`match.js` L22-26). ⑥ 점수차 12. ⑦ 테스트 없음. ⑨ 라이선스 없음.

### F. 411432043-spec/taekwondo-scoreboard — [코드]
- ① `consensusWindow: 1.0`초, `minConsensusJudges: 1`(기본값이 1이라 2로 바꿔야 합의가 됨), `pointLockoutTime: 1.5`초(`app.js` L49-52). 판정은 운영 콘솔 브라우저의 `checkConsensus`(L888-960): 부심별 최근 누름 시각(콘솔이 받은 시각)을 창과 비교(L910-922), 인정 뒤 `consumed` 표시(L940-942), 같은 색은 1.5초 잠금(L903-907, 주석 "prevent double-hitting the same target/kick").
- ② 휴대폰이 `GET /api/press?judge=&color=&points=`(`server.js` L18-24) → 콘솔이 100ms마다 `/api/poll`(`app.js` L776). 인증 없음, 전역 상태 1개. ⑤ 휴대폰: 색마다 1~5점 버튼 다섯 줄(`mobile.html` L264-320), 진동 80ms. ⑥ 머리 회전 5점. ⑦ 테스트 없음.

### G. Omartkd/Arbitraje_Taekwondo — [코드]
- ① 기기가 보낸 `timestamp`를 그대로 믿는다. 서버 시각과 5초 넘게 차이 나면 버리고(`server.js` L78-80), 첫 표와 마지막 표의 기기 시각 차가 5000ms 이내이고 `clienteId`(socket.id)가 다르면 인정(L92-95). 버퍼가 팀별 하나(`anotacionesTemporales[equipo]`)라 기술이 달라도 합쳐지고 점수는 나중에 누른 쪽 값이 된다(L73-100, L125-129). `timeoutId`는 전역 하나(L61, L116). ⑥ 머리 회전 5점. ⑦ 테스트 없음.

### H. axelboc/taekwon (ITF) — [코드]·[문서]·[이슈]
- ① 부심마다 따로 누적(시간 창 합의 없음). 부심이 자기 입력을 되돌리는 Undo가 있다(`app/corner-judge.js` L92-94).
- ② Node + Primus(SockJS) — Socket.IO에서 바꿈(이슈 #1). NeDB에 저장하고 사용자를 DB에서 복구한다(`app/user.js` L15-16).
- ③ 쿠키 `id`로 식별(`clients/shared/io.js` L22·L150), 재접속 간격 상한 5초·1만 회(L28-31, 이슈 #31 "keep retrying forever"), 끊긴 부심이 있으면 경기 시작을 막는다(이슈 #10).
- ④ 시계를 운영자 브라우저가 `setInterval(tickFunc, 1000)`으로 세고 몇 초마다 서버에 저장한다(`clients/jury-president/timer.js` L46-49, L79-80). 0이 되면 그 브라우저가 종료음을 낸다(L61-64). 오류·오프라인이면 시계가 멈춘다(L28-30).
- ⑦ mocha, `_computeOverallWinner` 4건뿐(`test/match.js`).
- ⑧ [이슈] #38 두 탭에서 세션 복구와 소켓 접속이 경합(미해결), #3 세션 복구 뒤 상태 이벤트가 전달되지 않음, #8 Firefox Android에서 더블탭이 한 번만 인식됨(→ click 대신 touchstart), #29 Android Chrome에서 종료음이 안 남, #43 한 링의 설정 변경이 다른 링에도 적용됨(미해결).
- [문서] README L213-236: 기기는 항상 깨어 있고 잠금 해제, Wi-Fi 절전 금지, 충전, URL 직접 입력은 느리고 틀리기 쉬움, 의자 밑에 종이 채점표·깃발을 두고 장애 때 행동을 미리 정함. L126: 시계가 0이 된 뒤 "if possible after a short delay so that the Corner Judges have enough time to input their last scores" End를 누름.
- ⑨ CC BY-NC-SA 4.0(비영리·동일조건) → 코드 재사용 부적합.

### I. A1exanderShin/tkd-judge (ITF, Go) — [코드]
- ① 합의 없음. 입력마다 총점과 부심별 점수에 바로 더한다(`internal/fight/scoreboard.go` L23-43). 떨림 방지 `AntiClick: 300ms`(`internal/config/config.go` L16)와 서버 시각 기준 `CanScore`(`internal/judges/judges.go` L27-39)가 있으나 호출부를 찾지 못했다.
- ② 이벤트 루프 하나가 이벤트를 차례로 처리하고 매번 전체 스냅샷을 방송, 접속 때도 스냅샷(`internal/ws/hub.go` L59-75, L121-126, L154). 메모리 상태.
- ④ 서버 `time.NewTicker(time.Second)`로 `remaining -= time.Second`(`internal/fight/timer.go` L32-38) → 정지하면 진행 중이던 1초 미만이 사라진다. 정지 상태에서 Start하면 `roundTimer.Reset()`(`internal/discipline/fight_discipline.go` L192-197) → 라운드 중 정지 뒤 재개가 시계를 처음으로 돌린다(정지와 '다음 라운드 대기'가 같은 상태).
- ⑦ 테스트 파일 0개. [문서] README "Нет ролей и авторизации"(역할·인증 없음).

### J. kbtaekwondo2004-sys/Advance-TKDscorer — [코드]·[문서]
- 공개 서버는 `score`를 방(코트 코드)으로 중계만 한다(`server/server.js` L32-38). 합의 로직은 공개 코드에 없다 [미확인].
- 부심 앱(`App.js`): socket.io `reconnectionAttempts:Infinity, reconnectionDelay:800, reconnectionDelayMax:3000, timeout:5000`. +2·+3 버튼을 위로 쓸면(`dy<=-30`) +4·+6. 4자리 코트 코드 + QR 접속.
- [문서] 변경 이력 v1.6.4~v1.7.2 아홉 개 가운데 여섯 개가 버튼 크기·간격·겹침·좌우 배치 수정이다(v1.7.0에서 홍을 왼쪽으로 바꿨고 README v1.7.1 절은 청 왼쪽 유지라고 적는다).

### R. 참고 프로젝트
- irzinfante/tkd-scoreboard: 운영자 1인 3전다승 전광판(2022년 규칙). [이슈] #4 양 선수가 모두 감점 5회(한쪽은 휴식 첫 5초 안에 다섯 번째)가 되면 항상 홍이 라운드 승자로 나오던 버그, #2 유효타 수 기준 삭제.
- kyorbit/platform: `hitCooldown = 300`(`src/features/app/lib/scoreboard/hit-types.ts`), `setInterval(() => tickRef.current(10), 10)` 시계(`src/features/app/hooks/use-timer-tick.ts` L17), 체력바 표시. 단일 운영자.
- mikewongtkd/freescoretkd: 겨루기 다중 심판 판정 코드는 없다(Olympic 모듈은 등록 처리뿐이고 여러 파일이 0바이트). 접속 감시(`trunk/backend/lib/FreeScore/Client/Ping.pm`)는 참고할 만하다 — 핑 간격 30→15→5→1초 가변(L32), 못 받은 핑 수로 strong/good/weak/bad/dead 분류(L85-95), 퐁의 시각 차 평균으로 기기별 `timedelta` 추정(L113-128).
- mikewongtkd/pilseungfighter: 자체 규칙(인상 채점). 프로토콜 메시지를 JSON 스키마로 검증하는 jest 테스트(`qa/tests/psfcp.js`).

### M. 앱·웹 서비스 — [문서] (설치·가입 없이 스토어 설명·포럼만 봄)
- **sparMaster Scoring**(iOS·Mac, $15.99): 설정 항목에 "number of judges (1 to 4)", "number of judges required for score (for 4 judge configuration)", "duration of scoring window (1 to 2 seconds)". 3전다승 지원(5.0.0, 2022-12-07), 5.3.0(2025-11-13)에 "3 point technical score for spinning kicks to the head". 평점 5.0(7건), 보이는 리뷰에 불만 없음(한 리뷰가 설치 30분 언급). 창의 기준 시각·끊김 처리 [미확인].
- **TKD Scoring Wi-Fi**: 탭 = 발차기·주먹, 쓸기 = 회전. 원격 전광판은 "requires IP Multicast support. It may not work for all Android devices… you have to enable Multicast in your Mobile, Access Point and/or your Firewall"(스토어 설명 사본). 포럼 MartialTalk 2015-12-21 글: 점수값을 바꿀 수 없음, "the remote display app is a little buggy. Sometimes you have to exit the app and restart it to get it to sync back up with the score."
- **Total TKD+**(무료): 부심 기기 여러 대 + 웹 전광판("START A NEW RING" / "JOIN A RING"). 합의 방식·시간 창은 공개 설명에 없다 [미확인].
- Total TKD Scorer(무료): "Not intended for in-person, full-sized tournaments. Currently no feature for real time syncing…" → 대상 아님. Taekwondo Masterkit(Android, 무선 키보드 다중 심판): 스토어 페이지 404, 검색 요약만 [미확인]. Fitofan Touch: 유료 대회 시스템용 리모컨 → 범위 밖.

## 3. 따라야 할 구현 관행

| # | 항목 | 구현들이 고른 방식·값 | PRD |
|---|---|---|---|
| 1 | 인정 창 길이 | 1.0초가 다수: A 1000ms, B 1000ms, D 1000ms, F 1.0초. M1은 1~2초 설정, E는 2초. C·G의 5초는 기기 시각을 보정 없이 쓰는 구현이다 | D5·§5.6과 일치(기본 1.0초, 0.5~2.0초) |
| 2 | 창의 기준 | 받는 쪽(서버·판정 기기)의 시각, 첫 입력부터 고정 창: A·D·E·F | J-01·J-12와 일치 |
| 3 | 인정 인원 | 2명 기본: A·B·D·E. M1은 4명일 때 필요 인원을 설정으로 둔다 | D6·J-05와 일치 |
| 4 | 인정 시점 | 정족수에 닿는 즉시: A·B·E·F. 창 끝에 판정하는 D는 모든 득점이 1초 늦다 | J-02와 일치 |
| 5 | 인정된 묶음 유지 | 창이 끝날 때까지 남겨 늦은 표를 흡수: A(표 유지), E(`hasScored`), F(`consumed` + 색별 잠금) | J-01 예시 1과 일치 |
| 6 | 일치 단위 | 같은 버튼(같은 점수)끼리만: A·B·C·E·F | D7과 다름 → §5 나-1 |
| 7 | 부심 한 명 한 번 | 모든 구현 | J-01과 일치 |
| 8 | 입력 받는 때 | 시계가 가는 동안만: A·B·C | J-07·F-41과 일치(유예는 PRD가 더 낫다) |
| 9 | 규칙값 | 설정으로 분리: B `resolveMatchRules`, D 모델 속성, M1 설정 화면 | §5.6·F-02와 일치 |
| 10 | 조기 종료 | 시계를 멈추고 사유만 표시, 승자는 사람이 확정: B | D16과 일치 |
| 11 | 재접속 | 포기 없이 재시도, 간격 상한 3~5초: A(1~5초), J(0.8~3초), H(5초) | S-21과 일치 |
| 12 | 자리 | 번호 자리를 서버(DB)에서 원자적으로 선점하고 하트비트로 유지: B(5초 주기, 20초 만료). 끊긴 부심이 있으면 시작 차단: H | F-14·F-51·S-26과 일치(수치는 §5 가-5) |
| 13 | 부심 화면 | 가로 고정·전체 화면·색 좌우 분할(A·B·C·D·J), 손이 닿는 순간 처리(`pointerdown`·`touchstart` — A, H 이슈 #8), 즉시 번쩍임·소리(A) | F-42·F-44와 일치 |
| 14 | 판정 가시화 | 부심별 누름·인정 표시등(A·C·F) 또는 투표 기록(B) | F-55에 일부 → §5 가-1 |
| 15 | 서버 처리 | 이벤트를 하나씩 처리하고 변경마다 전체 스냅샷, 접속 때 스냅샷: I | S-01·S-02·S-22와 일치 |
| 16 | 테스트 | 시각을 인자로 받는 순수 함수 + 단위 테스트 + CI: B | §6 |
| 17 | 접속 | QR(B·F·J), 짧은 코트 코드(J 4자리) | F-10과 일치 |

## 4. 함정과 약점

| # | 함정 | 근거 | PRD가 막는가 |
|---|---|---|---|
| 1 | 기기 시각을 그대로 믿는다 → 창을 5초로 넓히게 되고, 시계가 틀린 기기의 입력은 통째로 탈락하거나 엉뚱하게 묶인다 | C `ScoringUI.jsx` L270, G `server.js` L78-95 | **부분.** J-12가 창은 서버 시각으로 잰다. 그러나 J-13은 "기기에서 누른 시각"으로 늦은 입력을 가르므로 같은 함정이 남는다 → §5 가-4 |
| 2 | 인정 직후 표를 지워서 세 번째 부심의 늦은 표가 다음 타격의 첫 표가 된다 → 다음 타격은 1명만 눌러도 인정 | B `scoreTransaction.js` L154-156 (코드 읽기로 추론) | 막음(J-01·예시 1). 다만 창이 끝난 뒤 도착한 표는 PRD에서도 같은 씨앗이 된다 → 창 길이는 측정으로 정한다(§5 나-3) |
| 3 | 창 안의 같은 부심 재입력을 버려서 1초 안의 연속 득점을 놓친다 | A `score.ts` L133, D `Mat.js` L656-662 | 막음(J-01·예시 6). 반대 위험은 §5 나-3 |
| 4 | 유예가 없어 정지 직전 타격을 늦게 누르면 사라진다 | B `controllerMatchView.js` L15-20, C L266. H는 운영자가 손으로 기다림(README L126) | 막음(J-07·J-08) |
| 5 | 끊김을 늦게 안다(최대 약 85초) | A `server.ts` L74-75 | 막음(S-20, 3초) |
| 6 | 심판을 연결(socket.id)로 식별 → 재접속하면 다른 심판이 되고, 한 창에서 같은 사람이 두 표가 될 수 있다 | A `score.ts` L386·`match.ts` L257-266, G L92 | 막음(F-13·F-14·S-23). '한 묶음 한 번'을 자리 번호로 세는지 테스트 필요 |
| 7 | 끊긴 동안 누른 입력이 재접속 때 몰려 들어온다 | A·J: socket.io 기본 버퍼링을 막는 코드 없음. B: 표 시각을 재실행 때 새로 찍음(`Api.js` L40) | 막음(D10·J-13·§7.4) |
| 8 | 접속 부심이 줄면 자동으로 1인 판정으로 바뀐다 → 한 명의 누름이 곧 득점 | B `refereePresence.js` L19-28·`Screen.jsx` L149-164, C L271 | 막음(J-06·S-26) |
| 9 | 유령 자리: 나간 기기가 자리를 계속 차지하거나 하트비트 경합으로 반쪽 자리가 생긴다 | B 커밋·PR 5건(§2 B ⑧) | 대부분 막음(F-14). '끊긴 자리'로 보는 시점의 값이 없다 → §5 가-5 |
| 10 | 시계를 정수 초로 저장해 정지할 때마다 1초 미만이 사라진다 | B `matchTimer.js` L64-73, I `timer.go` L32-38. 틱 감산은 C·H·kyorbit | **부분.** §7.2의 0.1초 목표는 있으나 '밀리초 저장, 정지 때 절삭 금지'가 명문에 없다 |
| 11 | 화면이 자기 시계로 남은 시간을 계산한다 → 기기 시계 차만큼 화면이 어긋난다 | B `matchTimer.js` L8-13(득점 표에는 오프셋을 쓰고 시계에는 안 씀 — `Api.js` L35 "existing quirk") | 막음(S-04) |
| 12 | 한 화면이 만료를 판정한다 → 그 탭이 닫히거나 끊기면 라운드가 끝나지 않거나 시계가 멈춘다 | B `Screen.jsx` L264-276, C L613, H `timer.js` L28-30 | 막음(D11·T-03·§7.4) |
| 13 | 만료 때 '멈춤' 상태를 알리지 않는다 | A `timer.ts` L95-101 | 막음(T-03). 테스트 항목 |
| 14 | 정지와 '라운드 대기'를 한 상태로 써서 재개가 시계를 초기화한다 | I `fight_discipline.go` L192-197 | 막음(§6.2 상태 구분) |
| 15 | 서버가 짧은 주기로 시계 값을 방송한다 → 코트당 초당 20건, 전송 지연이 곧 시계 오차 | A `timer.ts` L86-102(50ms). D도 틱마다 방송(`MatService.js` L61-64, 주기 [미확인]) | 막음(S-04) |
| 16 | 회전을 더블탭으로 입력 → 한 번 누를 때마다 400ms 대기, 빠른 연속 타격이 회전으로 읽힐 수 있다 | A `score.ts` L256-311, D `MatModule.js` L614-615, H 이슈 #8 | 피함(F-40 다섯 버튼). §13.3-5에서 '세 개 + 회전'을 고르더라도 더블탭은 §7.2의 300ms와 충돌 |
| 17 | 터치 뒤 합성 클릭으로 이중 입력 | C `ScoringUI.jsx` L143-145(차단 코드), H 이슈 #8 | **부분.** F-44는 다중 터치만 다룬다. '누름 한 번 = 입력 한 번' 명문이 없고 J-10(0.15초)이 우연히 가릴 뿐 |
| 18 | 인정 순간을 모든 부심 기기에 진동으로 알린다 → 독립 채점 훼손 | B `Controller.jsx` L326-336 | 막음(D8·F-42) |
| 19 | 모바일 브라우저에서 종료음이 나지 않는다 | H 이슈 #29 | 막음(F-25) |
| 20 | 한 코트의 설정 변경이 다른 코트에 적용, 한 경기가 두 코트에 올라가 점수·시계 공유 | H 이슈 #43, B PR #40 | **부분.** S-06·F-02는 있으나 '한 경기는 한 코트에서만 진행' 검사가 없다 → §5 가-7 |
| 21 | 원격 전광판이 어긋나면 앱을 다시 켜야 맞는다, 망 설정(멀티캐스트)이 필요하다 | M2 포럼 글·스토어 설명 | 막음(S-02·S-22, 인터넷 서버 방식) |
| 22 | 권한 검사가 없어 누구나 시계·설정·점수를 바꾼다 | A 역할 검사 주석 처리(`match.ts` L140-171), F 무인증 `GET /api/press`, I README | 막음(§4.2·N-40) |
| 23 | 상태가 메모리에만 있어 재시작하면 사라진다 | A·F·G·I | 막음(S-05) |
| 24 | 판정 주체가 여럿이라 이중 가산 위험 → 트랜잭션으로 선점해야 한다 | C L297-304 | 막음(S-01, 코트당 서버 상태 하나) |
| 25 | 지연 콜백이 1초 전 상태를 쥐고 있다 | D `Mat.js` L633-634 주석 | PRD 범위 밖 — 구현 계획에서 '창 만료·시계 만료 처리 때 최신 상태를 다시 읽기' |
| 26 | 버튼 배치를 여러 번 고친다(겹침·간격·좌우) | J 변경 이력 6/9건, B "Fix Controller score-button two-line layout" | 대비함(§13.3-5·F-45·N-31) |
| 27 | 양쪽이 모두 감점 한도에 닿으면 승자가 한쪽으로 고정된다 | R irzinfante 이슈 #4 | **막지 못함.** R-22·R-24에 이 경우의 규정이 없다 → §5 가-8 |
| 28 | 점수차에 닿는 즉시 라운드 승자를 자동 확정 → 오인정을 고칠 틈이 없다 | C L617-619 | 막음(D16) |

## 5. PRD와의 차이 표

### (가) 실제 구현에 있는데 PRD에 없는 것

| # | 구현에 있는 것 | 근거 | PRD 현황 → 권고 |
|---|---|---|---|
| 가-1 | 부심별 실시간 표시등(누가 눌렀고 누가 인정에 들어갔는지 그 순간 표시) | A `JudgePress.tsx`, C, F, B 투표 기록 | 사후 이벤트 목록(F-55)과 '마지막 입력 시각'(F-60)뿐 → 운영자 콘솔에 자리별 표시등을 두면 먹통 기기와 혼자 누르는 부심을 바로 안다. 전광판에 띄울지는 대회 방침으로 정한다 |
| 가-2 | 여러 묶음이 열려 있을 때 새 입력이 들어갈 곳: "그 부심이 아직 안 들어간 가장 오래된 열린 창" | E `match.js` L145-161 | 예시 6은 이 규칙을 전제하지만 J-01에 문장이 없다 → 명문화 |
| 가-3 | 연속 입력 제한: 득점 뒤 같은 색 1.5초 잠금(F), 창 안 재입력 무시(A·D). kyorbit·I에는 300ms 상수가 있다(I는 호출부를 찾지 못함) | F `app.js` L903-907, A `score.ts` L133 | 0.15초 떨림 방지(J-10)뿐 → 나-3 |
| 가-4 | 기기와 서버의 시각 차 추정, 접속 등급 | freescoretkd `Ping.pm` L85-128, B `Api.js` L18-21 | J-13이 기기 시각을 쓰면서 보정 방법이 없다 → 절대 시각 대신 "누른 뒤 보내기까지 기기에서 기다린 시간"을 기기의 단조 시계로 재서 싣거나, S-04의 시각 차 보정을 J-13에도 적용한다고 적는다 |
| 가-5 | 자리 유지 수치: 하트비트 5초, 만료 20초 | B `seatGrab.js` L20·L27 | F-14에 "끊긴 자리"의 기준이 없다. S-20의 3초를 그대로 쓰면 순간 끊김마다 다른 기기가 자리를 가져갈 수 있다 → '끊김 표시'와 '넘겨받기 허용'의 기준을 나눈다 |
| 가-6 | 같은 세션의 중복 연결(두 탭)이 문제로 보고됨 | H 이슈 #38(미해결) | 같은 기기·같은 자리로 연결이 둘 붙을 때의 처리가 없다 → 나중 연결 우선, 이전 연결에 통지 등으로 정한다 |
| 가-7 | 한 경기는 한 코트에서만 진행하도록 막음 | B PR #40 | 없음 → F-04의 '다른 코트로 옮기기'와 함께 서버 검사 |
| 가-8 | 양쪽이 모두 감점 한도에 닿는 경우의 처리(버그로 보고되어 수정됨) | R irzinfante 이슈 #4 | R-22·R-24에 규정 없음(R-23·R-24 때문에 실제로 생길 수 있다) → 시스템이 승자를 고르지 말고 '주심 선언 필요'로 제시 |
| 가-9 | 겹친 조작을 한 번만 통과시키는 장치(여러 화면의 동시 마무리를 트랜잭션으로 처리) | B 설계 문서 §3.3. 반면 B의 Space와 D의 `pauseResume`(`Mat.js` L306-353)은 토글 | F-62("겹친 조작은 한 번만")를 지키려면 시작·정지를 토글이 아니라 "정지로 만든다"처럼 결과를 지정하는 명령으로 정의한다 |
| 가-10 | 현장 준비 목록(화면 꺼짐·잠금·Wi-Fi 절전 해제, 충전, 종이 채점표·깃발, 경기 중 장애 때 행동 요령) | H README L213-236 | N-14보다 구체적이다 → 준비 점검(F-51)과 운영자 안내문에 반영 |

### (나) PRD의 설계가 실제 구현들과 다른 것과 그 타당성

| # | 항목 | PRD | 실제 구현 | 타당성·권고 |
|---|---|---|---|---|
| 나-1 | 부분 일치 가산 | 부위가 일치하면 기본 점수, 회전까지 일치하면 두 배(D7) | A·B·C·E·F는 같은 버튼끼리만 인정. 부위와 회전을 따로 세는 선례는 D의 `judgeTurning` 하나(D는 부위가 달라도 낮은 점수를 준다) | 논리는 일관되나 선례가 얇다. 예시 2처럼 점수가 두 번에 나눠 오르는 표시는 어느 구현에도 없다 → 전광판 표시(F-21)와 정정 단위(F-54에서 한 묶음을 한 이벤트로 취소)를 정한다. §13.2-4의 사용자 확인 유지 |
| 나-2 | 창의 기준 | 서버 수신 시각, 첫 입력부터 고정(J-01·J-12) | A·D·E·F와 같다. B는 보정된 기기 시각 + 최신 표 기준, C·G는 기기 시각 그대로 | 타당. J-12의 '기기 시각 검토'에는 B가 선례다(단 B는 재실행 때 시각을 새로 찍어 의미가 흐려진다) |
| 나-3 | 연속 타격 | 같은 부심의 재입력은 다음 묶음(J-01), 떨림 방지 0.15초(J-10) | E와 같다. A·D는 창 안 재입력 무시, F는 1.5초 잠금, B는 제한 없음 | 구현들이 갈리는 지점. 연속 득점을 살리지만 두 부심이 같은 타격을 0.15초보다 길게 두 번씩 누르면 유령 득점이 생긴다 → F-74에 '묶음 안 부심 간 입력 간격'과 '같은 부심의 재입력 간격' 분포를 더해 리허설 자료로 창(D5)·J-10 값을 정하고, '같은 부심 최소 간격' 설정을 검토한다(이 측정은 어느 구현에도 없다) |
| 나-4 | 유예 | 정지 뒤 1.0초 동안 새 묶음도 받는다(J-07) | A는 가는 동안 열린 표에만 합류 허용, B·C는 유예 없음, H는 사람이 기다림 | PRD가 가장 관대하다. 갈려 뒤 타격이 득점될 여지와 맞바꾼 것 → '유예 중 새 묶음 허용'을 설정으로 두거나 리허설에서 확인 |
| 나-5 | 끊김 감지 | 3초(S-20) | 확인한 값은 B 20초, A 최대 약 85초, freescoretkd 가변 | PRD가 훨씬 빠르고 타당. 순간 끊김에 경고·버튼 잠금이 자주 깜박일 수 있다(가-5) |
| 나-6 | 시계 공유 | 상태가 바뀔 때만 '남은 시간 + 기준 시각'을 보내고 화면이 서버 시각 차를 보정(S-04) | A는 50ms마다 값 방송, B는 기기 시계로 계산 | PRD가 낫다. 다만 시각 차 보정을 시계에 쓴 구현이 조사 범위에 없다 → 선례 없이 직접 검증(§6-3) |
| 나-7 | 만료와 버저 | 서버가 만료 때 버저 신호를 보낸다(T-03) | B·C·H는 화면(H는 운영자 브라우저)이 자기 계산으로 0:00을 판정하고, H는 그때 그 자리에서 종료음을 낸다 | 서버 신호는 전송 지연만큼 늦고 화면의 0:00과 어긋날 수 있다. §7.2에 '시계 만료 → 버저' 행이 없다 → 연결 중에는 화면이 예정 시각에 울리고 끊겼을 때만 울리지 않는 방식(§7.4와 양립)을 검토 |
| 나-8 | 부심 취소 | 불가(D9) | 합의형 A~G 모두 취소 없음. Undo는 ITF인 H뿐 | 타당 |
| 나-9 | 동점 처리 해석 | R-31(확인 필요) | A: 회전 머리 횟수 → 회전 몸통 횟수 → 머리. B: 회전 점수 합 → 회전 포함 머리 횟수 → 회전 포함 몸통 횟수. C: 5점 → 4점 → 3점 횟수 | 구현마다 다르다 → '확인 필요'를 유지할 근거 |
| 나-10 | 규칙값 | 프리셋(F-02), 기본 점수차 15·머리 회전 6 | 점수차: A·C·E 12, B 15. 머리 회전: A·B·kyorbit 6, C·F·G 5. M1은 2025-11에 머리 회전 기술 점수 3점 추가 | §13.1-1의 혼선이 실제로 있다 → 프리셋이 필요하다는 근거 |

### (다) PRD가 이미 더 나은 것

| # | PRD 항목 | 구현들의 상태 |
|---|---|---|
| 다-1 | 정족수를 접속 인원에 맞춰 낮추지 않는다(J-06·S-26) | B·C는 자동으로 낮춘다 |
| 다-2 | 끊긴 동안의 입력을 버리고 늦은 입력을 걸러 낸다(D10·J-13) | G가 기기 시각으로 5초 넘은 입력을 버리는 것 말고는 없다 |
| 다-3 | 순번·입력 고유 번호(S-02·S-03), 변경 즉시 저장(S-05), 전체 상태 한 번에 재수신(S-22) | A·F·G·I에는 없고 B·C는 DB에 맡긴다. B의 '데이터 도착 순서로 화면 공백'(#36)도 이 방식이면 생기지 않는다 |
| 다-4 | 자리 기준 세션 복구(F-13·F-14) | B는 '계획 중', A는 서버 쪽이 없다. H만 쿠키로 복구한다 |
| 다-5 | 자동 유예(J-07·J-08) | A만 부분적으로(열린 표 합류) 있고 나머지는 없다 |
| 다-6 | 서버가 세는 시계와 서버 만료(T-03·T-11), 3초 끊김 감지(S-20) | 서버 시계는 A·D·I뿐이다. 끊김 감지는 확인한 값이 20초(B)·약 85초(A)다 |
| 다-7 | 독립 채점(D8) | B는 인정 순간을 부심 전원에게 진동으로 알린다 |
| 다-8 | 점수는 이벤트의 합이고 정정에 사유·이력이 남는다(F-54·F-71) | A·B·C는 숫자(횟수)를 직접 가감한다 |
| 다-9 | 조기 종료는 멈추고 확정을 기다린다(D16) | B는 같고 C는 자동 확정이다 |
| 다-10 | 서버 권한 검사(§4.2·N-40), 코트 독립(S-06), 지연 자체 측정(F-74) | 권한은 B의 DB 규칙과 H의 운영자 비밀번호·부심 수동 승인 정도다. 측정 기능은 어느 구현에도 없다 |

## 6. 검증에 쓸 만한 것
1. **시각을 인자로 넣는 순수 판정 함수**(B `scoreTransaction.test.js` L85-162: `applyMultipleModeVote(match, {…, voteNow: 1000})`). 우리 판정을 `(상태, 입력, 받은 시각) → (새 상태, 이벤트)`로 만들면 PRD §7.3 예시 1~7을 표 그대로 테스트할 수 있다. D처럼 실제 `setTimeout`으로 기다리는 방식(`Mat.spec.js` L88-101)은 느리고 불안정하므로 쓰지 않는다.
2. **D의 시나리오 이름**을 케이스로 가져온다("2 judge scoring 2x BT", "1xB and 1x BT", "2x H with 1 late (= 0 points)"). 여기에 이번 조사에서 나온 회귀 케이스를 더한다: 인정 뒤 늦은 세 번째 표 + 다음 타격 한 표 → 미인정(함정 2) · 같은 자리가 재접속한 뒤 같은 묶음에 다시 입력 → 한 표(함정 6) · A,A,B,B 연속 타격의 묶음 배정(가-2) · 정지 직전 열린 묶음에 정지 뒤 합류, 유예가 끝난 뒤 입력 폐기 · 접속 인원이 줄어도 정족수 불변(함정 8) · 양쪽 감점 한도(함정 27).
3. **시계 순수 함수 테스트**(B `matchTimer.test.js`: 정지 중·진행 중·만료·0 아래로 안 내려감). 우리 쪽 추가: 정지·재개 20회 뒤 합계 오차 0.1초 이내(함정 10), 만료 때 상태 전환과 버저 이벤트가 정확히 한 번(함정 13), 정지 중에만 보정, 정지와 라운드 대기 구분(함정 14), 기기 시계를 ±수 초 어긋나게 한 화면 두 대의 표시 차 0.2초 이내(나-6).
4. **경합 테스트**(B `4_Test_Plan.md` §5.2·§5.3: 두 기기가 같은 빈자리를 동시에 잡으면 하나만 성공, 두 화면이 동시에 마무리하면 한 번만 적용) → F-14·F-62 검증에 그대로 쓴다.
5. **프로토콜 스키마 테스트**(pilseungfighter `qa/tests/psfcp.js`: 모든 메시지를 JSON 스키마로 검증하고 실제 WebSocket으로 왕복) → 우리 메시지 형식에도 스키마를 두고 서버·화면 양쪽에서 검사한다.
6. **권한 표 테스트**(B `database.rules.emulator.test.js`: 미인증 쓰기 거부, 빈자리 선점 허용 등) → PRD §4.2 표를 역할 × 조작 테스트 표로 옮긴다.
7. **수동 점검표**(B `4_Test_Plan.md` §6.1 "兩機 1 秒內同分先加" 등) + H README의 현장 준비 → 리허설 점검표.
8. **CI**: PR마다 단위 테스트와 빌드(B `.github/workflows/ci.yml`).
9. 지연·끊김 측정은 가져올 구현이 없다 → F-74는 직접 만들어야 한다.

## 7. 확인하지 못한 것
- 코드를 실행하지 않았다. §4의 2·6·7번과 A의 재접속 뒤 방 재가입 문제는 코드 읽기로 추론한 동작이다.
- B·C에서 Firebase SDK가 끊긴 동안의 트랜잭션·push를 재접속 때 어떻게 보내는지(실측 안 함).
- A: `setting.ts`의 설정이 채워지는 경로와 `allowPostTimeVote`의 사용처, 서버의 `judge:join`·`judge:rejoin` 처리기(코드 검색에 클라이언트만 나옴).
- I: `CanScore`(떨림 방지) 호출부. D: 재접속 처리와 시계 방송 주기. J: 합의를 하는 서버(공개 저장소에는 중계 서버만 있음)와 스토어 등록 여부.
- 앱(M1~M3)의 창 기준 시각, 끊김·재접속 처리, 시계 동기화 방식 — 스토어 설명에 없고 설치·가입을 하지 않아 확인할 수 없었다. M1의 수치는 스토어 설명을 요약 도구로 읽은 것이다("1 to 2 seconds"·"1 to 4"는 검색 결과 두 곳에서 같은 문구 확인).
- M2의 현재 스토어 상태(Play 페이지 404, SourceForge 페이지 열리지 않음)와 가격(2015년 글 기준).
- 앱 리뷰의 지연·끊김 불만: 보이는 리뷰가 적고(7건·2건·19건) 모두 긍정이다. 불만 근거는 2015년 포럼 글 한 건뿐이다.
- 국내 앱·한국어 오픈소스는 찾지 못했다(검색 결과의 '스마트 스포츠 점수판' 등은 범용 점수판).
- 별 수·마지막 커밋은 2026-10-05 조회값이다. 읽기용으로 받은 코드는 보관하지 않았다(세션 임시 폴더). 필요하면 위 저장소에서 다시 읽는다.
