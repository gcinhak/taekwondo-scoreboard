// 대회 관리 화면 — 규칙 만들기(F-02: 공식 규칙의 값을 가져오거나 처음부터), 탭(흐름 순서, 기본 현황, 대회 종료),
// 경기 목록 양식의 규칙·코트 안내(F-03 — '#' 안내 줄, 쓸 수 있는 이름을 알리는 오류), 명단으로 대진 짜기(F-09).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { makeDraw } from '../../public/shared/bracket.js';
import { WT_2026_06 } from '../../public/shared/preset.js';
import { MATCH_COLUMNS } from '../../public/shared/match-list.js';
import { readXlsx } from '../../public/shared/xlsx.js';
import { adminApi, createTournament, openAdmin } from './helpers.js';

const FULL_RULES = Object.freeze({
  roundMs: '50', restMs: '30', kyeshiMs: '60', pointGap: '', penaltyLimit: '5', 'points.punch': '1', 'points.body': '2', 'points.head': '3',
  'points.turnMultiplier': '2', judges: '3', quorum: '2', windowMs: '1', turnWindowMs: '2', repeatMs: '0.3',
});

test('F-02 규칙 만들기 — 공식 규칙을 가져오면 값이 채워지고(다른 값 강조·바뀐 칸 표시), 고칠 칸은 칸마다 알리며, 처음부터는 빈 칸을 모두 채워야 만들어진다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}`);   // 탭이 없으면 현황
  const tabs = admin.getByRole('navigation', { name: '대회 메뉴' }).getByRole('link');
  await expect(tabs).toHaveText(['코트', '규칙', '대진', '접속', '현황', '대회 종료']);   // 대회 관리 흐름 순서(접속 — K25)
  await expect(admin.locator('nav.tabs a[aria-current="page"]')).toHaveText('현황');
  await admin.locator('.page-head h2').evaluate((h) => { h.dataset.kept = 'yes'; });   // 탭을 옮겨도 제목·탭 줄은 다시 그리지 않는다
  await tabs.filter({ hasText: '규칙' }).click();
  await expect(admin.locator('nav.tabs a[aria-current="page"]')).toHaveText('규칙');
  await expect(admin.locator('.page-head h2')).toHaveAttribute('data-kept', 'yes');
  await expect(admin.getByRole('banner').getByRole('link', { name: '← 대회 목록' })).toBeVisible();   // 머리 줄로 옮김
  await admin.setViewportSize({ width: 1366, height: 657 });   // 1366×768 노트북에서 브라우저 틀을 뺀 높이 — 편집 창이 스크롤된다

  // 공식 규칙 가져오기 — 기본 규칙(WT 2026-06)이 먼저 골라져 있고, 다른 공식 규칙은 기본과 다른 값을 강조한다
  await admin.getByRole('button', { name: '규칙 만들기' }).click();
  const choices = admin.getByRole('radiogroup', { name: '시작할 값' });
  await expect(choices.locator('label.choice strong')).toHaveText(['WT 2026-06 가져오기', 'KTA 2026 가져오기', '처음부터 만들기']);
  await expect(choices.getByRole('radio').first()).toBeChecked();
  const cards = choices.locator('label.choice');
  await expect(cards.nth(0).locator('.rule-fact')).toHaveCount(7);   // 체급(C-153) 포함
  await expect(cards.nth(0).locator('.rule-fact.differs')).toHaveCount(0);
  await expect(cards.nth(1).locator('.rule-fact.differs')).toHaveText([/^점수차승 12점/, /^마지막 10초 소극 감점 2점 없음/, /^체급 KTA 고등부/]);
  await choices.getByText('KTA 2026 가져오기', { exact: true }).click();
  await admin.getByRole('button', { name: '다음' }).click();
  await expect(admin.getByRole('heading', { name: 'KTA 2026 값으로 규칙 만들기' })).toBeVisible();

  // 편집 창 — 복사본 이름이 골라진 채로 열리고, 칸은 네 묶음. 만들기 단추는 스크롤하지 않아도 보인다
  const dialog = admin.getByRole('dialog');
  const name = admin.locator('[data-path="name"]');
  await expect(name).toBeFocused();
  expect(await name.evaluate((n) => [n.selectionStart, n.selectionEnd])).toEqual([0, 'KTA 2026 복사본'.length]);
  await expect(dialog.locator('fieldset > legend')).toHaveText([/^경기 시간/, /^승패와 감점/, /^기술별 점수/, /^부심 판정/, /^체급/]);
  await expect(admin.getByLabel('남자 체급 상한(kg)')).toHaveValue('52, 56, 60, 64, 68, 72, 76, 80, 84');   // KTA 2026 — KTA 고등부(C-153)
  await expect(dialog.getByRole('group', { name: '경기 시간' }).getByLabel('라운드 시간', { exact: true })).toHaveValue('120');
  await expect(admin.locator('[data-path="pointGap"]')).toHaveValue('12');
  const create = dialog.getByRole('button', { name: '만들기', exact: true });
  await expect(create).toBeInViewport();

  // 키보드(Tab)로 칸을 차례로 옮겨도 초점 칸이 아래 칸(오류·단추)에 가리지 않는다
  const hiddenByFoot = [];
  for (let i = 0; i < 16; i += 1) {
    await admin.keyboard.press('Tab');
    hiddenByFoot.push(await admin.evaluate(() => {
      const node = document.activeElement;
      const foot = node?.closest('dialog')?.querySelector('.dialog-foot');
      return node?.dataset.path && foot && node.getBoundingClientRect().bottom > foot.getBoundingClientRect().top ? node.dataset.path : null;
    }));
  }
  expect(hiddenByFoot.filter(Boolean)).toEqual([]);

  // 바꾼 칸에는 '바뀜'(이름은 빼고)
  await name.fill('합성 중등부 1분 30초');
  await admin.locator('[data-path="roundMs"]').fill('90');
  await expect(dialog.locator('.rule-field.changed')).toHaveCount(1);
  await expect(dialog.locator('.rule-field.changed [data-path]')).toHaveAttribute('data-path', 'roundMs');

  // 범위를 벗어난 칸은 칸마다 표시하고 첫 칸으로 간다. 오류 문구도 창 아래에 늘 보인다
  await admin.locator('[data-path="restMs"]').fill('15');
  await admin.locator('[data-path="quorum"]').fill('1');
  await create.click();
  await expect(dialog.locator('.error')).toHaveText('빨갛게 표시한 칸을 고치십시오: 휴식 시간, 득점 인정 인원');
  await expect(dialog.locator('.error')).toBeInViewport();
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(2);
  await expect(admin.locator('[data-path="restMs"]')).toBeFocused();
  await admin.locator('[data-path="restMs"]').fill('60');   // 고치는 칸은 바로 표시가 풀린다
  await expect(admin.locator('[data-path="restMs"]')).not.toHaveAttribute('aria-invalid', 'true');
  await admin.locator('[data-path="quorum"]').fill('2');
  await expect(dialog.locator('.error')).toHaveText('');   // 표시한 칸을 다 고치면 아래 문구도 지운다

  // 체급(C-153) — 공식 체급표를 불러오면 두 칸이 채워지고 체급 이름이 보인다. 가벼운 것부터가 아니면 그 칸을 알린다
  await admin.getByLabel('공식 체급표 불러오기').selectOption({ label: 'KTA 중등부' });
  await expect(admin.getByLabel('여자 체급 상한(kg)')).toHaveValue('40, 43, 46, 49, 52, 55, 58, 62, 66, 70');
  await expect(dialog.locator('.weight-preview').first()).toHaveText(/^-41kg · -45kg .* \+77kg$/);
  await expect(dialog.locator('.weight-source')).toContainText('KTA 겨루기 경기규칙 2026 제5조');
  const male = admin.getByLabel('남자 체급 상한(kg)');
  await male.fill('45, 41');
  await create.click();
  await expect(dialog.locator('.error')).toHaveText('남자 체급은 가벼운 것부터 겹치지 않게 적습니다.');
  await expect(male).toBeFocused();
  await expect(male).toHaveAttribute('aria-invalid', 'true');
  await male.fill('41, 45, 49, 53, 57, 61, 65, 69, 73, 77');
  await create.click();
  await expect(admin.getByRole('cell', { name: '합성 중등부 1분 30초', exact: true })).toBeVisible();
  await expect(admin.getByRole('row').filter({ hasText: '합성 중등부 1분 30초' })).toContainText('체급 KTA 중등부');

  // 같은 이름은 서버가 거절한다(409) — 문구와 함께 이름 칸을 표시하고 그리로 간다
  await admin.getByRole('button', { name: '규칙 만들기' }).click();
  await admin.getByRole('button', { name: '다음' }).click();
  await name.fill('합성 중등부 1분 30초');
  await create.click();
  await expect(dialog.locator('.error')).toHaveText('같은 이름의 규칙이 이미 있습니다.');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();
  await dialog.getByRole('button', { name: '취소' }).click();

  // 처음부터 — 모든 칸이 비어 있고, 빈 칸이 있으면 어느 칸인지 칸마다 알린다
  await admin.getByRole('button', { name: '규칙 만들기' }).click();
  await admin.getByRole('radiogroup', { name: '시작할 값' }).getByText('처음부터 만들기', { exact: true }).click();
  await admin.getByRole('button', { name: '다음' }).click();
  await expect(admin.getByRole('heading', { name: '처음부터 규칙 만들기' })).toBeVisible();
  for (const path of Object.keys(FULL_RULES)) await expect(admin.locator(`[data-path="${path}"]`)).toHaveValue('');
  await admin.locator('[data-path="name"]').fill('합성 초등부 50초');
  await admin.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(admin.locator('.admin-dialog .error')).toContainText('빈 칸을 채우십시오: 라운드 시간');
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(13);   // 점수차승(비우면 사용 안 함)과 체크칸은 빼고
  await expect(admin.locator('[data-path="roundMs"]')).toBeFocused();
  await expect(dialog.locator('.rule-field.changed')).toHaveCount(0);       // 처음부터는 견줄 원래 값이 없다
  for (const [path, value] of Object.entries(FULL_RULES)) await admin.locator(`[data-path="${path}"]`).fill(value);
  await admin.getByRole('button', { name: '만들기', exact: true }).click();
  const row = admin.getByRole('row').filter({ has: admin.getByRole('cell', { name: '합성 초등부 50초', exact: true }) });
  await expect(row).toContainText('라운드 50초 · 휴식 30초 · 점수차승 없음');
  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);   // 같은 이름의 409 응답은 브라우저가 콘솔에 남긴다
});

