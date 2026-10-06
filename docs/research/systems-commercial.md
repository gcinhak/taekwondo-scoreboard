# 상용·공인 겨루기 채점·전광판 시스템 조사 (PRD 대조용)

- 조사일: 2026-10-05. 대조 대상: `docs/PRD.md` v0.1. 오픈소스 저장소·개인 개발 앱은 다루지 않음(다른 조사자 담당).
- 읽기만 함. 프로그램 설치·실행, 가입, 로그인, 결제 없음.

| 표기 | 뜻 |
|---|---|
| **[직접]** | 원문 파일(PDF·저장된 HTML)이나 그 안의 화면 캡처를 직접 읽음 |
| **[도구]** | 웹 가져오기 도구(요약 모델)를 거쳐 읽음. 따옴표 안 문구는 도구가 돌려준 것이며 원본과 글자 단위로 대조하지 못함 |
| **[검색]** | 검색 결과 요약으로만 확인(2차, 원문 미대조) |
| **[미확인]** | 찾지 못했거나 확인하지 못함 |

## 1. 시스템 요약

| 이름 | 종류 | 구성 | 출처 |
|---|---|---|---|
| **KPNP TKDScoring** (K2 PSS) | WT 공인 PSS 업체의 코트 운영 프로그램 | Windows PC + USB 수신기 + 무선 부심기(코트당 최대 3) + 전자호구(선택) + HDMI 전광판 | ① 2026 설정 안내 PDF·게시물 [직접] https://kpnpglobal.com/customer/download/detail/17 ② 게시물 `/detail/16`·`/detail/20`, 목록 `/customer/download` [도구] ③ PSS User's Guide 2017-03(57장) [도구] https://www.slideshare.net/slideshow/kpnp-pss-user-guide20170330/74048003 ④ https://www.kpnpglobal.com/technique/sportsService , `/mall/product/69` [도구] |
| **Daedo TK-Strike** (TrueScore 2013, Gen1) | WT 공인 PSS 업체의 운영 소프트웨어 | Windows PC + USB 수신기(ZigBee) + Judge Scoring Box + 전자호구(선택) + VGA/HDMI 전광판 | TK-STRIKE USER GUIDE(표지 2013-09-19, 27쪽) 전문 [직접] https://sw3362.smartweb-static.com/upload_dir/docs/Manual-TK-Strike-Truescore-2014.pdf (제3자 호스팅 사본. 1~8쪽은 `_work/pdfroom-tkstrike.html`과 동일) / Gen2: https://www.daedo.com/products/epro-29807 [도구] |
| **Kazo Vision ULTRA SCORE** | 비공인 상용 장비(중국, CTA 규칙) | PC + Wireless Host(433MHz) + 무선 채점기 3~5 + LCD TV | "Scoring & Timing Solution for Taekwondo Kyorugi"(18쪽) [직접] https://m.kazovision.com.cn/sports/taekwondo/download/solution_taekwondo_kyorugi_eng.pdf |
| **MartialMatch** | 웹 대회 운영 플랫폼 | 브라우저 조작 화면 + 읽기 전용 표시 화면 | https://martialmatch.com/en/help-center/taekwondo-scoreboard [도구] |
| Sportdata SET / Uventex / UPTKD | 대회 운영 플랫폼 | 겨루기는 PSS 연동 중심 — 부심 휴대폰 채점은 확인 못 함 | https://set.sportdata.org/product/timing-scoring/ , https://apps.apple.com/us/app/myuventex-judge-app/id1448035070 , https://uptkd.com/services [도구] |
| 제미타(ZEMITA) | 국내 훈련용 전자 장비 | 센서 + 블루투스 + 앱 | https://apps.apple.com/app/id6446159176 (ZESS C Plus), https://apps.apple.com/app/id6479345576 (AR-i) [도구] |
| WT Technology Manual V1.1(승인대회)·V1.4(주최대회) | WT 공식 기술 문서 | 전광판·네트워크·전원 설치 기준 | [직접] (파일은 보관하지 않음, URL은 `wt-rules-research.md` F절) |
| WT Naming Standard V1.5 | WT 공식 기술 문서 | 전광판 이름·결과·채점 코드 | [직접] (파일은 보관하지 않음, URL은 `wt-rules-research.md` F절) |

## 2. 시스템별 정리 (질문 1~7)

### 2.1 KPNP

**① 구성**
- 구성품(2017): 전자 몸통·머리 호구, "Referee's Scoring Box (3 maximum per court)", 수신기, 운영 소프트웨어, 전자 양말. "Receiver is connected to the powered computer"(13장) [도구].
- 연결: 전용 2.4GHz 무선. 2026 설정 화면에 "Channel Select CH11 - 2405MHz", "Receiver (Ver. 07.02)" [직접]. 인터넷·Wi-Fi를 쓰지 않는다.
- 준비: Windows 프로그램 설치 + 수신기 USB 드라이버(다운로드 목록 "수신기 USB_Driver_N") [도구]. "Recommended PC Specifications OS : Windows 10 or higher CPU : Intel i5 or higher RAM : 8GB or higher", "Set the laptop display resolution to 1366×768 / Set the external monitor resolution to 1920×1080" [직접].
- 부심기 등록: 화면의 등록 버튼을 누르고 진행 막대가 끝나기 전에 부심기의 등록 버튼을 눌러야 하며, 성공하면 MAC 주소가 뜬다(32장) [도구].
- 대진·일정은 별도 제품(OVR: KIRAS·RTDS)이 맡는다 [도구].

