// 대회 관리 화면 — 규칙 만들기(F-02: 공식 규칙의 값을 가져오거나 처음부터)와 탭(흐름 순서, 기본 현황, 대회 종료).
import { expect, test } from '@playwright/test';
import { createTournament, openAdmin } from './helpers.js';

const FULL_RULES = Object.freeze({
  roundMs: '50', restMs: '30', kyeshiMs: '60', pointGap: '', penaltyLimit: '5', 'points.punch': '1', 'points.body': '2', 'points.head': '3',
  'points.turnMultiplier': '2', judges: '3', quorum: '2', windowMs: '1', turnWindowMs: '2', repeatMs: '0.3',
});

test('F-02 규칙 만들기 — 공식 규칙을 가져오면 값이 채워지고, 처음부터는 빈 칸을 모두 채워야 만들어진다', async ({ browser }) => {
  const errors = [];
  const { tournament } = await createTournament([]);
  const admin = await openAdmin(browser, errors);
  await admin.goto(`/admin#/t/${tournament.id}`);   // 탭이 없으면 현황
  const tabs = admin.getByRole('navigation', { name: '대회 메뉴' }).getByRole('link');
  await expect(tabs).toHaveText(['코트', '규칙', '경기', '현황', '대회 종료']);   // 대회 관리 흐름 순서
  await expect(admin.locator('nav.tabs a[aria-current="page"]')).toHaveText('현황');
  await tabs.filter({ hasText: '규칙' }).click();

  // 공식 규칙 가져오기 — 기본 규칙(WT 2026-06)이 먼저 골라져 있다
  await admin.getByRole('button', { name: '규칙 만들기' }).click();
  const choices = admin.getByRole('radiogroup', { name: '시작할 값' });
  await expect(choices.locator('label.choice strong')).toHaveText(['WT 2026-06 가져오기', 'KTA 2026 가져오기', '처음부터 만들기']);
  await expect(choices.getByRole('radio').first()).toBeChecked();
  await choices.getByText('KTA 2026 가져오기', { exact: true }).click();
  await admin.getByRole('button', { name: '다음' }).click();
  await expect(admin.getByRole('heading', { name: 'KTA 2026 값으로 규칙 만들기' })).toBeVisible();
  await expect(admin.locator('[data-path="pointGap"]')).toHaveValue('12');
  await admin.locator('[data-path="name"]').fill('합성 중등부 1분 30초');
  await admin.locator('[data-path="roundMs"]').fill('90');
  await admin.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(admin.getByRole('cell', { name: '합성 중등부 1분 30초', exact: true })).toBeVisible();

  // 처음부터 — 모든 칸이 비어 있고, 빈 칸이 있으면 어느 칸인지 알린다
  await admin.getByRole('button', { name: '규칙 만들기' }).click();
  await admin.getByRole('radiogroup', { name: '시작할 값' }).getByText('처음부터 만들기', { exact: true }).click();
  await admin.getByRole('button', { name: '다음' }).click();
  await expect(admin.getByRole('heading', { name: '처음부터 규칙 만들기' })).toBeVisible();
  for (const path of Object.keys(FULL_RULES)) await expect(admin.locator(`[data-path="${path}"]`)).toHaveValue('');
  await admin.locator('[data-path="name"]').fill('합성 초등부 50초');
  await admin.getByRole('button', { name: '만들기', exact: true }).click();
  await expect(admin.locator('.admin-dialog .error')).toContainText('빈 칸을 채우십시오: 라운드 시간');
  for (const [path, value] of Object.entries(FULL_RULES)) await admin.locator(`[data-path="${path}"]`).fill(value);
  await admin.getByRole('button', { name: '만들기', exact: true }).click();
  const row = admin.getByRole('row').filter({ has: admin.getByRole('cell', { name: '합성 초등부 50초', exact: true }) });
  await expect(row).toContainText('라운드 50초 · 휴식 30초 · 점수차승 없음');
  expect(errors).toEqual([]);
});
