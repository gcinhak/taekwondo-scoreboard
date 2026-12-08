// 사용자 매뉴얼 캡처(docs/MANUAL.md) — 로컬 wrangler dev 위에서 '2026-1 TEST' 대회를 화면으로 만들고 경기 하나를 끝까지 진행하며
// 화면마다 public/manual/*.png 로 찍는다(앱의 /manual/ 과 docs/MANUAL.md 가 같은 사진을 쓴다). 다시 찍을 때도 이 스크립트를 그대로 돌린다(화면이 바뀌면 매뉴얼 사진도 같이 바꾼다).
// 선수 이름은 합성 값만 쓴다(N-45). 캡처에 찍히는 PIN·전광판 링크는 로컬 값이라 운영에서는 통하지 않는다.
//
// 준비: .dev.vars(SESSION_SECRET, ADMIN_EMAILS 에 boot@gvcs-mg.org) → npm run migrate:local → npx wrangler dev --port 8787
// 실행: node scripts/manual/capture.mjs [--base http://localhost:8787]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { makeDraw, parseRoster } from '../../public/shared/bracket.js';
import { WT_2026_06 } from '../../public/shared/preset.js';
import { parseCsv } from '../../public/shared/csv.js';
import { signSession } from '../../src/lib/session.js';

const { values: opts } = parseArgs({ options: { base: { type: 'string', default: 'http://localhost:8787' } } });
const BASE = opts.base.replace(/\/$/, '');
const OUT = new URL('../../public/manual/', import.meta.url);
const TOURNAMENT = '2026-1 TEST';
const VIEWPORT = Object.freeze({
  admin: { width: 1280, height: 860 }, operator: { width: 1366, height: 768 }, board: { width: 1280, height: 720 },
  judge: { width: 844, height: 390 }, home: { width: 390, height: 760 },
});
// 합성 경기 목록 — 2코트, 다음 라운드(결승)는 선수 칸을 비워 둔다(앞 경기 승자를 사람이 채운다 — F-04)
const CSV_ROWS = [
  ['경기 번호', '코트', '부문', '청 이름', '청 소속', '홍 이름', '홍 소속', '규칙'],
  ['', '1코트', '남자 중등부 -45kg', '합성 청1', '가상중학교', '합성 홍1', '가상체육관', ''],
  ['', '1코트', '남자 중등부 -45kg', '합성 청2', '가상중학교', '합성 홍2', '가상도장', ''],
  ['', '1코트', '남자 중등부 -45kg 결승', '', '', '', '', ''],
  ['', '2코트', '여자 고등부 -49kg', '합성 청3', '가상고등학교', '합성 홍3', '가상체육관', 'KTA 2026'],
  ['', '2코트', '여자 고등부 -49kg', '합성 청4', '가상고등학교', '합성 홍4', '가상도장', 'KTA 2026'],
];

// 명단으로 대진 짜기(F-09) 예시 명단 — 합성 이름, 9학년 남자 12명·여자 6명. 남자는 반마다 3명이 단체전 팀(C-142).
// 체급은 기본 규칙 WT 2026-06(WT 주니어)의 체급표에서 고른 값(C-154 — 몸무게는 적지 않음)
const ROSTER_ROWS = [
  ['이름', '학년', '성별', '체급', '소속', '팀'],
  ...Array.from({ length: 12 }, (_, i) => [`합성 남${i + 1}`, '9', '남', i < 6 ? '-48kg' : '-55kg', `${(i % 4) + 1}반`, `${(i % 4) + 1}반 팀`]),
  ...Array.from({ length: 6 }, (_, i) => [`합성 여${i + 1}`, '9', '여', i < 3 ? '-44kg' : '-49kg', `${(i % 3) + 1}반`, '']),
];

mkdirSync(OUT, { recursive: true });
/** page 는 페이지 또는 로케이터(그 요소만 찍는다). */
const shot = async (page, name, options = {}) => {
  await (page.page?.() ?? page).waitForTimeout(400);   // 강조·글자 바뀜이 가라앉게
  await page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, OUT)), ...options });
  console.log('찍음', name);
};

async function sessionValue() {
  const vars = readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8');
  const secret = /^SESSION_SECRET=(.+)$/m.exec(vars)?.[1]?.trim();
  if (!secret) throw new Error('.dev.vars 에 SESSION_SECRET 이 없습니다.');
  return signSession('boot@gvcs-mg.org', secret, 3_600);
}