**② 부심 입력**
- 버튼: 색(손)마다 3개. 2026 설정 "Judge Box Button Point — Top 3 / Middle X2 / Bottom 1" [직접] → 위=머리 3, 가운데=기술(회전) 두 배, 아래=주먹 1. 2017년판 이름은 "Fist Point / Technical Point / Head Point" [도구].
- 회전: 독립 점수 버튼이 아니라 **가산·배수 버튼**이다. 2017 "Technical Point - Body (1 additional point)" [도구], 2026 "Technical points x2" [직접].
- 일반호구(수동) 모드: 설정에 "Without PSS", Equipment "Full PSS / Body Only / Manual"(24장). 4점(당시 머리 회전)은 "Referee must press the Head point button and Fist point button at the same time. Or press the Head point button and Technical point button at the same time"(31장) [도구] — **두 버튼 동시 누름**. 몸통 발차기(2점)를 어느 버튼으로 넣는지는 판독이 분명하지 않음 [미확인]. 버튼별 점수는 "Button Point Setting"으로 바꾼다.
- 인정 인원: "Valid point is expressed when at least two out of three referees presses the button"(27·31장) [도구]. 바꾸는 설정은 보이지 않음. 2026 Rule 탭에는 "Judge Number"만 있고(안내서는 1로 설정, 게시물은 "2 Judge system"도 언급) 인정 인원·시간 창 항목은 없다 [직접] (다른 탭은 캡처에 없음).
- 시간 창: "1 Second Scoring Window". 기술 점수는 "Gives corner Judges maximum 2 Seconds (1.99 sec) to press the Technical Point button"(56장) [도구]. 조정 설정은 확인되지 않음.
- 다른 값을 누르면: 같은 버튼끼리만 센다. 못 채우면 "Point Not Scored"(56장) [도구]. 낮은 점수로 맞춰 주는 식의 절충은 없다.
- 피드백: 시험 화면에서 "When buttons are pressed, the box will vibrate"(12장). "Use Vibration"은 전자호구 타격이 감지됐을 때 부심기를 떨게 하는 설정("vibrates when proper points on the Body protector is made", 24장) [도구]. 부심기에는 화면이 없다.

**③ 운영자 기능**
- 설정 전체(2026 Rule 탭) [직접]: Competition Rule "Best of 3" / Classification "1:1 · Team 3:3 · PARA" / Round Set "3 Round" / Match Time 2:00 / Rest Time 1:00 / Key-Shi Time 1:00 / Gam-jeom Limit 5 / Video Quota 1 / "Win by Point Gap 15" / "Win by Point Ceiling 40"(꺼짐) / PSS Scoring "Body + Head" / e-Socks / Judge Number / Judge Box Button Point / Protector Point "Trunk 2 · Head 3" / "PSS Auto Off" / "Use Vibration" / "Use Punch" / "Use Sound Effect" / "1280x720 Pixels". 탭은 "Rule / External / Division / Level".
- 시계: 'SHI-JAK' 버튼 또는 ↑ 키. "During the game, using Keyboard helps you to focus on Referee's hand signal."(45장). 경기 중 시간 보정 "Start Option"(46장) [도구].
- 감점: 청·홍 감점 단축키가 있고 "The rest of the operations such as cancelling Gamjeom must be done with Computer Mouse."(42장) [도구]. 2025-09 V2.0.17G "Shortcut keys for deductions on both sides (ALT + LEFT, ALT + RIGHT)" [도구]. 2026-08 V2.0.19D 한글판 갱신 내용 "10초 더블 감점" [도구].
- 점수 가감: 조작 화면에 기술별(주먹·몸통·머리·T) "+ / −" 버튼 쌍, 오른쪽 끝에 "+2 / −2" 버튼(용도 설명 없음 [미확인]) [직접]. 되돌리기 기능은 확인되지 않음.
- 라운드·경기: 조작 화면에 "R1 R2 R3 … Total / Final" 표(행 Deuk-Jeom·Gam-Jeom)와 이벤트 목록 "SEQ / ROUND / POINT / DETAIL / TIME" [직접]. 종료는 "C.Win"/"H.Win" → Win Type 선택(50장) [도구]. 주의문 "DO NOT FINISH THE GAME BEFORE THE CENTER REFEREE OFFICIALLY DECLARES THE END OF THE GAME"(46장) [도구].
- 하단 버튼: "Test / Injury / C. Reject · H. Reject / Result / Score / Reverse / Reg. / Config" [직접]. 시험 모드는 "scores are not reflected in the actual game"(44장) [도구].
- 3전다승제: 규칙 선택지 "Best of 3" + 라운드별 표. 2025-09에 "Best of 3 team match" 추가 [도구].
- 경기 목록: 코트 프로그램에서는 "Set the Game information and input Names and Teams of players."(34장) [도구] — 수기 입력.

