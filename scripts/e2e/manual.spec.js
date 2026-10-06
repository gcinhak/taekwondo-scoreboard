// 사용자 매뉴얼(/manual/) — 정적 자산으로 나가고(보안 머리 포함), 첫 화면·PIN 화면·관리 화면에서 링크된다.
import { expect, test } from '@playwright/test';
import { createTournament, openPage } from './helpers.js';

test('매뉴얼 페이지가 열리고 사진·예시 CSV 가 같이 나가며 바깥 출처를 막는 CSP 가 붙는다', async ({ browser, request }) => {
  const errors = [];
  const page = await openPage(browser, 'admin', '매뉴얼', errors);

  const res = await page.goto('/manual/');

  expect(res.status()).toBe(200);
  expect(res.headers()['content-security-policy']).toContain("default-src 'none'");
  expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');
  await expect(page).toHaveTitle('태권도 전광판 사용자 매뉴얼');
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(8);
  expect((await request.get('/manual/a01-login.png')).status()).toBe(200);
  expect((await request.get('/manual/2026-1-TEST-matches.csv')).status()).toBe(200);
  expect(errors).toEqual([]);   // 스타일·사진이 CSP 에 막히면 콘솔 오류로 잡힌다
});

test('첫 화면·부심 PIN 화면·관리 화면에서 매뉴얼로 가는 링크가 있다', async ({ browser }) => {
  const errors = [];
  const { court } = await createTournament([]);
  const home = await openPage(browser, 'home', '첫 화면', errors);
  await home.goto('/');
  await expect(home.getByRole('link', { name: '사용 안내' })).toHaveAttribute('href', '/manual/');

  const judge = await openPage(browser, 'judge', '부심', errors);
  await judge.goto(`/c/${court.code}`);
  await expect(judge.getByRole('link', { name: '사용 안내' })).toHaveAttribute('href', '/manual/#judge');

  const op = await openPage(browser, 'operator', '운영자', errors);
  await op.goto(`/op/${court.code}`);
  await expect(op.getByRole('link', { name: '사용 안내' })).toHaveAttribute('href', '/manual/#operator');

  const admin = await openPage(browser, 'admin', '관리자', errors);
  await admin.goto('/admin');
  await expect(admin.getByRole('link', { name: '사용 안내' })).toHaveAttribute('href', '/manual/#admin');
  expect(errors.filter((e) => !/401/.test(e))).toEqual([]);   // 로그인 전 /admin 의 /api/me 401 은 브라우저가 콘솔에 남긴다
});