async function newPage(browser, role) {
  const context = await browser.newContext({ viewport: VIEWPORT[role], deviceScaleFactor: 1, locale: 'ko-KR' });
  const page = await context.newPage();
  page.on('pageerror', (err) => console.error(`[${role}] 화면 오류:`, err.message));
  return page;
}

/** 대회 관리 — 로그인 화면, 목록, 새 대회, 코트·규칙 탭, 접속 탭과 접속 안내지(K25), CSV 가져오기, 경기 목록. */
async function adminSetup(browser) {
  const login = await newPage(browser, 'admin');
  await login.goto(`${BASE}/admin`);
  await shot(login, 'a01-login');
  await login.context().close();

  const admin = await newPage(browser, 'admin');
  await admin.goto(`${BASE}/`);
  const cookie = await sessionValue();
  await admin.evaluate((v) => { document.cookie = `__Host-tkd_session=${v}; Path=/; Secure; SameSite=Lax`; }, cookie);
  await admin.goto(`${BASE}/admin`);
  await admin.getByRole('button', { name: '새 대회' }).waitFor();
  await shot(admin, 'a02-list');

  await admin.getByRole('button', { name: '새 대회' }).click();
  await admin.getByLabel('대회 이름').fill(TOURNAMENT);
  await shot(admin, 'a03-new');
  const created = admin.waitForResponse((r) => r.url().endsWith('/api/admin/tournaments') && r.request().method() === 'POST');
  await admin.getByRole('button', { name: '만들기' }).click();
  const { tournament, courts } = await (await created).json();
  await admin.getByRole('button', { name: /이름 바꾸기$/ }).first().waitFor();   // 만들면 안내지 없이 코트 탭으로 간다(K25)
  await shot(admin, 'a05-courts');

  // 접속 탭 — 코트마다 [안내지 인쇄]·[PIN 재발급], 위에 [모든 코트 인쇄]. 인쇄는 보관본을 받아 다시 보여 준다(기기를 끊지 않는다)
  await admin.goto(`${BASE}/admin#/t/${tournament.id}/access`);
  await admin.getByRole('button', { name: '모든 코트 인쇄' }).waitFor();
  await shot(admin, 'a04-access');
  await admin.getByRole('button', { name: '모든 코트 인쇄' }).click();
  await admin.locator('.slip').first().waitFor();   // 접속 안내지의 첫 조각
  await shot(admin, 'a04-issue-sheet', { fullPage: true });
  await admin.getByRole('button', { name: '닫기' }).click();   // 다시 인쇄할 수 있는 안내지는 묻지 않고 닫힌다
  await admin.getByRole('button', { name: '모든 코트 인쇄' }).waitFor();

  await admin.goto(`${BASE}/admin#/t/${tournament.id}/presets`);
  await admin.getByRole('button', { name: /복사해 만들기$/ }).first().waitFor();
  await shot(admin, 'a06-presets');
  await admin.getByRole('button', { name: '규칙 만들기' }).click();
  await admin.getByRole('radiogroup', { name: '시작할 값' }).waitFor();
  await shot(admin, 'a06-rule-start');
  // 값 고치기 — WT 2026-06 값으로 이름을 적고 라운드·휴식 시간을 바꾼 모습(바뀐 칸에 '바뀜'). 창 전체가 보이게 잠시 키운다
  await admin.getByRole('button', { name: '다음' }).click();
  await admin.locator('[data-path="name"]').fill('중등부 1분 30초');
  await admin.locator('[data-path="roundMs"]').fill('90');
  await admin.locator('[data-path="restMs"]').fill('30');
  await admin.setViewportSize({ width: VIEWPORT.admin.width, height: 1100 });
  await shot(admin, 'a06-rule-edit');
  await admin.setViewportSize(VIEWPORT.admin);
  await admin.getByRole('button', { name: '취소' }).click();

  await admin.goto(`${BASE}/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '대진 추가' }).click();
  await shot(admin, 'a07-match-add');
  await admin.getByRole('button', { name: '취소' }).click();

  const csvPath = fileURLToPath(new URL('2026-1-TEST-matches.csv', OUT));
  writeFileSync(csvPath, `﻿${CSV_ROWS.map((r) => r.join(',')).join('\r\n')}\r\n`);
  await admin.getByRole('button', { name: '한번에 넣기' }).click();
  await admin.getByLabel('경기 목록 파일 고르기').setInputFiles(csvPath);
  await admin.getByRole('button', { name: /경기 넣기$/ }).waitFor();
  await shot(admin, 'a08-csv-preview');   // 창(팝업)은 화면에 붙어 있어 화면 그대로
  await admin.getByRole('button', { name: /경기 넣기$/ }).click();
  await admin.getByRole('button', { name: /^제101경기 고치기$/ }).waitFor();
  await admin.locator('#notice:not([hidden])').click();   // '5경기를 넣었습니다' 알림을 닫고 찍는다
  // 처음 보기는 대진별(C-172) — 파일로 넣은 경기는 연결이 없어 '대진 아닌 경기' 하나뿐이라, 진행 순서 보기로 찍는다
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '진행 순서' }).click();
  await shot(admin, 'a09-matches', { fullPage: true });

  // [대진 생성](명단으로 대진 짜기, F-09) — 미리보기만 찍고 넣지 않는다(뒤 장면들의 경기 목록이 그대로)
  const rosterPath = fileURLToPath(new URL('2026-1-TEST-roster.csv', OUT));
  writeFileSync(rosterPath, `\uFEFF${ROSTER_ROWS.map((r) => r.join(',')).join('\r\n')}\r\n`);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  await admin.getByLabel('선수 명단 파일 고르기').setInputFiles(rosterPath);
  await admin.locator('button.seat').first().click();
  // 창 안 스크롤 없이 미리보기 전체를 찍는다 — 잠시 화면을 길게 하고 창 높이 제한을 푼다
  await admin.setViewportSize({ width: VIEWPORT.admin.width, height: 3_200 });
  await shot(admin.locator('.draw-dialog'), 'a09-draw', { style: '.panel-dialog { max-height: none !important; }' });
  await admin.setViewportSize(VIEWPORT.admin);
  await admin.getByRole('dialog', { name: '대진 생성' }).getByRole('button', { name: '닫기' }).click();
  return { admin, tournament, court: courts[0] };
}

async function joinWithPin(page, path, pin) {
  await page.goto(`${BASE}${path}`);
  await page.locator('#pin').waitFor();
  await page.locator('#pin').fill(pin);
}

/** 코트 1 — 첫 화면, 전광판, 운영자, 부심 셋으로 경기 하나를 끝까지. */
async function runCourt(browser, court) {
  const home = await newPage(browser, 'home');
  await home.goto(`${BASE}/`);
  await shot(home, 'h01-home');

  const board = await newPage(browser, 'board');
  await board.goto(`${BASE}/b/${court.boardKey}`);
  await board.getByRole('button', { name: '시작' }).waitFor();
  await shot(board, 'b01-start');
  await board.getByRole('button', { name: '시작' }).click();
  await board.locator('.overlay.idle').waitFor();
  await shot(board, 'b02-idle');

  const op = await newPage(browser, 'operator');
  await joinWithPin(op, `/op/${court.code}`, court.operatorPin);
  await shot(op, 'o01-join');
  await op.getByRole('button', { name: '참여' }).click();
  await op.getByRole('region', { name: '시계' }).waitFor();

  const judges = [];
  for (const seat of [1, 2, 3]) {
    const j = await newPage(browser, 'judge');
    await joinWithPin(j, `/c/${court.code}`, court.judgePin);
    if (seat === 1) await shot(j, 'j01-join');
    await j.getByRole('button', { name: '참여' }).click();
    await j.getByRole('button', { name: new RegExp(`^부심 ${seat} — `) }).waitFor();
    if (seat === 2) await shot(j, 'j02-seat');
    await j.getByRole('button', { name: new RegExp(`^부심 ${seat} — `) }).click();
    await j.locator('.seat-badge').getByText(`부심 ${seat}`).waitFor();
    judges.push(j);
  }
  const [j1, j2] = judges;
  await j1.getByRole('button', { name: '몸통' }).click();   // 시험 입력(F-16)
  await j1.locator('.test-result').getByText(/전송됨/).waitFor();
  await shot(j1, 'j03-wait');
  await op.waitForTimeout(300);
  await shot(op, 'o02-console-idle');

  await op.getByRole('button', { name: '제101경기 불러오기' }).click();
  await board.locator('.centre .number').getByText('제101경기').waitFor();
  await shot(board, 'b03-ready');
  await op.locator('body').press('Space');
  await board.locator('.centre .clock.running').waitFor();
  await j1.getByRole('button', { name: '청 몸통' }).click();
  await j2.getByRole('button', { name: '청 몸통' }).click();
  await j1.getByRole('button', { name: '홍 머리' }).click();
  await j2.getByRole('button', { name: '홍 머리' }).click();
  await board.locator('.side.hong .score').getByText('3').waitFor();
  await shot(j1, 'j04-pad');
  // 회전 토글(C-175) — 켜진 모습만 찍고 끈다(켜고 끄기는 보내지 않는다). 사진을 쓰면 wrangler dev 가 public/ 을 다시 읽어
  // 연결이 잠깐 끊긴다 — 끊긴 동안 누른 것은 받지 않으므로, 다시 붙은 뒤에 누른다
  const reconnected = async (page) => {
    await page.waitForTimeout(300);
    await page.locator('.status-bar .conn').getByText('연결 정상').waitFor();
  };
  await reconnected(j1);
  await j1.getByRole('button', { name: '청 회전', exact: true }).click();
  await j1.getByRole('button', { name: '청 회전 머리' }).waitFor();
  await shot(j1, 'j04-turn');
  await reconnected(j1);
  await j1.getByRole('button', { name: '청 회전', exact: true }).click();
  await j1.getByRole('button', { name: '청 머리', exact: true }).waitFor();
  // 세로 화면(C-176) — 같은 휴대폰을 세로로 든 크기
  await j1.setViewportSize({ width: VIEWPORT.judge.height, height: VIEWPORT.judge.width });
  await shot(j1, 'j06-portrait');
  await j1.setViewportSize(VIEWPORT.judge);
  await op.locator('body').press('KeyQ');
  await board.locator('.side.chung .foot').getByText('감점 1').waitFor();
  await board.waitForTimeout(1_000);   // 강조가 끝난 화면
  await shot(board, 'b04-running');
  await shot(op, 'o03-console-running');

  await j1.getByRole('button', { name: '설정' }).click();
  await shot(j1, 'j05-settings');
  await j1.getByRole('button', { name: '닫기' }).click();

  // 라운드 끝 — 정지, 보정으로 1초, 시작 → 제시 승자 확정
  await op.locator('body').press('Space');
  await op.locator('.clock-panel .phase').getByText(/정지/).waitFor({ timeout: 10_000 });   // 정지 응답까지(시작·정지 한 키 — C-160)
  await op.getByRole('button', { name: '시간 수정' }).click();
  await shot(op, 'o04-adjust');
  await op.getByRole('dialog').getByRole('textbox').fill('0:01');
  await op.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await op.locator('body').press('Space');
  await op.getByRole('button', { name: /^확정\s+\[Enter\]$/ }).waitFor({ timeout: 10_000 });
  await shot(op, 'o05-round-end');
  await op.locator('body').press('Enter');
  await board.locator('.overlay.rest').waitFor();
  await shot(board, 'b05-rest');

  // 경기 결과 — 2선승이 아닌 결과 유형으로 확정(주심직권승)
  await op.getByRole('button', { name: '휴식 건너뛰기' }).click();
  await op.getByRole('button', { name: '다른 결과 입력' }).click();
  const dialog = op.getByRole('dialog');
  await dialog.getByRole('combobox', { name: '결과 유형' }).selectOption('RSC');
  await dialog.getByRole('combobox', { name: '승자' }).selectOption('hong');
  await dialog.getByRole('textbox', { name: '메모(선택)' }).fill('합성 메모 — 주심 선언');
  await shot(op, 'o06-result');
  await dialog.getByRole('button', { name: '확인' }).click();
  await board.locator('.overlay.final').waitFor();
  await shot(board, 'b06-final');
  await op.getByText('연결 점검', { exact: true }).click();
  await op.setViewportSize({ width: 1366, height: 1400 });   // 세 칸이 화면 높이에 맞춰지므로 펼친 연결 점검까지 다 보이게 키운다
  await shot(op, 'o07-final');
  await op.setViewportSize(VIEWPORT.operator);
  // 노트북 한 대 운영(F-67) — 안내 창만 찍고 닫는다(TV 창은 열지 않는다)
  await op.locator('.top-bar').getByRole('button', { name: '노트북 한 대 운영' }).click();
  await op.getByRole('heading', { name: '노트북 한 대로 운영할까요?' }).waitFor();
  await shot(op, 'o08-laptop');
  await op.getByRole('button', { name: '아니요' }).click();
  return { op, board, judges };
}

/** 대회 중·뒤의 관리 화면 — 현황, 결과 고치기, 대회 탭(내보내기·종료·삭제). */
async function adminAfter(admin, tournament) {
  await admin.goto(`${BASE}/admin#/t/${tournament.id}/status`);
  await admin.getByRole('heading', { name: TOURNAMENT }).waitFor();
  await admin.waitForTimeout(1_500);
  await shot(admin, 'a10-status', { fullPage: true });
  await admin.goto(`${BASE}/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '제101경기 결과 고치기' }).click();
  await shot(admin, 'a11-result-edit');
  await admin.getByRole('button', { name: '취소' }).click();
  await admin.goto(`${BASE}/admin#/t/${tournament.id}/manage`);
  await admin.getByRole('button', { name: '대회 삭제' }).waitFor();
  await shot(admin, 'a12-manage', { fullPage: true });
}

/**
 * 대진표 보기(F-09, C-144)와 ⇄ 후보 창(C-148) — 앞 장면의 대회는 그대로 두고, 따로 만든 합성 대회에 예시 명단의 대진을 넣고 8강 두 경기에 결과를 넣어
 * (승자 표시·자동 진출) 경기 탭의 대진표를 찍은 뒤 그 대회를 지운다.
 */
async function bracketShot(admin) {
  const cookie = `__Host-tkd_session=${await sessionValue()}`;
  const api = async (method, path, body) => {
    const res = await fetch(BASE + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
    return data;
  };
  const name = `${TOURNAMENT} 대진표`;
  const made = await api('POST', '/api/admin/tournaments', { name, startsOn: '2099-11-07', endsOn: '2099-11-07', courts: ['1코트', '2코트'] });
  try {
    const courts = made.courts.map((c) => ({ id: c.id, name: c.name, position: c.position }));
    const { players } = parseRoster(parseCsv(readFileSync(new URL('2026-1-TEST-roster.csv', OUT), 'utf8').replace(/^\uFEFF/, '')));
    const draw = makeDraw(players, { courts, rand: () => 0.31, events: { individual: true, team: true }, rules: WT_2026_06 });
    await api('POST', `/api/admin/tournaments/${made.tournament.id}/matches/draw`, { matches: draw.matches.map((m) => ({ ...m, presetId: null })) });
    const { matches } = await api('GET', `/api/admin/tournaments/${made.tournament.id}/matches`);
    const first = matches.filter((m) => m.division.startsWith('9학년 남자 -') && m.division.endsWith('8강'));
    for (const [i, m] of first.entries()) await api('PUT', `/api/admin/matches/${m.id}/result`, { resultType: 'PTF', winner: i % 2 ? 'hong' : 'chung', reason: '합성 사유', rounds: [] });
    await admin.goto(`${BASE}/admin#/t/${made.tournament.id}/matches`);
    await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진표' }).click();
    await admin.locator('.bracket-board').waitFor();
    await shot(admin.locator('.bracket-board'), 'a09-bracket');
    // 코트 전체 대진(C-173) — 1코트의 대진을 진행 순서대로 한 화면에
    await admin.getByRole('navigation', { name: '대진 목록' }).getByRole('button', { name: /^1코트 전체 대진/ }).click();
    await admin.getByRole('region', { name: '1코트 전체 대진' }).waitFor();
    await admin.setViewportSize({ width: VIEWPORT.admin.width, height: 1_400 });   // 화면보다 길다 — 위쪽 머리 줄에 가리지 않게 잠시 키운다
    await shot(admin.locator('.bracket-board'), 'a09-court');
    await admin.setViewportSize(VIEWPORT.admin);
    await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진별' }).click();   // 보기는 탭 세션에 남는다 — 처음 보기(대진별)로 되돌려 둔다
    // 이름 옆 ⇄ 의 후보 창(C-148·C-174) — 바꾸지 않고 찍은 뒤 닫는다. 화면 가운데 큰 창이라 화면 그대로 찍는다
    await admin.getByRole('button', { name: /^제\d+경기 청 합성 남\d+ 바꾸기$/ }).first().click();
    await admin.locator('.swap-picker').waitFor();
    await shot(admin, 'a09-swap');
    await admin.keyboard.press('Escape');
  } finally {
    await api('DELETE', `/api/admin/tournaments/${made.tournament.id}`, { confirmName: name });
  }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const { admin, tournament, court } = await adminSetup(browser);
  await runCourt(browser, court);
  await adminAfter(admin, tournament);
  await bracketShot(admin);
  console.log(`끝 — 대회 '${TOURNAMENT}'(id ${tournament.id})는 로컬 D1 에 남겨 둔다.`);
} finally {
  await browser.close();
}