**④ 전광판** (2026 Extended Screen [직접])
- 위: 부문·체급 한 줄. 가운데: "MATCH 001", 시계(노란 테두리), "ROUND 1". 양쪽: HONG/CHUNG, 큰 점수, HITS, GAM-JEOM(숫자), 판독권 아이콘.
- 좌우: 캡처의 전광판은 홍 왼쪽·청 오른쪽, 조작 화면은 청 왼쪽·홍 오른쪽. 조작 화면에 "Reverse" 버튼. "The scoreboard screen will change depending the rule settings." [직접]
- 운영자 쪽에는 부심별 누름 기록이 보인다: "Registered Corner Judge's Button Press", "Judge No. 1 missed button press"(43장) [도구].
- 소리: "Use Sound Effect" 설정만 확인. 종류 [미확인].

**⑤ 장애 대응** (52~54장 [도구])
- "USB Connection Error" → 수신기 연결 확인, 드라이버 재설치, 프로그램 재시작.
- "Referee X – Communication Error" → 배터리 부족이면 교체 후 재등록, 일시 오류면 재등록, 반복되면 채널 변경. "change the channel only when there are continuous device disconnection problem"(22장).
- "Registration Timeout" → 제때 등록 버튼 누르기, 송신기 리셋.
- 등록 안 된 기기가 있으면 쓰지 않는 부심기를 설정에서 꺼야 한다.
- 전광판이 처음 화면으로 돌아감(영상 케이블 문제) → 프로그램을 재시작하고 모든 기기를 다시 연결. 재시작 전에 시간·점수를 적어 둘 것.

**⑦ 가격**: 몰에 "K2 부심기 (J-20)", "K2 RECEIVER (R-20)"가 있으나 가격은 로그인 뒤에만 보임 [도구] → [미확인].

### 2.2 Daedo TK-Strike (TrueScore 2013) — 표시가 없으면 [직접]

**① 구성**: 수신기 "connected by USB, and the connection protocol is ZigBee 2.4Hz". "TrueScore 2013 can be used for either competition or training, with or without electronics." 요구 사양 Windows XP/7/8, 1024x768. 전광판 2대면 "3 VGA or HDMI cables, 2-way VGA or HDMI signal splitter". 드라이버가 자동으로 안 잡히면 장치 관리자에서 FTDI 드라이버를 손으로 설치(9단계, 12~14쪽). 기기 연결은 handset ID를 하나씩 입력하고 "Link to Base" — "If it does not turn green, turn the devices on and off."

**② 부심 입력**
- "Judge Scoring Box – has a total of 6 buttons (3 blue, 3 red) … to give additional points not given by the TK-Strike Electronic Protector System, such as Head Kicks or Turning Kicks." 버튼별 뜻은 안내서에 없음 [미확인].
- **Judges 설정**: "here you can change the time window in which judges have to score, how many judges must validate, and how many judges there are in total." → 시간 창·인정 인원·총원이 모두 설정값. 기본값·단위는 안내서에 없음 [미확인]. 화면 예시는 judges 3.
- 회전: Scoring Rules 화면에 "Head 3 / Body 1 / Technical 1 point(s)" — 기술(회전)은 가산점.
- 다른 값을 눌렀을 때의 처리, 부심 피드백 [미확인].

**③ 운영자 기능**
- 메뉴: Radios Controller / Hardware Test / Program Options / Ring Manager / Scoreboard / Final Result / Match LogFile / Start & Stop / EXIT.
- 규칙: Head·Body·Technical 점수, "Ceiling score 99", "Differential score 12", "End overtime on 1 full penalty point(s)".
- 경기 설정(Ring Manager): Match 번호, Blue/Red Name·WTF ID·Flag, Rounds 3, Round Time 02:00, Rest Time 01:00, "Enable overtime?", Gender, Weight, Hit Levels.
- 시계: "start the match by clicking on the 'Start' button or the 'ENTER' key", "To pause the time on the scoreboard, you can click on 'timeout' or press the 'SPACEBAR'". 대화상자는 "OK <F10>", "Cancel <Esc>".
- 감점: "Kyong-go's and Gam-jeom's are given from the TA screen, clicking on the buttons at the right of the screen."
- 정정(Scoreboard Override): "When there is a change in time, score, or penalty, due to a referee decision or a human error, modifications can be made." Round Selector(R1/R2/R3/OT) → New Time(mm:ss) → 점수는 "Click on type of point (Head, Body, or Turn)" → "Award"/"Remove" → "Blue"/"Red" → "Apply". 감점도 같은 방식. 지난 라운드도 고를 수 있다.
- 종료: "The match will end automatically in the following scenarios"(3회전 종료 승자 있음 PTF, 12점 차 PTG 등). KO·RSC·실격·기권·PUN은 "click on 'Final Result' … select the winner and the reason of victory, and press OK once the center referee declares a winner."
- 경기 목록: "Next Match – calls the next match, only when there is a connection between Truescore 2013 and Venue Management." 연동이 없으면 "manually input by the TA". 연동 대상 예로 TaekoPlan(대회 관리), Dartfish(영상)를 든다.
- 기록: "Match LogFile – look at all the match data recorded".
- 3전다승제: 2013년판에는 없음. Gen2 소프트웨어는 [미확인].