/** 인쇄 모양의 A4 너비에서 조각 밖으로 나가는 칸의 글. */
async function overflowingSlips(page) {
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 794, height: 1123 });   // A4 너비(96dpi)
  const out = await page.locator('.slip dd').evaluateAll((dds) => dds
    .filter((dd) => dd.getBoundingClientRect().right > dd.closest('.slip').getBoundingClientRect().right + 0.5).map((dd) => dd.textContent));
  await page.emulateMedia({ media: 'screen' });
  return out;
}

test('F-05 C-180 접속 탭 — 대회를 만들면 안내지 없이 코트 탭으로 가고, [모든 코트 인쇄]는 코트마다 세 조각(PIN·주소는 먹색, 긴 주소도 A4 조각 안)이며 닫을 때 묻지 않는다', async ({ browser }) => {
  const errors = [];
  const admin = await openAdmin(browser, errors);
  await admin.getByRole('button', { name: '새 대회' }).click();
  await admin.getByLabel('대회 이름').fill(`합성 안내지 대회 ${Date.now()}`);
  const created = admin.waitForResponse((r) => r.url().endsWith('/api/admin/tournaments') && r.request().method() === 'POST');
  await admin.getByRole('button', { name: '만들기' }).click();
  const { courts } = await (await created).json();
  await expect(admin.locator('nav.tabs a[aria-current="page"]')).toHaveText('코트');
  await expect(admin.locator('.sheet')).toHaveCount(0);
  await expect(admin.getByRole('button', { name: /재발급/ })).toHaveCount(0);   // 코트 탭에는 이름 바꾸기·코트 추가만

  await admin.getByRole('navigation', { name: '대회 메뉴' }).getByRole('link', { name: '접속' }).click();
  await expect(admin.locator('nav.tabs a[aria-current="page"]')).toHaveText('접속');
  await admin.getByRole('button', { name: '모든 코트 인쇄' }).click();
  await expect(admin.locator('.sheet-page')).toHaveCount(courts.length);
  await expect(admin.locator('.sheet-page').first().locator('.slip')).toHaveCount(3);
  await expect(admin.locator('.slip-operator').first()).toContainText(courts[0].operatorPin);
  await expect(admin.locator('.sheet-help')).toContainText('접속 탭에서 언제든 다시 인쇄');
  await expect(admin.locator('.sheet-help .alert-band.warn')).toHaveCount(0);   // '지금만 볼 수 있습니다' 없음
  const url = admin.locator('.slip-board .fact-url dd').first();
  expect(await url.evaluate((n) => [getComputedStyle(n).color, getComputedStyle(n).whiteSpace])).toEqual(['rgb(21, 25, 34)', 'normal']);
  expect(await overflowingSlips(admin)).toEqual([]);

  let asked = '';
  admin.on('dialog', (d) => { asked = d.message(); d.dismiss(); });
  await admin.getByRole('button', { name: '닫기' }).click();
  await expect(admin.locator('.sheet')).toHaveCount(0);
  await expect(admin.locator('nav.tabs a[aria-current="page"]')).toHaveText('접속');
  expect(asked).toBe('');
  expect(errors).toEqual([]);
});

