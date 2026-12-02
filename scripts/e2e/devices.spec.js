// 화면 종단 시험 E — 기기별 동작(PRD §13 C-119, C-124, C-126, C-67, C-115, C-131). 합성 이름만 쓴다(N-45).
import { expect, test } from '@playwright/test';
import { makeDraw } from '../../public/shared/bracket.js';
import { adminApi, boardSide, createTournament, openBoard, openJudge, openNamedBoard, openOperator, openPage } from './helpers.js';

const PAIR = { chungName: '합성 청', chungTeam: '가상중', hongName: '합성 홍', hongTeam: '가상고' };

/** 운영자가 첫 경기를 불러와 시계를 시작한다(부심이 정족수만큼 앉은 뒤). */
async function startMatch(op, match) {
  await op.getByRole('button', { name: `제${match.number}경기 불러오기` }).click();
  await expect(op.locator('.top-bar .match')).toContainText(`제${match.number}경기`);   // 불러온 뒤에 시작(경쟁 없이)
  await op.locator('body').press('Space');
  await expect(op.getByRole('region', { name: '시계' })).toContainText('진행');
}

/**
 * 부심 창의 WebSocket 을 가운데서 이어 준다. drop 을 켜면 서버의 확인(ack)만 버리고(C-124 — 서버 응답을 막는다),
 * silent 를 켜면 서버에서 오는 것을 모두 버린다(S-20 — 말없이 끊긴 연결).
 */
function relay() {
  const state = { drop: false, silent: false };
  const prepare = (page) => page.routeWebSocket(/\/ws\/court\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (state.silent || (state.drop && JSON.parse(m).type === 'ack')) return;
      ws.send(m);
    });
  });
  return { state, prepare };
}