**④ 전광판**: 화면 구성 설명·좌우 반전·소리 언급 없음 [미확인].

**⑤ 장애 대응**
- 채널: "if Wi-fi channels 1, 6, and 11 already are in use by other Wi-Fi networks, choose channel 14."
- 상태 표시(TA 화면 오른쪽 위): "the status of communication, physical connection…, battery level in Volts, and battery level in green or red" — 부심기 1·2·3도 포함.
- 끊김: "If during the match, there is a constant green light, it means connection is lost. In this case, you must turn the transmitter OFF and back ON." / "Restart the power of the devices that have a red light at the 'comm.' indicators."
- 수신기 미인식: "The base station could not be detected! … Then you will have to restart the application."
- 표지는 "problem-solving guide"를 포함한다고 하나 별도 문제 해결 절은 없다.

**⑦ 가격**: Gen2 소프트웨어는 "Not suitable for online sales. Request a quote."(EPRO 29807) [도구] → 금액 [미확인]. 보증은 "SOLD 'AS IS'".

### 2.3 Kazo Vision ULTRA SCORE — 모두 [직접]

- 구성: "Match Scoring System named ULTRA SCORE is composed of Ultra Score Software, Wireless Host, etc." 호스트는 USB로 PC에 연결, "Communication: 433MHz Wireless", "Wireless communication distance up to 20m", "Support 5 wireless scoring controller and 2 electronic body protector". 코트 1면 구성표: 채점기 3, 55인치 LCD 1, PC 2, 프린터 1, 소프트웨어는 "Including 1 dongle".
- 부심 채점기: 사진상 빨강 3버튼(왼쪽) + 파랑 3버튼(오른쪽). "Scoring: can add 1-4 points for the player.", "With vibration alerts while scoring." 인정 인원·시간 창은 문서에 없음 [미확인].
- 운영자: 호스트 본체에 물리 버튼(제품 사진 판독) — 색마다 "+1 / −1 / Gam Jeon / Chung(Hong)", 가운데 재생·일시정지·정지·"1Min", 위쪽에 부심 표시등 J1~J5. 기능 목록 "Display real-time score and device connection state.", "Quickly export and print the event form of referee operation."
- 전광판: 위 부문·체급, 청 왼쪽·홍 오른쪽(이름·소속), 가운데 MATCH·시계(노란 바탕)·ROUND, 양옆에 Head/Trunk/Gam Jeon/Technical 숫자, 판독 아이콘.
- 장애: "The information will auto save in case of power out and other emergency situations." 그 밖의 절차 없음.
- 가격 [미확인].

### 2.4 휴대폰·웹 플랫폼

- **MartialMatch** [도구]: 웹 전광판. **기록석 운영자 한 명이 모두 입력**하고 부심 기기 입력·일치 판정은 없다. 버튼 "Punch: +1 / Body kick: +2 / Head kick: +3 / Turning body kick: +4 / Turning head kick: +5"(머리 회전이 현행 6점이 아님). 감점은 상대 +1 자동. "A correction button is also available to subtract 1 point when a score was added by mistake." "The controller screen and read-only display stay synchronized." 3 x 2분 + 골든라운드. 종료 시 승자·종료 유형·라운드·시간·점수·감점 수 저장. 3전다승제 지원 [미확인].
- **Sportdata SET** [도구]: 지원 목록에 "WT – World Taekwondo – Kyorugi, Poomsae", 입력 기기 "tablets, smartphones, and other handheld devices". 겨루기는 Daedo TkStrike와의 연동 문서가 확인될 뿐([검색]) 부심이 휴대폰으로 겨루기를 채점하는지는 [미확인].
- **Uventex** [도구]: "Judges' App allows judges score competitors on a mobile device during the competition." 갱신 기록은 KATA·WAKO·FORMS 화면뿐이고 후기도 "Really useful app for kata scoring." — 겨루기 다수 부심 채점은 확인 못 함.
- **UPTKD** [도구]: OVR·IVR 등 서비스 목록만 있고 채점 방식 설명 없음.
- **Hangastar**: 사이트 주소를 찾지 못함 [미확인]. **TaekoPlan**: Daedo 안내서가 경기 정보·결과를 주고받는 Venue Management 시스템으로 언급 [직접]. 자체 부심 채점 기능 [미확인].