test('C-177 C-180 접속 탭 — [안내지 인쇄]는 PIN 을 바꾸지 않고, [PIN 재발급]은 따로 물은 뒤 새 PIN 안내지를 열며, 다시 인쇄하면 새 PIN 이 나온다', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/access`);
  const row = admin.getByRole('row').filter({ has: admin.getByRole('cell', { name: '1코트', exact: true }) });
  await expect(row).toContainText(court.code);
  await expect(row).toContainText('인쇄할 수 있음');

  await row.getByRole('button', { name: '1코트 안내지 인쇄' }).click();
  await expect(admin.locator('.sheet-page')).toHaveCount(1);
  await expect(admin.locator('.slip-operator')).toContainText(court.operatorPin);
  await expect(admin.locator('.slip-judge')).toContainText(court.judgePin);
  await admin.getByRole('button', { name: '닫기' }).click();
  await expect(admin.locator('.sheet')).toHaveCount(0);

  await row.getByRole('button', { name: '1코트 PIN 재발급' }).click();
  const dialog = admin.getByRole('dialog', { name: '1코트 PIN 재발급' });
  await expect(dialog).toContainText('연결된 기록원·부심 기기는 끊깁니다');
  const reissued = admin.waitForResponse((r) => r.url().endsWith(`/courts/${court.id}/reissue`));
  await dialog.getByRole('button', { name: '재발급' }).click();
  const { court: fresh } = await (await reissued).json();
  await expect(admin.locator('.slip-operator')).toContainText(fresh.operatorPin);
  await admin.getByRole('button', { name: '닫기' }).click();

  await row.getByRole('button', { name: '1코트 안내지 인쇄' }).click();
  await expect(admin.locator('.slip-operator')).toContainText(fresh.operatorPin);
  expect(errors).toEqual([]);
});

test('F-03 C-151 C-152 경기 목록 양식 — 엑셀 양식의 코트·규칙 칸은 드롭다운(코트 탭의 코트, 사용하는 규칙만), 끈 규칙·없는 규칙은 줄마다 알린다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/presets`, { ...WT_2026_06, id: undefined, name: '합성 중등부' });
  const kta = (await adminApi('GET', `/api/admin/tournaments/${tournament.id}`)).presets.find((p) => p.name === 'KTA 2026');
  await adminApi('PUT', `/api/admin/presets/${kta.id}/use`, { inUse: false });
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '한번에 넣기' }).click();
  await expect(admin.getByRole('dialog', { name: '한번에 넣기' })).toContainText('쓸 수 있는 규칙: WT 2026-06 · 합성 중등부(비우면 기본 규칙)');

  const downloading = admin.waitForEvent('download');
  await admin.getByRole('button', { name: '양식 받기' }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe('경기목록-양식.xlsx');
  const bytes = readFileSync(await file.path());
  expect(await readXlsx(new Uint8Array(bytes))).toEqual([[...MATCH_COLUMNS]]);   // 첫 시트는 머리글만
  const xml = bytes.toString('utf8');   // 압축하지 않은 zip — XML 이 그대로 보인다
  expect(xml).toContain('sqref="B2:B1001"><formula1>\'목록\'!$A$2:$A$2</formula1>');   // 코트 1면
  expect(xml).toContain('sqref="H2:H1001"><formula1>\'목록\'!$B$2:$B$3</formula1>');   // 사용하는 규칙 둘
  expect(xml).toContain('합성 중등부');
  expect(xml).not.toContain('KTA 2026');

  const head = MATCH_COLUMNS.join(',');
  const upload = (text) => admin.getByLabel('경기 목록 파일 고르기').setInputFiles({ name: '경기목록.csv', mimeType: 'text/csv', buffer: Buffer.from(`\uFEFF${text}`) });
  await upload(`${head}\r\n501,1코트,합성 부문,합성선수 청,가상중,합성선수 홍,가상고,합성 중등부\r\n502,1코트,합성 부문,,,,,합성 없는 규칙\r\n503,1코트,합성 부문,,,,,KTA 2026\r\n`);
  await expect(admin.locator('.error-list')).toContainText('3번째 줄: 없는 규칙입니다. 쓸 수 있는 규칙: WT 2026-06, 합성 중등부(비우면 WT 2026-06).');
  await expect(admin.locator('.error-list')).toContainText('4번째 줄: 사용하지 않는 규칙입니다.');

  const base = head;
  await upload(`${base}\r\n501,1코트,합성 부문,합성선수 청,가상중,합성선수 홍,가상고,합성 중등부\r\n`);
  await expect(admin.locator('.import-preview')).toContainText('오류 없음 — 1경기를 넣을 수 있습니다.');
  await admin.getByRole('button', { name: '1경기 넣기' }).click();
  await expect(admin.getByRole('button', { name: '제501경기 고치기' })).toBeVisible();
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '진행 순서' }).click();   // 처음 보기는 대진별(C-172)
  await expect(admin.locator('section.court-matches thead th')).toHaveText(['번호', '부문', '청', '홍', '상태', '관리']);   // 목록에 규칙 열은 없다
  await expect(admin.locator('td.chung-cell').first()).toHaveText('합성선수 청(가상중)');   // 이름(소속)
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/matches`, { courtId: (await adminApi('GET', `/api/admin/tournaments/${tournament.id}`)).courts[0].id, division: '합성 부문', chungName: '합성 아주긴이름선수', chungTeam: '가상고등학교' });
  await admin.reload();
  const long = admin.locator('td.chung-cell').filter({ hasText: '..' });
  await expect(long).toHaveText('합성 아..(가상고등학교)');   // 12자 넘으면 이름만 .. 으로(괄호 안 소속은 그대로)
  await expect(long).not.toHaveAttribute('title', /.*/);   // 브라우저 기본 말풍선(늦게 뜨고 작다)은 쓰지 않는다
  const box = await long.boundingBox();
  const at = { x: box.x + 20, y: box.y + box.height / 2 };
  await admin.mouse.move(at.x, at.y);
  const tip = admin.locator('.name-tip');
  await expect(tip).toHaveText('합성 아주긴이름선수(가상고등학교)', { timeout: 300 });   // 올리자마자 전체 이름
  const tipBox = await tip.boundingBox();
  expect(tipBox.x).toBeGreaterThan(at.x);                  // 커서 오른쪽
  expect(tipBox.y + tipBox.height).toBeLessThan(at.y);     // 커서 위
  expect(Number.parseFloat(await tip.evaluate((n) => getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(22);   // 기본 말풍선의 약 2배
  await admin.mouse.move(5, 5);
  await expect(tip).toBeHidden();
  const presetId = (await adminApi('GET', `/api/admin/tournaments/${tournament.id}`)).presets.find((p) => p.name === '합성 중등부').id;
  expect((await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`)).matches.find((m) => m.number === '501').presetId).toBe(presetId);
  expect(errors).toEqual([]);
});