test('E C-124 C-126 C-119 부심 — 전송 확인·전송 실패, 좌우 바꾸기, 같은 기기의 두 창', async ({ browser }) => {
  const errors = [];
  const { court, matches } = await createTournament([PAIR]);
  const op = await openOperator(browser, court, errors);
  const board = await openBoard(browser, court, errors);
  const blocker = relay();
  const j1 = await openJudge(browser, court, 1, errors, { prepare: blocker.prepare });
  const j2 = await openJudge(browser, court, 2, errors);
  await startMatch(op, matches[0]);

  // C-124 — 누르면 '전송됨', 서버 확인을 1초 넘게 막으면 '전송 실패'가 크게
  await j1.getByRole('button', { name: '홍 주먹' }).click();
  await expect(j1.locator('.pad-note')).toHaveText('전송됨 ✓');
  blocker.state.drop = true;
  await j1.getByRole('button', { name: '홍 주먹' }).click();
  await expect(j1.locator('.pad-failure')).toHaveText('전송 실패 — 응답이 없습니다. 연결을 확인하세요.', { timeout: 3_000 });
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
  await expect(op.getByRole('region', { name: '경기 기록' }).getByRole('listitem').filter({ hasText: '득점 · 청 · 몸통' })).toHaveCount(1);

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

  await op.getByText('연결 점검', { exact: true }).click();

  const diag = op.locator('.diag-panel');
  await expect(diag.locator('.diag-seats li')).toHaveCount(2);
  await expect(diag.locator('.diag-seats')).toContainText(/부심 1\s*응답 \d+\.\d+초/);
  await expect(diag.locator('.diag-lines dt').first()).toBeVisible();
  expect(await diag.locator('.diag-lines dd').count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('E S-20 S-21 말없이 끊긴 연결 — 3초 뒤 끊김으로 보고 입력을 막고, 다시 이어지면 스스로 붙는다', async ({ browser }) => {
  const errors = [];
  const { court } = await createTournament([PAIR]);
  const link = relay();
  const judge = await openJudge(browser, court, 1, errors, { prepare: link.prepare });

  link.state.silent = true;
  await expect(judge.getByRole('alert').filter({ hasText: '연결이 끊겼습니다' })).toBeVisible({ timeout: 6_000 });
  await judge.waitForTimeout(4_000);   // 다시 붙어도(소켓은 열려도) 서버가 말이 없으면 정상으로 돌아가지 않는다
  await expect(judge.locator('.status-bar .conn')).not.toHaveText('연결 정상');
  link.state.silent = false;

  await expect(judge.locator('.status-bar .conn')).toHaveText('연결 정상', { timeout: 10_000 });
  await expect(judge.locator('.seat-badge')).toHaveText('부심 1');   // 같은 자리로 돌아온다(F-13)
  expect(errors).toEqual([]);
});

test('E C-123 F-13 참여 흐름 — 틀린 PIN 은 알리고, 맞으면 들어가며, 나가면 PIN 화면으로', async ({ browser }) => {
  const errors = [];
  const { court } = await createTournament([PAIR]);
  const op = await openPage(browser, 'operator', '운영자', errors);
  await op.goto(`/op/${court.code}`);
  await expect(op.getByRole('heading', { name: '1코트' })).toBeVisible();

  await op.locator('#pin').fill(court.judgePin);   // 부심 PIN 으로는 운영자가 될 수 없다
  await op.getByRole('button', { name: '참여' }).click();
  await expect(op.locator('#pin-error')).toHaveText('PIN이 맞지 않습니다.');
  await op.locator('#pin').fill(court.operatorPin);
  await op.getByRole('button', { name: '참여' }).click();
  await expect(op.getByRole('region', { name: '시계' })).toBeVisible();

  await op.reload();   // 토큰으로 PIN 없이 돌아온다(F-13)
  await expect(op.getByRole('region', { name: '시계' })).toBeVisible();
  op.once('dialog', (d) => d.accept());
  await op.getByRole('button', { name: '이 기기에서 나가기' }).click();
  await expect(op.locator('#pin')).toBeVisible();
  expect(errors.filter((e) => !e.includes('403'))).toEqual([]);   // 틀린 PIN 의 403 응답은 브라우저가 콘솔에 남긴다
});

test('E 기록원 화면은 한 화면에 맞고(문서 스크롤 없음), 다시 그려도 칸의 스크롤 자리와 펼친 대기 목록을 지킨다', async ({ browser }) => {
  const errors = [];
  const LONG_NAME = '합성청선수이름이아주아주긴경우임';          // 17자 — 점수 판 한 줄보다 길다
  const LONG_TEAM = '가상특별시가상구가상동가상중학교태권도부합성소속명';   // 25자
  const { court, matches } = await createTournament(Array.from({ length: 7 }, (_, i) => (i === 0
    ? { chungName: LONG_NAME, chungTeam: LONG_TEAM, hongName: '합성 홍1' }
    : { chungName: `합성 청${i + 1}`, hongName: `합성 홍${i + 1}` })));
  const op = await openOperator(browser, court, errors, '기록원');
  await op.getByRole('button', { name: `제${matches[0].number}경기 불러오기` }).click();
  await expect(op.locator('.top-bar .match')).toContainText(`제${matches[0].number}경기`);

  // 세 칸이 화면 높이에 맞춰져 페이지는 스크롤되지 않고, 다음 경기는 4경기까지만 바로 보인다(나머지 2경기는 접혀 있다)
  expect(await op.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  // 점수 판 — 청/홍 꼬리표가 붙어도 제목의 접근성 이름은 '청 이름'이고, 긴 이름·소속은 줄임표로 한 줄에 머물러 청·홍 판 너비가 같고 가운데 칸이 가로로 넘치지 않는다
  // (세로 맞춤은 부심·전광판이 있어 경고 띠가 없는 match.spec.js 에서 본다 — 여기서는 띠가 두 줄이라 가운데 칸이 조금 스크롤된다)
  await expect(op.getByRole('heading', { name: `청 ${LONG_NAME}`, exact: true })).toBeVisible();
  const widths = await op.locator('.score-panel').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().width));
  expect(widths[0]).toBe(widths[1]);
  expect(await op.locator('.col-mid').evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  expect(await op.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const queue = op.getByRole('region', { name: '대기 목록' });
  await expect(queue.getByRole('button', { name: /경기 불러오기$/ })).toHaveCount(4);
  await queue.getByText('나머지 2경기').click();
  await expect(queue.getByRole('button', { name: `제${matches[6].number}경기 불러오기` })).toBeVisible();

  // 오른쪽 칸을 내려 둔 채 설정을 바꾸면(서버 보기 → 다시 그림) 스크롤 자리와 펼침이 그대로다
  await op.locator('.col-right').evaluate((n) => { n.scrollTop = 120; });
  await op.getByRole('button', { name: '부심 설정…' }).click();
  const dialog = op.getByRole('dialog');
  await dialog.locator('select').first().selectOption('2');
  await dialog.locator('select').nth(1).selectOption('2');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);   // 기록원 직접 입력은 부심 설정에 없다(머리 줄 단추)
  await dialog.getByRole('button', { name: '확인' }).click();
  await expect(op.getByRole('region', { name: '부심 자리' }).locator('.seat-row')).toHaveCount(2);
  expect(await op.locator('.col-right').evaluate((n) => n.scrollTop)).toBe(120);
  await expect(queue.locator('details')).toHaveJSProperty('open', true);

  // F-59 기록원 직접 입력 — 부심 설정 왼쪽의 켜고 끄는 단추. 누르면 안내와 함께 다시 묻고, '예'일 때만 바뀐다
  const solo = op.locator('.top-bar').getByRole('button', { name: '기록원 직접 입력' });
  const buttons = await op.locator('.top-bar button').allTextContents();
  expect(buttons.indexOf('부심 설정…') - buttons.findIndex((t) => t.startsWith('기록원 직접 입력'))).toBe(1);
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await solo.click();
  await expect(dialog.getByRole('heading', { name: '기록원 직접 입력을 켤까요?' })).toBeVisible();
  await expect(dialog).toContainText('부심의 누름은 받지 않습니다');
  await dialog.getByRole('button', { name: '아니요' }).click();
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await solo.click();
  await dialog.getByRole('button', { name: '예' }).click();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');
  await expect(op.getByRole('button', { name: '청 직접 몸통', exact: true })).toBeVisible();
  await solo.click();
  await expect(dialog.getByRole('heading', { name: '기록원 직접 입력을 끌까요?' })).toBeVisible();
  await dialog.getByRole('button', { name: '예' }).click();
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await expect(op.getByRole('button', { name: '청 직접 몸통', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('E C-134 F-67 노트북 한 대 운영 — 머리 줄 토글을 켜면 기록원 직접 입력도 함께 켜지고, TV 전광판 창이 기록원 권한으로 열린다', async ({ browser }) => {
  const errors = [];
  const { court, matches } = await createTournament([{ chungName: '합성 청', hongName: '합성 홍' }, { chungName: '합성 청둘', hongName: '합성 홍둘' }]);
  const op = await openOperator(browser, court, errors, '기록원');
  await op.getByRole('button', { name: `제${matches[0].number}경기 불러오기` }).click();
  await expect(op.locator('.top-bar .match')).toContainText(`제${matches[0].number}경기`);

  // 머리 줄: [노트북 한 대 운영] [기록원 직접 입력] [부심 설정…] — 둘 다 켜고 끄는 단추
  const top = op.locator('.top-bar');
  const laptop = top.getByRole('button', { name: '노트북 한 대 운영' });
  const solo = top.getByRole('button', { name: '기록원 직접 입력' });
  const labels = await top.locator('button').allTextContents();
  const at = (text) => labels.findIndex((t) => t.startsWith(text));
  expect([at('노트북 한 대 운영'), at('기록원 직접 입력')]).toEqual([at('부심 설정…') - 2, at('부심 설정…') - 1]);
  await expect(laptop).toHaveAttribute('aria-pressed', 'false');
  await expect(solo).toHaveAttribute('aria-pressed', 'false');

  await laptop.click();
  const dialog = op.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '노트북 한 대로 운영할까요?' })).toBeVisible();
  await expect(dialog).toContainText('확장 화면');
  const opened = op.waitForEvent('popup');
  await dialog.getByRole('button', { name: '예' }).click();
  const tv = await opened;
  tv.on('pageerror', (err) => errors.push(`TV: ${err.message}`));
  await expect(tv).toHaveURL(new RegExp(`/op/${court.code}/board$`));   // 전광판 링크 없이 기록원 권한으로
  await expect(laptop).toHaveAttribute('aria-pressed', 'true');
  await expect(solo).toHaveAttribute('aria-pressed', 'true');          // 함께 켜진다
  await tv.getByRole('button', { name: '시작' }).click();
  const boards = op.getByRole('region', { name: '전광판' });
  await expect(boards.locator('.board-row')).toContainText('소리 켜짐');
  await expect(boards.getByRole('button', { name: 'TV 전광판 창 열기' })).toBeVisible();

  // 부심 없이 시작하고 직접 득점이 TV 전광판에 나온다. 시계가 가는 동안은 토글을 바꿀 수 없다
  await op.locator('body').press('Space');
  await expect(laptop).toBeDisabled();
  await op.getByRole('button', { name: '청 직접 몸통', exact: true }).click();
  await expect(tv.locator('.side.chung .score')).toHaveText('2');
  await op.locator('body').press('Space');

  // 끄기 — 다시 묻고, 끄면 토글이 꺼지고 TV 창 단추도 사라진다
  await laptop.click();
  await expect(dialog.getByRole('heading', { name: '노트북 한 대 운영을 끝낼까요?' })).toBeVisible();
  await dialog.getByRole('button', { name: '예' }).click();
  await expect(laptop).toHaveAttribute('aria-pressed', 'false');
  await expect(boards.getByRole('button', { name: 'TV 전광판 창 열기' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('E C-146 F-09 전광판 대진표 — 경기 사이에 안내 화면과 10초씩 번갈아 대진표를 보이고 다음 경기를 강조한다. 기록원이 끄면 안내 화면만', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const four = ['갑', '을', '병', '정'].map((n, i) => ({ name: `합성 판${n}`, grade: '9학년', sex: '남자', weight: 50 + i, team: `${i + 1}반` }));
  const draw = makeDraw(four, { classes: 1, courts: [{ id: court.id, name: court.name, position: 1 }], rand: () => 0.42 });
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches.map((m) => ({ ...m, presetId: null })) });
  const op = await openOperator(browser, court, errors);
  const board = await openBoard(browser, court, errors);

  await expect(board.locator('.overlay.idle')).toContainText('다음 경기 — 제101경기');
  const screen = board.locator('.bracket-screen');
  await expect(screen).toBeVisible({ timeout: 12_000 });   // 10초 뒤 대진표
  await expect(screen.locator('.b-title')).toContainText('9학년 남자 대진표');
  await expect(screen.locator('.b-card.focus')).toContainText('제101경기');
  await expect(screen.locator('.b-card.focus .b-next')).toHaveText('다음 경기');
  await expect(screen.locator('.b-card')).toHaveCount(4);
  await expect(board.locator('.overlay.idle')).toBeVisible({ timeout: 12_000 });   // 다시 안내 화면

  const toggle = op.getByRole('button', { name: '대진표 보이기' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await board.waitForTimeout(11_000);
  await expect(screen).toHaveCount(0);   // 끄면 안내 화면만
  expect(errors).toEqual([]);
});