### 2.5 국내 일반호구용 장비

- **제미타(ZEMITA)** [도구]: 앱 ZESS C Plus는 Speed·Reaction·Breaking·Challenge 모드의 훈련 장비용(블루투스). AR-i는 전자 장비 i-Series 전용이며 "Referee scoring by touch screen or by Bluetooth keypad" — 기기 한 대에서 심판 한 명이 넣는 방식. **다수 부심 일치형 일반호구 채점기는 확인하지 못함.**
- 그 밖의 국내 제품(판매 페이지·설명서·대회 운영 글)은 검색으로 찾지 못함 [미확인]. 국내에서 확인된 일반호구 수단은 KPNP의 수동 모드(2.1 ②)뿐이다.

### 2.6 WT Technology Manual·Naming Standard — 모두 [직접]

- 전광판 수: 승인대회 "2 scoreboards minimum are required per mats. The scoreboard should face the centre referee and the other should face the technical table." 주최대회 "3 or 4 scoreboards are required per mats", "bigger than 50 inches".
- 해상도·배선: "1920*1080 also named as Full HD is the resolution recommended for scoring display." "The HDMI signal through HDMI cable is limited to 20m." 전광판은 채점 노트북의 영상 출력을 나눠 쓴다.
- 예비 장비: "1 laptop per area + 1 back up per 5 court". OVR은 "main system and the back-up". 스위치 "1 main and 1 back-up".
- 네트워크: "Internal network without router", "Fix IP address assigned to each computer connected". "The WIFI password shouldn't be communicated. Only the network technician, the competition manager and WT staff should have the key." PSS 무선 채널과 겹치는 공유기는 "block".
- 전원: "All the main systems, OVR, PSS and IVR will be connected on UPS.", "The capacity of the UPS should be over 1000Watts." 승인대회는 "1 UPS per TA Table (Optional – Recommended)".
- 인력·준비: "WT highly recommend having a PSS technician who has the correct knowledge about PSS system and also the wireless environment to prevent any disconnection issue." "The network technician should stay during all the competition in case of any network issues." 리허설은 세계선수권 "2 last days, full days", 그랑프리 "Last day, 1 full day".
- 버전: "The PSS software for both companies must be the last version up to date."
- 예비 기록: "The video system is also used as competition official back up in case of protest."
- 이름(Naming 2.6): 전광판 이름은 성 대문자 + 이름 첫 글자와 마침표, "maximum of 17 characters".
- 코드(Naming 3.6~3.8): 승리 PTF·PTG·GDP·RSC·SUP·PUN·DQB, 무효 DSQ·WDR·DDQ·DWR·DDB·BYE, 채점 BK·HK·TBK·THK·P·GJ, 정정 "AD Point addition"·"SU Point suppression", 심판 CR·J1·J2·J3·TA·RJ, 경기 번호 "3 or 4 digits following the number of mats"(예 101).

## 3. 따라야 할 관행