test('C-135 F-03 엑셀(.xlsx) 경기 목록 — 엑셀에서 저장한 파일을 그대로 올리면 같은 미리보기·같은 줄 번호로 넣고, 옛 .xls 는 다시 저장하라고 알린다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '한번에 넣기' }).click();
  const pick = admin.getByLabel('경기 목록 파일 고르기');
  const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

  await pick.setInputFiles(fixture('match-list-error.xlsx'));   // 3번째 줄은 빈 줄 — 오류 줄 번호가 엑셀 행 번호와 같다
  await expect(admin.locator('.error-list')).toContainText('4번째 줄: 없는 규칙입니다.');

  await pick.setInputFiles(fixture('match-list.xlsx'));
  await expect(admin.locator('.import-preview')).toContainText('오류 없음 — 2경기를 넣을 수 있습니다.');
  await admin.getByRole('button', { name: '2경기 넣기' }).click();
  await expect(admin.getByRole('button', { name: '제601경기 고치기' })).toBeVisible();
  await expect(admin.locator('td.chung-cell [data-full="합성선수 엑셀청(가상중)"]')).toHaveText('합성선수 엑셀..(가상중)');   // 12자를 넘어 이름만 줄임, 전체는 말풍선

  await expect(admin.getByRole('dialog', { name: '한번에 넣기' })).toHaveCount(0);   // 넣으면 창이 닫힌다
  await admin.getByRole('button', { name: '한번에 넣기' }).click();
  await pick.setInputFiles({ name: '명단.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]) });
  await expect(admin.getByRole('dialog', { name: '한번에 넣기' }).locator('[role="alert"]')).toContainText('옛 엑셀 형식(.xls)은 읽지 못합니다');
  expect(errors).toEqual([]);
});

test('C-138 C-140 C-155 F-09 명단으로 대진 짜기 — 규칙 체급표의 명단 양식을 받고, 명단을 올려 체급·대진을 보고, 자리를 바꾸고, 양식(CSV·엑셀)으로 받거나 넣으면 승자가 다음 경기에 들어간다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  // 명단 양식(C-155) — 고른 개인전 규칙(기본 WT 2026-06 — WT 주니어 체급표)의 체급을 고르는 엑셀 드롭다운
  await expect(admin.getByLabel('개인전 규칙')).toHaveValue((await adminApi('GET', `/api/admin/tournaments/${tournament.id}`)).presets.find((p) => p.isDefault).id);
  const [template] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: '명단 양식 받기' }).click()]);
  expect(template.suggestedFilename()).toBe('선수명단-양식.xlsx');
  const book = readFileSync(await template.path());
  expect(await readXlsx(new Uint8Array(book))).toEqual([['이름', '학년', '성별', '체급', '몸무게(선택)', '소속(선택)', '학번(선택)', '팀(선택)']]);
  expect(book.toString('utf8')).toContain('sqref="D2:D1001"');
  expect(book.toString('utf8')).toContain('+78kg');   // WT 주니어 남자 마지막

  const roster = [['이름', '학년', '성별', '체급', '소속'],
    ...['갑', '을', '병', '정', '무'].map((n, i) => [`합성 남${n}`, '9', '남', '-55kg', `${(i % 2) + 1}반`]),
    ...['갑', '을', '병', '정'].map((n, i) => [`합성 여${n}`, '9', '여', '-46kg', `${(i % 2) + 1}반`])];
  const csv = `﻿${roster.map((r) => r.join(',')).join('\n')}`;

  await admin.getByLabel('선수 명단 파일 고르기').setInputFiles({ name: '명단.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(admin.getByLabel('부문마다 체급 수')).toBeDisabled();   // 체급표가 있는 규칙 — 명단의 체급대로
  await expect(admin.locator('.draw-summary')).toHaveText('개인전 9명 · 체급 2개 · 모두 9경기 — 1코트 9경기');

  // 여자 체급(4명 — 준결승 둘)에서 두 자리를 맞바꾼다
  const women = admin.getByRole('region', { name: '9학년 여자 -46kg' });
  const seats = women.locator('button.seat');
  const before = await seats.allTextContents();
  await seats.nth(0).click();
  await expect(seats.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await seats.nth(2).click();
  await expect(seats).toHaveText([before[2], before[1], before[0], before[3]]);
  await expect(seats.nth(2)).toBeFocused();   // 다시 그린 뒤에도 초점은 누른 자리에
  await expect(women.locator('.round').last().locator('.bout')).toContainText(/청 \d+ 승자.*홍 \d+ 승자/);

  // 경기 목록 양식으로 받기 — CSV 는 부문 끝에 다음 경기 안내, 엑셀은 xlsx(zip)
  const [csvFile] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: 'CSV 로 받기' }).click()]);
  expect(csvFile.suggestedFilename()).toBe('대진-경기목록.csv');
  const text = readFileSync(await csvFile.path(), 'utf8');
  expect(text.split(/\r?\n/)[0]).toBe('﻿경기 번호,코트,부문,청 이름,청 소속,홍 이름,홍 소속,규칙');
  expect(text).toMatch(/9학년 여자 -46kg 3·4위전 \(청 \d+패·홍 \d+패\)/);   // 부문이 길면 짧은 안내
  const [xlsxFile] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: '엑셀로 받기' }).click()]);
  expect(readFileSync(await xlsxFile.path()).subarray(0, 2).toString()).toBe('PK');

  // 창을 닫았다 다시 열어도 미리보기(바꾼 자리)가 그대로
  await admin.keyboard.press('Escape');
  await expect(admin.getByRole('dialog', { name: '대진 생성' })).toHaveCount(0);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  await expect(seats).toHaveText([before[2], before[1], before[0], before[3]]);

  // 넣기 → 창이 닫히고, 준결승 결과를 넣으면 결승 칸에 승자가 들어간다
  await admin.getByRole('button', { name: '9경기 넣기' }).click();
  await expect(admin.locator('section.court-matches table.list tbody tr')).toHaveCount(9);
  await expect(admin.getByRole('dialog', { name: '대진 생성' })).toHaveCount(0);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  await expect(admin.getByRole('button', { name: '9경기 넣기' })).toHaveCount(0);   // 다시 열어도 넣은 미리보기는 없다(두 번 넣지 않게)
  await admin.keyboard.press('Escape');
  const { matches } = await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`);
  const semi = matches.find((m) => m.division === '9학년 여자 -46kg 준결승');
  await adminApi('PUT', `/api/admin/matches/${semi.id}/result`, { resultType: 'RSC', winner: 'hong', reason: '합성 사유', rounds: [] });
  await admin.reload();
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '진행 순서' }).click();   // 처음 보기는 대진별(C-172) — 부문 칸이 있는 진행 순서로
  const final = admin.locator('section.court-matches tr').filter({ hasText: '9학년 여자 -46kg 결승' });
  await expect(final.locator('td.chung-cell')).toContainText(semi.hongName);

  // 목록 차례 '대진별' — 대진마다 묶음, 안은 회전 순서(준결승 → 3·4위전 → 결승), 순번은 진행 순서
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진별' }).click();
  const groups = admin.locator('details.match-group');
  await expect(groups.locator('summary .g-title')).toHaveText(['9학년 남자 -55kg', '9학년 여자 -46kg']);
  await expect(groups.nth(1).locator('summary .g-progress')).toHaveText('1/4');
  await expect(groups.nth(1).locator('td.round')).toHaveText(['준결승', '준결승', '3·4위전', '결승']);
  await expect(groups.nth(1).getByRole('button', { name: /앞으로$/ })).toHaveCount(0);   // 순서 바꾸기는 진행 순서 보기에서
  expect(errors).toEqual([]);
});

test('C-141 C-142 F-09 단체전 대진과 3·4위전 빼기 — 명단의 팀 칸으로 팀 토너먼트를 짜고, 고른 단체전 규칙으로 넣는다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const rule = await adminApi('POST', `/api/admin/tournaments/${tournament.id}/presets`, { ...WT_2026_06, id: undefined, name: '합성 단체전' });
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  const roster = [['이름', '학년', '성별', '몸무게', '소속', '팀'],
    ...['A', 'B', 'C', 'D'].flatMap((t, i) => ['갑', '을', ...(i === 0 ? ['병'] : [])].map((n) => [`합성 ${t}${n}`, '9', '남', i === 3 ? '' : '50', `${i + 1}반`, `${i + 1}반 팀`]))];

  await admin.getByLabel('선수 명단 파일 고르기').setInputFiles({ name: '명단.csv', mimeType: 'text/csv', buffer: Buffer.from(roster.map((r) => r.join(',')).join('\n')) });
  await expect(admin.getByLabel('단체전', { exact: true })).toBeChecked();
  await expect(admin.locator('.draw-preview .warnings')).toContainText('체급·몸무게가 없는 2명은 개인전에서 뺐습니다.');
  await admin.getByLabel('개인전', { exact: true }).uncheck();
  await expect(admin.locator('.draw-summary')).toHaveText('단체전 4팀 · 부문 1개 · 모두 4경기 — 1코트 4경기');
  const team = admin.getByRole('region', { name: '9학년 남자 단체전' });
  await expect(team.locator('button.seat').filter({ hasText: '1반 팀 (3명)' })).toHaveAttribute('title', '합성 A갑 · 합성 A을 · 합성 A병');

  await admin.getByLabel('3·4위전 넣기').uncheck();   // 손으로 바꾼 자리는 지키고 3·4위전만 뺀다
  await expect(admin.getByLabel('3·4위전 넣기')).toBeFocused();   // 다시 그려도 초점은 그 칸에
  await expect(admin.locator('.draw-summary')).toHaveText('단체전 4팀 · 부문 1개 · 모두 3경기 — 1코트 3경기');
  await admin.getByLabel('단체전 규칙').selectOption({ label: '합성 단체전' });
  await admin.getByRole('button', { name: '3경기 넣기' }).click();
  await expect(admin.locator('section.court-matches table.list tbody tr')).toHaveCount(3);

  const { matches } = await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`);
  expect(matches.map((m) => m.division)).toEqual(['9학년 남자 단체전 준결승', '9학년 남자 단체전 준결승', '9학년 남자 단체전 결승']);
  expect(matches.every((m) => m.presetId === rule.preset.id)).toBe(true);
  expect(errors).toEqual([]);
});

