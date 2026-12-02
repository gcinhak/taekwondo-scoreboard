// 화면 종단 시험 E(PRD §13.1) — 부심 3·운영자·전광판·대회 관리 창으로 경기 하나를 처음부터 확정까지, 그리고 다음 경기 불러오기.
// 완주, 브라우저 콘솔 오류 0, 화면의 값이 기대와 같은지 본다. 합성 이름만 쓴다(N-45).
import { expect, test } from '@playwright/test';
import { boardSide, createTournament, openAdmin, openBoard, openJudge, openOperator } from './helpers.js';

const TAG_NAME = '<b>합성 청</b>';          // C-95 — 글자로만 보여야 한다
const SCRIPT_TEAM = '<script>alert(1)</script>';

test('E C-123 C-95 C-68 C-77 C-110 C-69 C-129 C-104 경기 하나를 처음부터 확정까지, 콘솔 오류 없이', async ({ browser }) => {
  const errors = [];
  const { tournament, court, matches } = await createTournament([
    { chungName: TAG_NAME, chungTeam: SCRIPT_TEAM, hongName: '합성 홍', hongTeam: '가상고' },
    { chungName: '합성 청둘', chungTeam: '가상중', hongName: '합성 홍둘', hongTeam: '가상고' },
  ]);
  const [m1, m2] = matches;

  // C-123 — 운영자는 코트 주소 + PIN, 전광판은 링크만으로
  const op = await openOperator(browser, court, errors);
  const board = await openBoard(browser, court, errors);
  const judges = [];
  for (const seat of [1, 2, 3]) judges.push(await openJudge(browser, court, seat, errors));
  const [j1, j2, j3] = judges;
  const chung = boardSide(board, 'chung');
  const hong = boardSide(board, 'hong');

  // 대기 화면(F-24) → 불러오기. C-95 이름의 태그는 글자 그대로
  await expect(board.locator('.overlay.idle .title')).toHaveText(`다음 경기 — 제${m1.number}경기`);
  await op.getByRole('button', { name: `제${m1.number}경기 불러오기` }).click();
  await expect(chung.locator('.name')).toHaveText(TAG_NAME);
  await expect(chung.locator('.team')).toHaveText(SCRIPT_TEAM);
  await expect(board.locator('#app script, #app b')).toHaveCount(0);
  // 부심·전광판이 다 붙어 경고 띠가 없을 때 가운데 칸(정정 사유·점수 판·경기 기록)은 1366×768 한 화면에 들어간다
  const midOverflow = () => op.locator('.col-mid').evaluate((n) => n.scrollHeight - n.clientHeight);
  expect(await midOverflow()).toBeLessThanOrEqual(0);

  // C-110 — 단축키만으로: Space 시작
  await op.locator('body').press('Space');
  await expect(board.locator('.centre .clock')).toHaveClass(/running/);

  // 부심 둘이 청 몸통(정족수 2) → 전광판 2점, 강조(C-68), 부심 화면 전송 확인(F-42)
  await j1.getByRole('button', { name: '청 몸통' }).click();
  await j2.getByRole('button', { name: '청 몸통' }).click();
  await expect(j1.locator('.pad-note')).toHaveText('전송됨 ✓');
  await expect(chung.locator('.score')).toHaveText('2');
  await expect(chung.locator('.flash-text')).toHaveText('+2');

  // C-110 — P 로 홍 감점: 홍 감점 1, 청 +1(전광판 '감점' 강조)
  await op.locator('body').press('KeyP');
  await expect(hong.locator('.foot')).toContainText('감점 1');
  await expect(hong.locator('.flash-text')).toHaveText('감점');
  await expect(chung.locator('.score')).toHaveText('3');

  // C-77 — 사유를 골라 홍 주먹 추가 → 전광판에 곧바로, 이벤트 목록에 사유
  const reasons = op.getByRole('radiogroup', { name: '정정 사유' });
  await reasons.getByText('오입력', { exact: true }).click();   // 배지(라디오) — 글자 알약을 누른다
  await expect(reasons.getByRole('radio', { name: '오입력' })).toBeChecked();
  await op.getByRole('button', { name: '홍 주먹 추가' }).click();
  await expect(hong.locator('.score')).toHaveText('1');
  const events = op.getByRole('region', { name: '경기 기록' });
  await expect(events).toContainText('오입력');
  await expect(reasons.getByRole('radio', { name: '주심 정정' })).toBeChecked();   // 한 번 쓰면 기본값으로 돌아간다(C-166)

  // C-77 — 감점 취소(사유와 함께) → 홍 감점 0·청 2, Ctrl+Z 로 되돌리면 다시 감점 1(C-110)
  await events.getByRole('listitem').filter({ hasText: '감점' }).first().getByRole('button', { name: /번 취소$/ }).click();
  await expect(hong.locator('.foot')).toContainText('감점 0');
  await expect(chung.locator('.score')).toHaveText('2');
  await op.locator('body').press('Control+KeyZ');
  await expect(hong.locator('.foot')).toContainText('감점 1');
  await expect(chung.locator('.score')).toHaveText('3');

  // C-110 — Q 로 청 감점(홍 +1), Ctrl+Z 로 되돌리기
  await op.locator('body').press('KeyQ');
  await expect(chung.locator('.foot')).toContainText('감점 1');
  await expect(hong.locator('.score')).toHaveText('2');
  await op.locator('body').press('Control+KeyZ');
  await expect(chung.locator('.foot')).toContainText('감점 0');
  await expect(hong.locator('.score')).toHaveText('1');

  // 라운드 끝 — Space 정지, 보정으로 1초 남기고 다시 시작 → 끝나면 제시 승자를 Enter 로 확정(C-110)
  await op.locator('body').press('Space');
  await expect(board.locator('.centre .clock')).toHaveClass(/stopped/);
  await op.getByRole('button', { name: '시간 수정' }).click();
  await op.getByRole('dialog').getByRole('textbox').fill('0:01');
  await op.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await op.locator('body').press('Space');
  await expect(op.getByRole('button', { name: /^확정\s+\[Enter\]$/ })).toBeVisible({ timeout: 10_000 });
  await op.locator('body').press('Enter');

  // C-69 — 휴식 화면(F-22): 카운트다운과 라운드 결과
  await expect(board.locator('.overlay.rest .title')).toHaveText('휴식');
  await expect(board.locator('.overlay.rest .rounds')).toContainText('청 승');
  // 휴식 중에는 '휴식 중 감점' 배지가 더해져 정정 사유 줄이 두 줄이 되어도 가운데 칸(점수·경기 기록)은 넘치지 않는다(1366×768)
  await expect(op.getByRole('radiogroup', { name: '휴식 중 감점' })).toBeVisible();
  expect(await midOverflow()).toBeLessThanOrEqual(0);

  // C-129 — 2선승이 아닌 결과: 유형·승자·메모를 골라 확정 → 전광판 종료 화면(F-23)
  await op.getByRole('button', { name: '휴식 건너뛰기' }).click();
  await op.getByRole('button', { name: '다른 결과 입력' }).click();
  const dialog = op.getByRole('dialog');
  await dialog.getByRole('combobox', { name: '결과 유형' }).selectOption('RSC');
  await dialog.getByRole('combobox', { name: '승자' }).selectOption('chung');
  await dialog.getByRole('textbox', { name: '메모(선택)' }).fill('합성 메모');
  await dialog.getByRole('button', { name: '확인' }).click();
  await expect(board.locator('.overlay.final .title')).toHaveText(`청 ${TAG_NAME} 승`);
  await expect(board.locator('.overlay.final .type')).toHaveText('주심직권승');
  await expect(j3.getByRole('heading', { name: '경기가 끝났습니다' })).toBeVisible();

  // 대회 관리 화면 — 끝난 경기는 '결과 고치기'로 바뀐다(결과가 D1 에 남았다)
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await expect(admin.getByRole('button', { name: `제${m1.number}경기 결과 고치기` })).toBeVisible();

  // C-104 — 확정 뒤 다음 경기 불러오기는 한 번 더 확인한다(앞 경기 확정을 더는 되돌릴 수 없다). 거절하면 그대로
  const asked = [];
  op.once('dialog', (d) => { asked.push(d.message()); return d.dismiss(); });
  await op.getByRole('button', { name: `제${m2.number}경기 불러오기` }).click();
  await expect.poll(() => asked).toEqual([expect.stringContaining('확정을 더는 되돌릴 수 없습니다')]);
  await op.waitForTimeout(500);   // 거절했으니 아무 명령도 가지 않았다 — 잠시 뒤에도 종료 화면 그대로
  await expect(board.locator('.overlay.final')).toBeVisible();
  op.once('dialog', (d) => d.accept());
  await op.getByRole('button', { name: `제${m2.number}경기 불러오기` }).click();
  await expect(board.locator('.centre .number')).toHaveText(`제${m2.number}경기`);
  await expect(chung.locator('.score')).toHaveText('0');

  expect(errors).toEqual([]);
});