| # | 관행 | 근거 |
|---|---|---|
| C1 | **부심 입력은 색마다 3버튼**(머리·기술·주먹 계열). 회전은 따로 된 점수 버튼이 아니라 **가산·배수(동시 또는 추가 누름)** 로 넣는다 | KPNP "Top 3 / Middle X2 / Bottom 1" [직접], "press the Head point button and Technical point button at the same time" [도구]; Daedo "6 buttons (3 blue, 3 red)", "Technical 1 point(s)" [직접]; Kazo 3+3 버튼 [직접] |
| C2 | 인정은 **같은 버튼을 누른 부심 수**로만 판정하고(3명 중 2명), 못 채우면 무득점. 자동 절충 없음 | KPNP "at least two out of three referees", "Point Not Scored" [도구] |
| C3 | 시간 창은 1초가 기준값이고, 업체에 따라 창·인정 인원·총원이 설정값이다 | KPNP "1 Second Scoring Window" [도구]; Daedo Judges 설정 [직접] |
| C4 | 기술(회전) 가산은 본 득점보다 **늦게 눌러도 받도록 창이 더 길다** | KPNP "maximum 2 Seconds (1.99 sec) to press the Technical Point button" [도구] |
| C5 | 운영자는 **부심별 누름을 실시간으로 본다**(누가 눌렀고 누가 빠졌는지) | KPNP "Judge No. 1 missed button press" [도구]; Kazo J1~J5 표시등, Daedo 통신 표시등 [직접] |
| C6 | 시계는 **키보드 한 키**, 감점도 단축키 | KPNP ↑ 키, "ALT + LEFT, ALT + RIGHT" [도구]; Daedo ENTER·SPACEBAR [직접] |
| C7 | 정정은 **기술 종류 + 주기/빼기 + 색**으로 넣고, 지난 라운드와 시간도 고친다 | Daedo Scoreboard Override [직접]; KPNP 기술별 "+ / −" [직접]; WT 코드 AD·SU [직접] |
| C8 | 경기 종료는 **주심 선언 뒤** 운영자가 승자와 승리 유형을 고른다. 점수차에는 시스템이 자동으로 멈춘다 | KPNP "DO NOT FINISH THE GAME BEFORE…", C.Win/H.Win → Win Type [도구]; Daedo "press OK once the center referee declares a winner", "end automatically" [직접] |
| C9 | 경기 전 **시험 모드**가 따로 있고 시험 입력은 경기 점수에 섞이지 않는다. 쓰지 않는 부심기는 꺼야 시작된다 | KPNP TEST [도구]; Daedo Hardware Test, "Only activate 2 judges if you only have 2 Judge Scoring Boxes" [직접] |
| C10 | 전광판 배치: 위에 부문·체급, 가운데 MATCH 번호·시계(노란 강조)·ROUND, 양쪽에 큰 점수, **감점은 숫자**. 운영자 화면은 청 왼쪽으로 두고 전광판만 뒤집는다 | KPNP 2026 화면 [직접]; Kazo 화면 [직접] |
| C11 | 운영자 화면에 **라운드별 득점·감점 표**(R1·R2·R3·합계)와 순번 붙은 이벤트 목록 | KPNP 조작 화면 [직접]; Daedo Match LogFile [직접] |
| C12 | 설정 이름과 기본값: Match Time 2:00, Rest Time 1:00, Key-Shi Time 1:00, Gam-jeom Limit 5, Win by Point Gap 15, Round Set 3, Best of 3 | KPNP 2026 [직접] |
| C13 | 결과·기록 코드는 WT 표준(PTF·RSC·WDR·DSQ·DQB / BK·HK·TBK·THK·P·GJ·AD·SU), 부심은 J1~J3, 경기 번호는 코트 번호 + 일련번호 | WT Naming Standard [직접] |
| C14 | 운영: 코트당 전광판 2대 이상(주심 쪽·기록석 쪽), 1080p, 예비 노트북, 전원 대책, 심판·운영 전용 망(비밀번호 비공개), 전담 기술자, 대회 전 종일 리허설 | WT Technology Manual [직접] |

## 4. 약점·불만 (우리가 개선할 수 있는 것)

| # | 약점 | 근거 | 우리 쪽 대응 |
|---|---|---|---|
| W1 | Windows PC·전용 수신기·드라이버 설치가 필요하고 드라이버가 자주 걸림돌이다 | Daedo 드라이버 수동 설치 9단계 [직접]; KPNP "USB Connection Error" → 드라이버 재설치 [도구] | 설치 없는 브라우저(N-30) |
| W2 | 기기 등록이 번거롭고 실패한다 | KPNP "Registration Timeout" [도구]; Daedo handset ID 수기 입력, "turn the devices on and off" [직접] | QR + PIN + 자리 선택(F-10), 세션 유지(F-13) |
| W3 | 무선 끊김이 흔하고 복구는 사람이 한다(껐다 켜기·재등록·채널 변경) | KPNP "Referee X – Communication Error" [도구]; Daedo "you must turn the transmitter OFF and back ON" [직접]; WT "to prevent any disconnection issue" [직접] | 자동 재접속·상태 복구(S-20~S-24). 단 우리도 Wi-Fi에 기대므로 위험은 같다 |
| W4 | 프로그램을 재시작하면 경기 상태를 사람이 다시 맞춘다 | KPNP 전광판 오류 시 재시작 + 전 기기 재연결, 시간·점수를 적어 둘 것 [도구] | 즉시 저장(S-05) |
| W5 | 부심기 배터리가 떨어지면 교체·재등록 | KPNP 배터리 부족 → 교체 후 재등록 [도구]; Daedo 전용 충전기만 사용, 전압 표시 [직접] | 개인 휴대폰도 같은 문제 → 안내문·충전 대책 필요(PRD에 없음) |
| W6 | 정정이 마우스 전용이거나 여러 단계다 | KPNP "cancelling Gamjeom must be done with Computer Mouse" [도구]; Daedo 종류 → Award/Remove → 색 → Apply [직접] | 이벤트 선택 취소(F-54), 되돌리기(F-58) |
| W7 | 경기를 잘못 끝내면 되돌리기 어렵다 | KPNP "DO NOT FINISH THE GAME BEFORE…" 경고문 [도구] | F-58, T-09 |
| W8 | 규칙이 바뀔 때마다 새 판을 받아 깔아야 하고, 점수값이 프로그램에 묶여 옛 값이 남는다 | KPNP 2025-09 → 2026-04 → 2026-08 판을 차례로 게시("10초 더블 감점"은 8월 14일 게시물에 기재) [도구]; WT "must be the last version up to date" [직접]; MartialMatch 도움말의 머리 회전 +5 [도구] | 규칙값 프리셋(§5.6, F-02) |
| W9 | 시간 창 때문에 정당한 타격이 무득점이 되고, 그 사실이 조용히 사라진다. 인정 기준에 따라 승패가 달라진다 | KPNP "Point Not Scored" [도구]; TrueScore 개발 계기가 "부심이 제때 누르지 못해 점수가 늦게 들어와 패한 경기"라는 JHU 기사 [검색]; USP 연구(Navarro 외 2008, DOI 10.1590/S1807-55092008000300003): 부심 입력 5418건 중 3725건만 득점, 인정 기준을 바꾸면 평균 17% 경기의 승패가 뒤바뀜(당시 창은 3초) [검색] | 미인정 입력 표시(J-04, F-55), 비율 측정(F-74), 창·정족수를 경기 기록에 남김(F-70) |
| W10 | 부심은 자기 입력이 전달됐는지 알 수 없다(화면 없는 버튼 상자) | KPNP·Kazo 부심기는 진동뿐 [도구·직접] | 전송 확인·실패 표시(F-42) |
| W11 | 경기 목록 연동에 별도 대회 관리 소프트웨어가 필요하고, 없으면 매 경기 손으로 입력 | Daedo "Next Match … only when there is a connection" [직접]; KPNP "input Names and Teams of players" [도구] | CSV 등록(F-03), 다음 경기 자동 제시(F-50) |
| W12 | 화면 출력을 손으로 맞춘다(해상도 지정, 확장 화면, 분배기·20m 제한) | KPNP 해상도 안내, "press the Enter key once. This will close the external monitor display" [직접]; Daedo 분배기 [직접]; WT HDMI 20m [직접] | 링크만 열면 되는 전광판(F-12, F-28) |
| W13 | 견적제·로그인 가격·동글 라이선스 | Daedo "Request a quote" [도구]; KPNP 가격 로그인 필요 [도구]; Kazo "Including 1 dongle" [직접] | 이미 있는 기기만 사용(§1.2) |
| W14 | 웹 플랫폼은 운영자 1인 입력뿐이라 다수 부심 일치를 못 한다 | MartialMatch [도구]; Sportdata·Uventex는 확인 못 함 | §7.3이 차별점 |