test('C-143 C-154 F-09 4명 조 토너먼트 — 대진 방식을 바꾸면 체급 안에서 몸무게 순 4명씩 조가 되고 조마다 1~4위 경기가 짜인다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  const roster = [['이름', '학년', '성별', '체급', '몸무게', '소속'], ...Array.from({ length: 16 }, (_, i) => [`합성 조${i + 1}`, '9', '남', '-55kg', String(40 + i), `${(i % 3) + 1}반`])];

  await admin.getByLabel('선수 명단 파일 고르기').setInputFiles({ name: '명단.csv', mimeType: 'text/csv', buffer: Buffer.from(roster.map((r) => r.join(',')).join('\n')) });
  await admin.getByLabel('대진 방식').focus();   // 사람은 눌러서 고른다(초점이 간다) — selectOption 은 초점을 주지 않는다
  await admin.getByLabel('대진 방식').selectOption({ label: '4명 조 토너먼트' });

  await expect(admin.getByLabel('대진 방식')).toBeFocused();
  await expect(admin.getByLabel('부문마다 체급 수')).toBeDisabled();
  await expect(admin.locator('.draw-summary')).toHaveText('개인전 16명 · 조 4개 · 모두 16경기 — 1코트 16경기');
  await expect(admin.locator('section.draw-class h4 > span:first-child')).toHaveText(['9학년 남자 -55kg 1조', '9학년 남자 -55kg 2조', '9학년 남자 -55kg 3조', '9학년 남자 -55kg 4조']);   // 체급 안에서 몸무게 순 4명씩
  await admin.getByRole('button', { name: '16경기 넣기' }).click();
  await expect(admin.locator('section.court-matches table.list tbody tr')).toHaveCount(16);
  expect(errors).toEqual([]);
});

test('C-144 C-145 F-09 대진표 보기 — 회전별 열에 승자·기다리는 칸을 보이고, 경기 상자로 작업 창을 열며, 두 칸을 눌러 선수 자리를 바꾼다', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const four = ['갑', '을', '병', '정'].map((n, i) => ({ name: `합성 대진${n}`, grade: '9학년', sex: '남자', weight: 50 + i, team: `${i + 1}반` }));
  const draw = makeDraw(four, { classes: 1, courts: [{ id: court.id, name: court.name, position: 1 }], rand: () => 0.42 });
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches.map((m) => ({ ...m, presetId: null })) });
  const listed = async () => (await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`)).matches;
  const [s1, s2] = (await listed()).filter((m) => m.division.endsWith('준결승'));
  await adminApi('PUT', `/api/admin/matches/${s1.id}/result`, { resultType: 'PTF', winner: 'hong', reason: '합성 사유', rounds: [] });

  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진표' }).click();
  await expect(admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진표' })).toBeFocused();   // 다시 그려도 초점은 누른 단추에
  const board = admin.getByRole('group', { name: '9학년 남자 대진표' });
  await expect(admin.getByRole('navigation', { name: '대진 목록' })).toContainText('1/4');
  await expect(board.locator('.col-head')).toHaveText(['준결승', '결승']);
  await expect(board.locator('.slot.won .who')).toHaveText(`${s1.hongName}(${s1.hongTeam})`);   // 이름(소속)
  await expect(board.locator('.who').filter({ hasText: s1.hongName })).toHaveCount(2);   // 준결승의 이긴 칸과 결승 청 칸(자동 진출)
  await expect(board).toContainText(`${s2.number} 승자 기다림`);
  await expect(board).toContainText(`${s2.number} 패자 기다림`);

  await expect(board.getByRole('button', { name: new RegExp(`^제${s1.number}경기 준결승 — 끝, 청 ${s1.chungName}, 홍 ${s1.hongName}$`) })).toBeVisible();   // 상자 이름에 두 선수
  await board.getByRole('button', { name: new RegExp(`^제${s1.number}경기`) }).click();
  const menu = admin.getByRole('dialog', { name: `제${s1.number}경기` });
  await expect(menu.getByRole('button', { name: '결과 고치기' })).toBeEnabled();
  await expect(menu.getByRole('button', { name: '경기 정보 고치기' })).toBeDisabled();
  await menu.getByRole('button', { name: '닫기' }).click();

  await admin.getByRole('button', { name: '선수 자리 바꾸기' }).click();
  await expect(admin.getByRole('button', { name: '자리 바꾸기 끝내기' })).toBeFocused();
  await expect(board.locator('button.slot')).toHaveCount(2);   // 시작 전 경기(둘째 준결승)의 두 칸만
  await board.getByRole('button', { name: `제${s2.number}경기 청 ${s2.chungName}` }).click();
  await expect(admin.locator('.swap-banner')).toContainText(`제${s2.number}경기 청을 골랐습니다.`);
  await board.getByRole('button', { name: `제${s2.number}경기 홍 ${s2.hongName}` }).click();
  await expect(admin.locator('#notice')).toContainText('자리를 바꿨습니다');
  await expect.poll(async () => (await listed()).find((m) => m.id === s2.id).chungName).toBe(s2.hongName);
  await expect(admin.getByRole('button', { name: '자리 바꾸기 끝내기' })).toBeVisible();   // 다시 읽어도 같은 대진·같은 모드

  await admin.reload();
  await expect(admin.getByRole('group', { name: '9학년 남자 대진표' })).toBeVisible();   // 보기는 탭 세션에 기억
  expect(errors).toEqual([]);
});

/** 남자 4명·여자 4명 대진(체급 1 — 부문마다 준결승 둘·3·4위전·결승)을 넣고 경기 목록을 돌려준다. */
async function twoBrackets(court, tournament) {
  const people = (sex, tag) => ['갑', '을', '병', '정'].map((n, i) => ({ name: `합성 ${tag}${n}`, grade: '9학년', sex, weight: 50 + i, team: `${i + 1}반` }));
  const draw = makeDraw([...people('남자', '남'), ...people('여자', '여')], { classes: 1, courts: [{ id: court.id, name: court.name, position: 1 }], rand: () => 0.42 });
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches.map((m) => ({ ...m, presetId: null })) });
  return async () => (await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`)).matches;
}

