// 화면 종단 시험 도우미 — 합성 관리자 세션(.dev.vars 의 SESSION_SECRET 으로 서명), 합성 대회 만들기, 역할별 창 열기,
// 브라우저 콘솔 오류 모으기. 기기마다 브라우저 문맥을 따로 둔다(localStorage 의 기기 토큰이 섞이지 않게 — 실제 기기처럼).
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { PORT } from '../../playwright.config.js';
import { signSession } from '../../src/lib/session.js';

export const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_EMAIL = 'boot@gvcs-mg.org';
const SESSION_TTL_SEC = 3_600;
const VIEWPORT = Object.freeze({
  judge: { width: 844, height: 390 }, operator: { width: 1366, height: 768 }, board: { width: 1280, height: 720 }, admin: { width: 1280, height: 800 },
});
// 바깥 출처(Google 로그인 스크립트)가 시험 환경에서 내는 오류 — 화면 코드의 오류가 아니다(HANDOFF '로컬 Google 로그인' 참고)
const IGNORED_CONSOLE = [/accounts\.google\.com/, /\[GSI_LOGGER\]/, /Cross-Origin-Opener-Policy/];

async function sessionValue() {
  const vars = readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8');
  const secret = /^SESSION_SECRET=(.+)$/m.exec(vars)?.[1]?.trim();
  const admins = /^ADMIN_EMAILS=(.+)$/m.exec(vars)?.[1] ?? '';
  if (!secret) throw new Error('.dev.vars 에 SESSION_SECRET 이 없습니다(HANDOFF 2절 로컬 확인 방법).');
  if (!admins.split(',').map((e) => e.trim()).includes(ADMIN_EMAIL)) throw new Error(`.dev.vars 의 ADMIN_EMAILS 에 ${ADMIN_EMAIL} 을 넣어 주십시오.`);
  return signSession(ADMIN_EMAIL, secret, SESSION_TTL_SEC);
}

export async function adminApi(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method, headers: { cookie: `__Host-tkd_session=${await sessionValue()}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${data.error?.code ?? ''}`);
  return data;
}

let seq = 0;
/** 합성 대회 — 코트 하나, 1코트에 경기들(선수 칸은 넘긴 값). 코트의 코드·PIN·전광판 키와 경기 목록을 돌려준다. */
export async function createTournament(matches) {
  seq += 1;
  const created = await adminApi('POST', '/api/admin/tournaments', {
    name: `합성 종단 대회 ${Date.now()}-${seq}`, startsOn: '2099-11-07', endsOn: '2099-11-07', courts: ['1코트'],
  });
  const court = created.courts[0];
  const added = [];
  for (const m of matches) {
    added.push((await adminApi('POST', `/api/admin/tournaments/${created.tournament.id}/matches`, { courtId: court.id, division: '합성 부문', ...m })).match);
  }
  return { tournament: created.tournament, court, matches: added };
}

/** 페이지의 콘솔 오류·처리되지 않은 예외를 errors 에 모은다. */
function watchConsole(page, label, errors) {
  page.on('console', (m) => {
    if (m.type() === 'error' && !IGNORED_CONSOLE.some((re) => re.test(m.text()))) errors.push(`${label}: ${m.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`${label}: ${err.message}`));
}

export async function openPage(browser, role, label, errors) {
  const context = await browser.newContext({ viewport: VIEWPORT[role] });
  const page = await context.newPage();
  watchConsole(page, label, errors);
  return page;
}

/** 코트 주소 → PIN 으로 참여(C-123). */
async function joinWithPin(page, path, pin) {
  await page.goto(path);
  await page.locator('#pin').fill(pin);
  await page.getByRole('button', { name: '참여' }).click();
}

/** 기록원 — PIN 으로 참여. prepare(page)는 페이지를 열기 전에 부른다(WebSocket 가로채기 등). */
export async function openOperator(browser, court, errors, label = '운영자', { prepare } = {}) {
  const page = await openPage(browser, 'operator', label, errors);
  await prepare?.(page);
  await joinWithPin(page, `/op/${court.code}`, court.operatorPin);
  await expect(page.getByRole('region', { name: '시계' })).toBeVisible();
  return page;
}

/** 부심 — PIN 으로 참여하고 자리를 고른다. prepare(page)는 페이지를 열기 전에 부른다(WebSocket 가로채기 등). */
export async function openJudge(browser, court, seat, errors, { prepare } = {}) {
  const page = await openPage(browser, 'judge', `부심 ${seat}`, errors);
  await prepare?.(page);
  await joinWithPin(page, `/c/${court.code}`, court.judgePin);
  await page.getByRole('button', { name: new RegExp(`^부심 ${seat} — `) }).click();
  await expect(page.locator('.seat-badge')).toHaveText(`부심 ${seat}`);
  return page;
}

/** 전광판 — 링크만으로 열리고(로그인 없음, C-123) '시작'으로 소리를 켠다. 운영자 콘솔 목록의 이름(C-70)도 돌려준다. */
export async function openNamedBoard(browser, court, errors, label = '전광판') {
  const page = await openPage(browser, 'board', label, errors);
  await page.goto(`/b/${court.boardKey}`);
  const name = (await page.locator('.board-name').textContent()).split(' — ')[0];
  await page.getByRole('button', { name: '시작' }).click();
  await expect(page.locator('.start')).toHaveCount(0);
  return { page, name };
}

export const openBoard = async (browser, court, errors, label) => (await openNamedBoard(browser, court, errors, label)).page;

/**
 * 대회 관리 화면 — 합성 관리자 세션 쿠키를 넣고 연다. Chrome 프로토콜은 http 주소에 `__Host-` 쿠키를 넣지 못하게 해서,
 * 페이지에서 document.cookie 로 넣는다(127.0.0.1 은 안전한 출처로 쳐서 Secure 쿠키가 붙는다 — HANDOFF '관리 화면 로컬 확인').
 */
export async function openAdmin(browser, errors) {
  const page = await openPage(browser, 'admin', '관리자', errors);
  await page.goto('/');   // 같은 출처에서 쿠키를 먼저 넣는다(로그인 전 /admin 의 /api/me 401 이 콘솔에 남지 않게)
  const value = await sessionValue();
  await page.evaluate((v) => { document.cookie = `__Host-tkd_session=${v}; Path=/; Secure; SameSite=Lax`; }, value);
  await page.goto('/admin');
  return page;
}

/** 전광판 한쪽(청·홍) — 화면 위치가 아니라 색으로 찾는다(좌우를 바꿔도 같은 쪽). */
export const boardSide = (page, color) => page.locator(`.side.${color}`);