- 사용자 후기·포럼의 불만 글은 찾지 못했다. 위 표는 설명서의 주의·문제 해결 항목과 기사·논문에 근거한다.

## 5. PRD와의 차이

### (가) 실제 시스템에 있는데 PRD에 없는 것

| # | 내용 | 근거 | PRD 관련 번호 |
|---|---|---|---|
| A1 | **감점 단축키** | C6 | F-53, N-51 (F-52는 시계만 키보드) |
| A2 | **부심별 실시간 누름 표시**(자리별 표시등) | C5 | F-55는 목록, F-60은 '마지막 입력 시각'만 |
| A3 | **지난 라운드의 점수·감점·시간 정정** | C7 (Daedo Round Selector) | F-54(현재 라운드 전제), F-58(직전 조작만), F-07(관리자만) |
| A4 | 기술별 **빠른 +/− 버튼** | C7, Kazo "+1 / −1", MartialMatch | F-54는 이벤트 선택 방식만 |
| A5 | 운영자 콘솔의 **라운드별 득점·감점 표**(경기 중 상시) | C11 | F-22·F-23은 휴식·종료 화면에만 |
| A6 | **점수 상한**(Point Ceiling) 설정 | KPNP "Win by Point Ceiling 40", Daedo "Ceiling score 99" | §5.6에 없음 (WT 현행 규칙에는 없는 로컬 값) |
| A7 | **주먹 득점 사용 여부** 설정 | KPNP "Use Punch" | §5.6에 없음, §13.2-6 |
| A8 | **계시 시간·라운드 수** 설정 | KPNP "Key-Shi Time", "Round Set"; Daedo Rounds | §5.6 계시 '고정(MVP)', 라운드 수 항목 없음, §13.2-7 |
| A9 | **표준 코드**로 내보내기(BK·HK·TBK·THK·P·GJ·AD·SU, J1~J3) | C13 | F-72, F-55 |
| A10 | **전원·예비 장비 수칙**(UPS·보조 전원, 예비 노트북, 부심 휴대폰 충전) | C14, W5 | N-14, S-25는 운영자 예비 기기만 |
| A11 | **심판·운영 전용 망과 비밀번호 비공개** | C14 | §13.3-2에 질문으로만 있음 |
| A12 | 저해상도 출력 선택(720p) | KPNP "1280x720 Pixels" | N-01, N-08 |
| A13 | 경기 번호 표기 규칙(코트 번호 + 일련번호) | C13 | F-03 |

### (나) PRD가 관행과 어긋나는 것