test('C-147 C-148 C-174 F-09 경기 순서 목록의 ⇄ — 바꿀 수 있는 칸에만 있고, 화면 가운데 큰 후보 창에 경기별로 모두 보이며, 고르면 바꾸고 [되돌리기]로 되돌린다', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const listed = await twoBrackets(court, tournament);
  const [s1, s2] = (await listed()).filter((m) => m.division === '9학년 남자 준결승');
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);

  const final = admin.locator('section.court-matches tr').filter({ hasText: '9학년 남자 결승' });
  await expect(final.locator('.swap-btn')).toHaveCount(0);   // 앞 경기의 승자가 들어올 칸에는 없다
  await expect(admin.locator('section.court-matches .swap-btn')).toHaveCount(8);   // 준결승 4경기 × 2칸
  await expect(admin.locator('td.chung-cell').first()).not.toContainText('⇄');      // 글자는 CSS 가 그린다

  // 열기 → 화면 가운데 큰 창(C-174 — 2026-12-03 사용자 요청 "팝업의 크기를 더 크게 … 한눈에 다 볼 수 있도록"). 같은 대진 묶음이 먼저,
  // 후보는 경기마다 한 칸(청·홍)으로 여러 열에, 다른 부문도 펼쳐 보이고(주의 표시) 창 안에서 스크롤하지 않아도 다 보인다 → Esc 로 닫으면 ⇄ 로 초점
  const opener = admin.getByRole('button', { name: `제${s1.number}경기 청 ${s1.chungName} 바꾸기` });
  await opener.click();
  const picker = admin.getByRole('dialog', { name: new RegExp(`^제${s1.number}경기 청 ${s1.chungName}`) });
  await expect(picker.getByLabel('바꿀 선수 이름 찾기')).toBeFocused();
  const box = await picker.boundingBox();
  expect(box.width).toBeGreaterThan(900);                                // 큰 창(창 너비 1280)
  expect(Math.abs(box.x + box.width / 2 - 640)).toBeLessThan(4);         // 화면 가운데
  await expect(picker.locator('.cand-group').first()).toContainText('같은 대진');
  await expect(picker.locator('.cand-group.g-bracket button.cand')).toHaveCount(3);   // 같은 경기 홍 + 다른 준결승 둘
  await expect(picker.locator('.cand-group.g-bracket .cand-match-head')).toHaveText([`제${s1.number}경기 준결승`, `제${s2.number}경기 준결승`]);
  await expect(picker.locator('.cand-self')).toContainText(s1.chungName);   // 바꿀 칸(자기 칸)은 고를 수 없게 표시
  await expect(picker.locator('.cand-group.g-other h4')).toContainText('다른 부문');
  await expect(picker.locator('.cand-group.g-other .g-count')).toHaveText('4명');
  await expect(picker.locator('.cand-group.g-other .warn')).toHaveText('학년·성별이 다릅니다');
  await expect(picker.locator('button.cand:visible')).toHaveCount(7);   // 같은 대진 3 + 다른 부문 4 — 접힌 묶음 없이 모두
  expect(await picker.locator('.picker-body').evaluate((n) => n.scrollHeight <= n.clientHeight)).toBe(true);   // 스크롤 없이 한눈에
  const cols = await picker.locator('.cand-group.g-other .cand-match').evaluateAll((cards) => new Set(cards.map((c) => Math.round(c.getBoundingClientRect().top))).size);
  expect(cols).toBe(1);   // 다른 부문의 두 경기가 한 줄에 나란히(여러 열)
  await admin.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(opener).toBeFocused();

  // [닫기]도 같은 ⇄ 로 초점을 돌린다
  await opener.click();
  await picker.getByRole('button', { name: '닫기' }).click();
  await expect(picker).toHaveCount(0);
  await expect(opener).toBeFocused();

  // 이름 찾기 — 세 묶음 모두에서 찾는다(맞는 선수만, 빈 묶음·빈 경기 칸은 숨김), 화살표로 내려간다
  await opener.click();
  await picker.getByLabel('바꿀 선수 이름 찾기').fill('합성 여갑');
  await expect(picker.locator('button.cand:visible')).toHaveCount(1);
  await expect(picker.locator('.cand-group.g-bracket')).toBeHidden();
  await expect(picker.locator('.cand-match:visible')).toHaveCount(1);
  await picker.getByLabel('바꿀 선수 이름 찾기').fill('');
  await admin.keyboard.press('ArrowDown');
  await expect(picker.locator('button.cand').first()).toBeFocused();

  // 같은 대진의 다른 준결승 홍과 바꾼다 → 알림 [되돌리기]
  await picker.getByRole('button', { name: new RegExp(`^${s2.hongName}.* 제${s2.number}경기 준결승 홍$`) }).click();
  await expect(picker).toHaveCount(0);
  await expect(admin.locator('#notice')).toContainText(`제${s1.number}경기 청 ↔ 제${s2.number}경기 홍 자리를 바꿨습니다.`);
  await expect.poll(async () => (await listed()).find((m) => m.id === s1.id).chungName).toBe(s2.hongName);
  await expect(admin.getByRole('button', { name: `제${s1.number}경기 청 ${s2.hongName} 바꾸기` })).toBeFocused();   // 다시 읽어도 같은 칸
  await admin.locator('#notice').getByRole('button', { name: '되돌리기' }).click();
  await expect(admin.locator('#notice')).toContainText('자리를 되돌렸습니다.');
  await expect.poll(async () => (await listed()).find((m) => m.id === s1.id).chungName).toBe(s1.chungName);
  await expect(admin.locator('section.court-matches tr').filter({ hasText: s1.number }).first().locator('td.chung-cell')).toContainText(s1.chungName);

  // 대진별 보기에도 같은 ⇄
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진별' }).click();
  await expect(admin.locator('details.match-group .swap-btn')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('C-149 F-09 대진표의 ⇄ — 그 칸이 골라진 채로 자리 바꾸기를 켜고, 바꿀 수 없는 경기는 흑백, 바꾼 뒤 [되돌리기]', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const listed = await twoBrackets(court, tournament);
  const [s1, s2] = (await listed()).filter((m) => m.division === '9학년 남자 준결승');
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진표' }).click();
  const board = admin.getByRole('group', { name: '9학년 남자 대진표' });
  await expect(board.locator('.swap-btn')).toHaveCount(4);   // 준결승 두 경기의 칸만

  await board.getByRole('button', { name: `제${s1.number}경기 청 ${s1.chungName} 바꾸기` }).click();
  await expect(admin.getByRole('button', { name: '자리 바꾸기 끝내기' })).toBeVisible();
  await expect(admin.locator('.swap-banner')).toContainText(`제${s1.number}경기 청을 골랐습니다.`);
  const picked = board.getByRole('button', { name: `제${s1.number}경기 청 ${s1.chungName}` });
  await expect(picked).toHaveAttribute('aria-pressed', 'true');
  await expect(picked).toBeFocused();
  const locked = board.locator('.bout-card.locked');
  await expect(locked).toHaveCount(2);   // 결승·3·4위전
  expect(await locked.first().evaluate((n) => getComputedStyle(n).filter)).toContain('grayscale');

  await board.getByRole('button', { name: `제${s2.number}경기 홍 ${s2.hongName}` }).click();
  await expect(admin.locator('#notice')).toContainText('자리를 바꿨습니다');
  await expect.poll(async () => (await listed()).find((m) => m.id === s1.id).chungName).toBe(s2.hongName);
  await admin.locator('#notice').getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(async () => (await listed()).find((m) => m.id === s1.id).chungName).toBe(s1.chungName);
  await expect(admin.getByRole('button', { name: '자리 바꾸기 끝내기' })).toBeVisible();   // 되돌린 뒤에도 같은 모드
  expect(errors).toEqual([]);
});

test('C-150 C-151 F-02 규칙 탭 — [사용]을 끈 규칙은 대진 추가에서 고를 수 없고, [기본으로]는 옛 기본을 쓰는 시작 전 경기를 함께 바꿀지 묻는다', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  for (const n of [1, 2]) await adminApi('POST', `/api/admin/tournaments/${tournament.id}/matches`, { courtId: court.id, division: `합성 부문${n}`, chungName: '합성 청', hongName: '합성 홍' });
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/presets`);

  await expect(admin.getByRole('button', { name: 'WT 2026-06 사용' })).toBeDisabled();   // 기본 규칙은 늘 사용
  await admin.getByRole('button', { name: 'KTA 2026 사용' }).click();
  await expect(admin.getByRole('button', { name: 'KTA 2026 사용' })).toHaveAttribute('aria-pressed', 'false');
  await expect(admin.getByRole('button', { name: 'KTA 2026 사용' })).toHaveText('사용 안 함');

  await admin.getByRole('link', { name: '대진' }).click();
  await admin.getByRole('button', { name: '대진 추가' }).click();
  const options = await admin.getByRole('dialog', { name: '대진 추가' }).getByLabel('규칙').locator('option').allTextContents();
  expect(options).toEqual(['기본 규칙(WT 2026-06)', 'WT 2026-06']);   // 끈 KTA 는 없다
  await admin.getByRole('button', { name: '취소' }).click();

  await admin.getByRole('link', { name: '규칙' }).click();
  await admin.getByRole('button', { name: 'KTA 2026 기본으로' }).click();
  const ask = admin.getByRole('dialog', { name: '기본 규칙 바꾸기' });
  await expect(ask).toContainText('시작 전 경기 2개가 지금 기본 규칙(WT 2026-06)을 씁니다.');
  await ask.getByRole('button', { name: '함께 바꾸기' }).click();
  await expect(admin.locator('#notice')).toContainText("기본 규칙을 'KTA 2026'(으)로 바꿨습니다. 시작 전 경기 2개도 바꿨습니다.");
  await expect(admin.getByRole('button', { name: 'KTA 2026 사용' })).toHaveAttribute('aria-pressed', 'true');   // 기본이 되며 사용도 켜짐
  await expect(admin.getByRole('button', { name: 'WT 2026-06 사용' })).toBeEnabled();
  const kta = (await adminApi('GET', `/api/admin/tournaments/${tournament.id}`)).presets.find((p) => p.name === 'KTA 2026');
  const { matches } = await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`);
  expect(matches.map((m) => m.presetId)).toEqual([kta.id, kta.id]);
  expect(errors).toEqual([]);
});

