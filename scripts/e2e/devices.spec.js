// 화면 종단 시험 E — 기기별 동작(PRD §13 C-119, C-124, C-126, C-67, C-115, C-131). 합성 이름만 쓴다(N-45).
import { expect, test } from '@playwright/test';
import { boardSide, createTournament, openBoard, openJudge, openNamedBoard, openOperator } from './helpers.js';

const PAIR = { chungName: '합성 청', chungTeam: '가상중', hongName: '합성 홍', hongTeam: '가상고' };

/** 운영자가 첫 경기를 불러와 시계를 시작한다(부심이 정족수만큼 앉은 뒤). */
async function startMatch(op, match) {
  await op.getByRole('button', { name: `제${match.number}경기 불러오기` }).click();
  await expect(op.locator('.top-bar .match')).toContainText(`제${match.number}경기`);   // 불러온 뒤에 시작(경쟁 없이)
  await op.locator('body').press('Space');
  await expect(op.getByRole('region', { name: '시계' })).toContainText('진행');
}

/** 부심 창의 WebSocket 을 가운데서 이어 주다가, 켜면 서버의 확인(ack)만 버린다(C-124 — 서버 응답을 막는다). */
function ackBlocker() {
  const state = { drop: false };
  const prepare = (page) => page.routeWebSocket(/\/ws\/court\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => { if (!(state.drop && JSON.parse(m).type === 'ack')) ws.send(m); });
  });
  return { state, prepare };
}

test('E C-124 C-126 C-119 부심 — 전송 확인·전송 실패, 좌우 바꾸기, 같은 기기의 두 창', async ({ browser }) => {
  const errors = [];
  const { court, matches } = await createTournament([PAIR]);
  const op = await openOperator(browser, court, errors);
  const board = await openBoard(browser, court, errors);
  const blocker = ackBlocker();
  const j1 = await openJudge(browser, court, 1, errors, { prepare: blocker.prepare });
  const j2 = await openJudge(browser, court, 2, errors);
  await startMatch(op, matches[0]);

  // C-124 — 누르면 '전송됨', 서버 확인을 1초 넘게 막으면 '전송 실패'가 크게
  await j1.getByRole('button', { name: '홍 주먹' }).click();
  await expect(j1.locator('.pad-note')).toHaveText('전송됨 ✓');
  blocker.state.drop = true;
  await j1.getByRole('button', { name: '홍 주먹' }).click();
  await expect(j1.locator('.pad-failure')).toHaveText('전송 실패 — 서버 응답이 없습니다.', { timeout: 3_000 });
  blocker.state.drop = false;

  // C-126 — 좌우를 바꾸면 색과 글자가 함께 옮겨 가고, 청 버튼은 그대로 청 입력을 보낸다
  await expect(j2.locator('.side.left')).toHaveClass(/chung/);
  await j2.getByRole('button', { name: '설정' }).click();
  await j2.getByRole('button', { name: /^좌우: 청 \| 홍/ }).click();
  await j2.getByRole('button', { name: '닫기' }).click();
  await expect(j2.locator('.side.left')).toHaveClass(/hong/);
  await expect(j2.locator('.side.left h2')).toHaveText('홍');
  await j2.getByRole('button', { name: '청 머리' }).click();
  await j1.getByRole('button', { name: '청 머리' }).click();
  await expect(boardSide(board, 'chung').locator('.score')).toHaveText('3');

  // C-119 — 같은 기기(같은 저장소)에서 창을 하나 더 열면 나중 창이 자리를 갖고 먼저 창에 알림, 입력은 한 번만
  const second = await j2.context().newPage();
  await second.goto(`/c/${court.code}`);
  await expect(second.locator('.seat-badge')).toHaveText('부심 2');
  await expect(j2.getByRole('heading', { name: '다른 창에서 열렸습니다' })).toBeVisible();
  await expect(j2.getByRole('button', { name: '청 몸통' })).toHaveCount(0);   // 밀려난 창으로는 입력할 수 없다
  await second.getByRole('button', { name: '청 몸통' }).click();
  await j1.getByRole('button', { name: '청 몸통' }).click();
  await expect(boardSide(board, 'chung').locator('.score')).toHaveText('5');
  await expect(op.getByRole('region', { name: '이벤트 목록' }).getByRole('listitem').filter({ hasText: '득점 · 청 · BK' })).toHaveCount(1);

  expect(errors).toEqual([]);
});

test('E C-67 C-115 전광판 — 표시 항목, 전광판마다 좌우, 버저 시험은 고른 전광판에서만', async ({ browser }) => {
  const errors = [];
  const { court, matches } = await createTournament([PAIR]);
  const op = await openOperator(browser, court, errors);
  const one = await openNamedBoard(browser, court, errors, '전광판 1');
  const two = await openNamedBoard(browser, court, errors, '전광판 2');
  await op.getByRole('button', { name: `제${matches[0].number}경기 불러오기` }).click();

  // C-67 — F-20 항목: 코트·부문, 경기 번호, 시계, 라운드, 이름·소속, 점수, 감점, 라운드 승
  const b = one.page;
  await expect(b.locator('.head')).toHaveText('1코트 · 합성 부문');
  await expect(b.locator('.centre .number')).toHaveText(`제${matches[0].number}경기`);
  await expect(b.locator('.centre .clock')).toHaveText('2:00');
  await expect(b.locator('.centre .round')).toHaveText('1라운드');
  for (const [color, name, team] of [['chung', '합성 청', '가상중'], ['hong', '합성 홍', '가상고']]) {
    const side = boardSide(b, color);
    await expect(side.locator('.name')).toHaveText(name);
    await expect(side.locator('.team')).toHaveText(team);
    await expect(side.locator('.score')).toHaveText('0');
    await expect(side.locator('.foot')).toHaveText('감점 0라운드 승 0');
  }

  // C-115 — 전광판 1만 좌우를 바꾸면 두 전광판이 서로 반대 방향
  const boards = op.getByRole('region', { name: '전광판' });
  await expect(boards.getByRole('listitem')).toHaveCount(2);
  await boards.getByRole('button', { name: `${one.name} 좌우 바꾸기` }).click();
  await expect(one.page.locator('.body > .side').first()).toHaveClass(/hong/);
  await expect(two.page.locator('.body > .side').first()).toHaveClass(/chung/);

  // C-115 — 버저 시험은 고른 전광판에만(어느 전광판인지 이름을 띄운다)
  await boards.getByRole('button', { name: `${two.name} 버저 시험` }).click();
  await expect(two.page.locator('.test-badge')).toHaveText(`버저 시험 — ${two.name}`);
  await expect(one.page.locator('.test-badge')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('E C-131 진단 — 자리별 왕복 지연과 이 경기의 측정값', async ({ browser }) => {
  const errors = [];
  const { court, matches } = await createTournament([PAIR]);
  const op = await openOperator(browser, court, errors);
  const j1 = await openJudge(browser, court, 1, errors);
  const j2 = await openJudge(browser, court, 2, errors);
  await startMatch(op, matches[0]);
  await j1.getByRole('button', { name: '청 몸통' }).click();
  await j2.getByRole('button', { name: '청 몸통' }).click();

  await op.getByText('진단', { exact: true }).click();

  const diag = op.locator('.diag-panel');
  await expect(diag.locator('.diag-seats li')).toHaveCount(2);
  await expect(diag.locator('.diag-seats')).toContainText(/부심 1\s*왕복 \d+ms/);
  await expect(diag.locator('.diag-lines dt').first()).toBeVisible();
  expect(await diag.locator('.diag-lines dd').count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