| # | PRD | 실제 관행 | 영향 |
|---|---|---|---|
| B1 | **F-40** 색마다 5버튼(회전을 별도 버튼), **§13.2-10** "색마다 다섯 개 입력이 필요하다" | C1 — 색마다 3버튼 + 회전은 가산·동시 누름 | 숙련 심판의 손 습관과 다르고, 6버튼 상자형 물리 기기로는 5개 입력을 채울 수 없다(F-46, N-33). §13.3-5의 '세 개 + 회전 버튼' 안이 관행 쪽이다. D7(부위·회전 분리 판정)은 이 관행과 같은 생각이다 |
| B2 | **J-03** 회전도 같은 묶음의 인정 창(1.0초) 안에서만 센다 | C4 — 기술 가산은 최대 1.99초 | 3버튼 + 회전 방식으로 가면 회전을 뒤늦게 누르는 입력을 받을 규칙이 필요하다 |
| B3 | **F-26** 좌우 바꾸기를 전광판 기기에서 조정 | C10 — 운영 프로그램의 "Reverse"로 운영자가 바꾼다 | F-27(전광판에 누를 요소 없음)과도 부딪친다 |
| B4 | **F-20** 전광판 감점을 점(●○)으로 표시 | C10 — 숫자 | 익숙한 표기와 다르다(배치는 초안) |
| B5 | **J-12** 창을 서버 수신 시각으로 잰다(인터넷 경유) | 전용 무선 + 로컬 PC 판정 | 같은 1.0초라도 지연 편차만큼 실제 창이 좁아진다. §13.3-4 리허설에서 미인정 비율로 확인할 항목 |
| B6 | **F-54** "점수 숫자를 직접 고치는 기능은 두지 않는다" | A4 — +/− 즉시 가감이 익숙하다 | 원칙은 유지하되 빠른 버튼이 이벤트를 만들게 하면 양립한다 |

- 어긋나지 않는 것으로 확인: 정족수 3명 중 2명(J-05), 같은 값끼리만 인정(§7.3 예시 4·7), 시험 입력 분리(F-16·F-48), 주심 선언 뒤 확정(D16·F-56·F-57), 부심기 없음 → 시작 불가(F-51·S-26), 설정 기본값(§5.6 ↔ C12), 전광판 이름 17자(N-05), 전광판 2대 이상·1080p(N-01).

### (다) PRD가 이미 더 나은 것

| # | PRD | 상용 시스템 | 근거 |
|---|---|---|---|
| G1 | 설치·전용 장비 없음(N-30, §1.2) | PC·수신기·드라이버·부심기 | W1, W13 |
| G2 | 자동 재접속과 상태 복구(S-05, S-20~S-24) | 껐다 켜기·재등록·수기 복구 | W3, W4 |
| G3 | 미인정 입력을 기록·표시·측정(J-04, F-55, F-74) | "Point Not Scored"로 사라짐 | W9 |
| G4 | 되돌리기와 라운드 다시 열기(F-58, T-09) | 경고문에 의존 | W7 |
| G5 | 규칙 프리셋과 경기 시작 시 고정(F-02, §5.6) | 판올림 재설치 | W8 |
| G6 | 경기 목록·전 코트 현황 내장(F-03, F-06, F-50) | 별도 OVR 필요 | W11 |
| G7 | 부심 2~4명·정족수 설정·간이 모드(J-05, F-59) | KPNP 2017은 최대 3명에 3명 중 2명 | 2.1 ② |
| G8 | 부심에게 전송 확인·실패 표시(F-42, F-47) | 진동뿐 | W10 |
| G9 | 운영자 예비 기기 동시 접속(D12, F-62) | 코트당 PC 1대, 예비는 5코트당 1대 | 2.6 |
| G10 | 정정 사유와 이력(F-54, F-71) | 로그 파일만 | W6 |
| G11 | 링크로 여는 다중 전광판(F-12, F-28) | 분배기·케이블 길이 제한 | W12 |

## 6. 확인하지 못한 것

1. KPNP 2017 안내서 원본 파일 — 슬라이드셰어를 가져오기 도구로만 읽었다. 2.1의 [도구] 인용은 원본과 글자 단위로 대조하지 못했다.
2. KPNP 수동 모드에서 몸통 발차기(2점)의 버튼, 2026년판의 수동 모드 회전 입력 방식, "+2 / −2" 버튼의 용도, 창의 시작 시점(첫 누름인지 타격 감지인지), 인정 인원·시간 창을 바꾸는 설정의 유무.
3. Daedo Judges 설정의 기본값과 단위, 버튼별 뜻, Gen2 소프트웨어의 설정·3전다승제 지원·전광판 구성(Gen2 설명서를 찾지 못함).
4. 가격 전부(KPNP·Daedo·Kazo·플랫폼).
5. 국내 일반호구 대회용 채점기(제미타 외 제품)와 국내 대회 운영 글 — 검색 도구로 찾지 못함.
6. Hangastar·TaekoPlan·Sportdata·Uventex·UPTKD가 겨루기에서 부심 기기 입력 → 전광판을 지원하는지.
7. 사용자 후기·포럼의 불만 글. JHU 기사와 USP 논문은 검색 요약으로만 확인(원문 페이지 접근 실패).
8. 상용 시스템의 휴식 시계 자동 시작 여부, 득점 순간의 화면 효과, 소리 종류, Daedo의 좌우 반전.
9. MartialMatch의 3전다승제 지원과 가격.