/** 표의 줄마다 칸 높이가 모두 같은지 — 다르면 [줄 번호, 칸 높이들]. */
const unevenRows = (table) => table.locator('tbody tr').evaluateAll((rows) => rows
  .map((tr, i) => [i + 1, [...tr.cells].map((td) => Math.round(td.getBoundingClientRect().height))])
  .filter(([, hs]) => new Set(hs).size > 1));

test('C-170 C-171 F-02 규칙 탭 — 기본 규칙은 맨 위 띠·그 줄의 강조·꼬리표·[지금 기본]으로 보이고, 관리 칸은 같은 줄의 다른 칸과 높이가 같다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/presets`, { ...WT_2026_06, id: undefined, name: '합성 중등부 1분 30초' });
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/presets`);

  const band = admin.locator('.default-rule');
  await expect(band).toContainText('기본 규칙');
  await expect(band.locator('strong')).toHaveText('WT 2026-06');
  const marked = admin.locator('table.preset-list tr.is-default');
  await expect(marked).toHaveCount(1);
  await expect(marked.locator('td').first()).toContainText('WT 2026-06');
  await expect(marked.locator('.default-badge')).toHaveText('기본');
  await expect(marked.locator('.default-mark')).toHaveText('지금 기본');            // 기본 줄에는 [기본으로] 대신
  await expect(admin.getByRole('button', { name: 'WT 2026-06 기본으로' })).toHaveCount(0);
  expect(await marked.locator('td').first().evaluate((n) => getComputedStyle(n).boxShadow)).not.toBe('none');   // 줄 왼쪽 띠

  expect(await unevenRows(admin.locator('table.preset-list'))).toEqual([]);   // 관리 칸이 사용 칸과 같은 높이(C-171)

  await admin.getByRole('button', { name: 'KTA 2026 기본으로' }).click();   // 시작 전 경기가 없으면 묻지 않고 바꾼다
  await expect(band.locator('strong')).toHaveText('KTA 2026');
  await expect(marked.locator('td').first()).toContainText('KTA 2026');
  await expect(admin.getByRole('button', { name: 'WT 2026-06 기본으로' })).toBeEnabled();

  await admin.getByRole('link', { name: '코트' }).click();
  await expect(admin.getByRole('button', { name: /이름 바꾸기$/ }).first()).toBeVisible();
  expect(await unevenRows(admin.locator('table.list').first())).toEqual([]);
  await admin.getByRole('link', { name: '접속' }).click();
  await expect(admin.getByRole('button', { name: /PIN 재발급$/ }).first()).toBeVisible();
  expect(await unevenRows(admin.locator('table.list').first())).toEqual([]);
  expect(errors).toEqual([]);
});

test('C-172 F-09 대진 탭 보기 — [진행 순서 | 대진별 | 대진표]가 도구 단추와 한 줄에 있고, 처음에는 대진별', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  await twoBrackets(court, tournament);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);

  const views = admin.getByRole('group', { name: '경기 보기' });
  await expect(views.getByRole('button')).toHaveText(['진행 순서', '대진별', '대진표']);
  await expect(views.getByRole('button', { name: '대진별' })).toHaveAttribute('aria-pressed', 'true');
  await expect(admin.getByRole('group', { name: '목록 차례' })).toHaveCount(0);   // 따로 있던 줄은 없다
  const tool = await admin.getByRole('button', { name: '대진 추가' }).boundingBox();
  const sw = await views.boundingBox();
  expect(Math.abs((tool.y + tool.height / 2) - (sw.y + sw.height / 2))).toBeLessThan(4);   // 같은 줄
  await expect(admin.locator('details.match-group summary .g-title')).toHaveText(['9학년 남자', '9학년 여자']);
  expect(await unevenRows(admin.locator('details.match-group table').first())).toEqual([]);

  await views.getByRole('button', { name: '진행 순서' }).click();
  await expect(views.getByRole('button', { name: '진행 순서' })).toBeFocused();
  await expect(admin.locator('section.court-matches thead th')).toHaveText(['번호', '부문', '청', '홍', '상태', '관리']);
  expect(await unevenRows(admin.locator('section.court-matches table.list'))).toEqual([]);
  await admin.reload();
  await expect(views.getByRole('button', { name: '진행 순서' })).toHaveAttribute('aria-pressed', 'true');   // 고른 보기는 탭 세션에 기억
  expect(errors).toEqual([]);
});

test('C-173 F-09 대진표 코트 전체 보기 — 코트의 대진을 진행 순서대로 한 화면에, 다음 경기를 표시하고, [이 대진만]으로 돌아간다', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const listed = await twoBrackets(court, tournament);
  const all = (await listed()).sort((a, b) => a.position - b.position);
  await adminApi('PUT', `/api/admin/matches/${all[0].id}/result`, { resultType: 'PTF', winner: 'chung', reason: '합성 사유', rounds: [] });
  const next = all.find((m, i) => i > 0 && m.status === 'pending');
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/matches`);
  await admin.getByRole('group', { name: '경기 보기' }).getByRole('button', { name: '대진표' }).click();

  const index = admin.getByRole('navigation', { name: '대진 목록' });
  await expect(index.getByRole('button', { name: '1코트 전체 대진' })).toContainText('1/8');
  await index.getByRole('button', { name: '1코트 전체 대진' }).click();
  await expect(index.getByRole('button', { name: '1코트 전체 대진' })).toHaveAttribute('aria-current', 'true');
  await expect(index.getByRole('button', { name: '1코트 전체 대진' })).toBeFocused();
  const stage = admin.getByRole('region', { name: '1코트 전체 대진' });
  await expect(stage.getByRole('heading', { level: 3 })).toHaveText('1코트 전체 대진');
  await expect(stage.locator('.stage-head .meta')).toContainText('대진 2개 · 8경기 · 끝 1');
  await expect(stage.locator('.court-bracket h4')).toHaveText(['9학년 남자', '9학년 여자']);   // 진행 순서대로
  await expect(stage.getByRole('group', { name: /대진표$/ })).toHaveCount(2);
  await expect(stage.locator('.bout-card.next')).toHaveCount(1);
  await expect(stage.locator('.bout-card.next .no')).toHaveText(next.number);
  await expect(stage.locator('.bout-card.next .next-tag')).toHaveText('다음');
  await expect(stage.locator('.swap-btn')).toHaveCount(6);   // 시작 전 준결승 셋 × 2칸(끝난 준결승은 없다)

  await admin.reload();
  await expect(stage).toBeVisible();   // 보던 코트 전체 보기를 탭 세션에 기억
  await stage.getByRole('button', { name: '9학년 여자 이 대진만 보기' }).click();
  await expect(admin.getByRole('region', { name: '9학년 여자' })).toBeVisible();
  await expect(index.getByRole('button', { name: /9학년 여자/ })).toHaveAttribute('aria-current', 'true');

  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/close`);   // 종료한 대회는 더 할 경기가 없다 — '다음'도 범례도 없음
  await admin.reload();
  await index.getByRole('button', { name: '1코트 전체 대진' }).click();
  await expect(stage.locator('.bout-card').first()).toBeVisible();
  await expect(stage.locator('.bout-card.next')).toHaveCount(0);
  await expect(stage.locator('.legend .key.next')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('C-159 C-180 보관 설정이 없는 서버 — 접속 탭이 알리고, 재발급한 안내지는 그 화면에서만 보이므로 인쇄하지 않고 닫으면 한 번 묻는다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  const unsealed = async (route) => {   // 서버에 ACCESS_SECRET 이 없을 때의 응답으로 바꾼다(보관본 없음)
    const res = await route.fetch();
    const body = await res.json();
    if (body.court) body.court.printable = false;
    if (body.courts) body.courts = body.courts.map((c) => ({ ...c, printable: false }));
    if ('canReprint' in body) body.canReprint = false;
    await route.fulfill({ response: res, json: body });
  };
  await admin.route(`**/api/admin/tournaments/${tournament.id}`, unsealed);
  await admin.route('**/api/admin/courts/*/reissue', unsealed);
  await admin.goto(`/admin#/t/${tournament.id}/access`);
  await expect(admin.locator('.alert-band.warn')).toContainText('서버에 안내지 보관 설정이 없어');
  await expect(admin.getByRole('button', { name: '모든 코트 인쇄' })).toBeDisabled();
  await expect(admin.getByRole('button', { name: '1코트 안내지 인쇄' })).toBeDisabled();
  await expect(admin.getByRole('row').filter({ hasText: '1코트' })).toContainText('PIN 재발급 필요');

  await admin.getByRole('button', { name: '1코트 PIN 재발급' }).click();
  await admin.getByRole('dialog', { name: '1코트 PIN 재발급' }).getByRole('button', { name: '재발급' }).click();
  await expect(admin.locator('.sheet-help .alert-band.warn')).toContainText('지금만 볼 수 있습니다');
  let asked = '';
  admin.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
  await admin.getByRole('button', { name: '닫기' }).click();
  await expect.poll(() => asked).toContain('인쇄하지 않고 닫을까요?');
  await expect(admin.locator('.slip').first()).toBeVisible();
  admin.once('dialog', (d) => d.accept());
  await admin.getByRole('button', { name: '닫기' }).click();
  await expect(admin.locator('.slip')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('C-156 C-157 F-09 대진 생성 — 빠진 선수는 체급을 골라 함께 넣고, 코트에 이미 있는 경기 수를 보고 나눈다', async ({ browser }) => {
  const errors = [];
  const made = await adminApi('POST', '/api/admin/tournaments', { name: `합성 균형 대회 ${Date.now()}`, startsOn: '2099-11-07', endsOn: '2099-11-07', courts: ['1코트', '2코트'] });
  const [c1] = made.courts;
  for (let i = 0; i < 6; i += 1) await adminApi('POST', `/api/admin/tournaments/${made.tournament.id}/matches`, { courtId: c1.id, division: '합성 앞 경기', chungName: '합성 청', hongName: '합성 홍' });
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${made.tournament.id}/matches`);
  await admin.getByRole('button', { name: '대진 생성' }).click();
  const roster = [['이름', '학년', '성별', '체급'], ...['갑', '을', '병', '정'].map((n) => [`합성 ${n}`, '9', '남', '-45kg']), ['합성 홀로', '9', '남', '-48kg']];
  await admin.getByLabel('선수 명단 파일 고르기').setInputFiles({ name: '명단.csv', mimeType: 'text/csv', buffer: Buffer.from(roster.map((r) => r.join(',')).join('\n')) });

  const excluded = admin.getByRole('region', { name: '개인전에서 빠진 선수' });
  await expect(excluded).toContainText('개인전에서 빠진 선수 1명');
  await expect(excluded).toContainText('6번째 줄 합성 홀로 — 9학년 남자 -48kg 한 명뿐');
  await expect(admin.locator('.draw-load')).toContainText('1코트 6 · 2코트 0');
  await expect(admin.locator('.draw-summary')).toHaveText('개인전 4명 · 체급 1개 · 모두 4경기 — 1코트 0경기 · 2코트 4경기');   // 덜 찬 2코트로(C-157)

  await admin.getByLabel('6번째 줄 합성 홀로 체급').selectOption('-45kg');   // 옆 체급과 합치기(통합체급)
  await expect(admin.locator('.draw-summary')).toHaveText('개인전 5명 · 체급 1개 · 모두 5경기 — 1코트 0경기 · 2코트 5경기');
  await expect(excluded).toContainText('체급을 고쳐 넣은 선수 1명');
  await expect(admin.getByLabel('6번째 줄 합성 홀로 체급')).toHaveValue('-45kg');
  await admin.getByRole('button', { name: '5경기 넣기' }).click();
  const { matches } = await adminApi('GET', `/api/admin/tournaments/${made.tournament.id}/matches`);
  expect(matches.filter((m) => m.division.startsWith('9학년 남자 -45kg')).every((m) => m.courtId === made.courts[1].id)).toBe(true);
  expect(matches.some((m) => [m.chungName, m.hongName].includes('합성 홀로'))).toBe(true);
  expect(errors).toEqual([]);
});

test('C-158 대회 종료 탭 — 시상 순위: 끝난 대진은 1~4위, 진행 중인 대진은 진행, 순위 CSV 받기', async ({ browser }) => {
  const errors = [];
  const { tournament, court } = await createTournament([]);
  const four = (sex) => ['갑', '을', '병', '정'].map((n, i) => ({ name: `합성 ${sex}${n}`, grade: '9학년', sex, weight: 50 + i, team: `${i + 1}반` }));
  const draw = makeDraw([...four('남자'), ...four('여자')], { classes: 1, courts: [{ id: court.id, name: court.name, position: 1 }], rand: () => 0.42 });
  await adminApi('POST', `/api/admin/tournaments/${tournament.id}/matches/draw`, { matches: draw.matches.map((m) => ({ ...m, presetId: null })) });
  const list = async () => (await adminApi('GET', `/api/admin/tournaments/${tournament.id}/matches`)).matches;
  const finish = async (division, winner) => {
    const m = (await list()).find((x) => x.division === division && x.status !== 'done');
    await adminApi('PUT', `/api/admin/matches/${m.id}/result`, { resultType: 'PTF', winner, reason: '합성 사유', rounds: [] });
  };
  await finish('9학년 남자 준결승', 'chung');
  await finish('9학년 남자 준결승', 'chung');
  await finish('9학년 남자 3·4위전', 'hong');
  await finish('9학년 남자 결승', 'chung');
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}/manage`);

  const podium = admin.getByRole('region', { name: '시상 순위' });
  await expect(podium).toContainText('끝난 대진 1 / 2');
  await expect(podium.locator('tbody tr').first()).toContainText(/9학년 남자\s*4\/4\s*1위 .+2위 .+3위 .+4위/);
  await expect(podium.locator('tbody tr').nth(1)).toContainText('진행 중');
  const [file] = await Promise.all([admin.waitForEvent('download'), podium.getByRole('button', { name: '순위 CSV 받기' }).click()]);
  expect(file.suggestedFilename()).toBe('시상순위.csv');
  const lines = readFileSync(await file.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  expect(lines[0]).toBe('대진,순위,이름,소속');
  expect(lines.slice(1).map((l) => l.split(',').slice(0, 2).join(' '))).toEqual(['9학년 남자 1위', '9학년 남자 2위', '9학년 남자 3위', '9학년 남자 4위']);
  expect(errors).toEqual([]);
});
