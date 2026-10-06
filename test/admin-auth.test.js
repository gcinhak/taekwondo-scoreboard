import { SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE, currentAdmin, isAdminEmail } from '../src/lib/admin-auth.js';
import { signSession } from '../src/lib/session.js';
import { login, logout } from '../src/routes/auth.js';
import { createTokenSigner } from './id-token.js';

// 합성 값만 쓴다.
const ENV = Object.freeze({
  ALLOWED_DOMAIN: 'gvcs-mg.org',
  ADMIN_EMAILS: ' Boss@gvcs-mg.org , t2@gvcs-mg.org, mg99999901@gvcs-mg.org',
  GOOGLE_CLIENT_ID: 'cid',
  SESSION_SECRET: 'test-session-secret-0123456789abcdef',
});
const NOW_SEC = Math.floor(Date.now() / 1_000);

let signer;
beforeAll(async () => { signer = await createTokenSigner(); });

const claims = (email, extra = {}) => ({
  iss: 'https://accounts.google.com', aud: 'cid', exp: NOW_SEC + 600, email, email_verified: true, hd: 'gvcs-mg.org', ...extra,
});
const loginRequest = (credential) => new Request('https://tkd.gvcs.site/api/login', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential }),
});
const withCookie = (value) => new Request('https://tkd.gvcs.site/api/admin/x', { headers: { cookie: `a=1; ${SESSION_COOKIE}=${value}` } });

describe('대회 관리자 판정 (D1, Q16)', () => {
  it.each([
    ['boss@gvcs-mg.org', true], ['BOSS@GVCS-MG.ORG', true], ['t2@gvcs-mg.org', true],
    ['other@gvcs-mg.org', false], ['boss@gmail.com', false], ['boss@gvcs-mg.org.evil.com', false],
    ['mg99999901@gvcs-mg.org', false], ['', false], [undefined, false],
  ])('%s → %s', (email, expected) => {
    expect(isAdminEmail(email, ENV)).toBe(expected);
  });

  it('허용 도메인이 비어 있으면 아무도 관리자가 아니다', () => {
    expect(isAdminEmail('boss@gvcs-mg.org', { ...ENV, ALLOWED_DOMAIN: '' })).toBe(false);
  });
});

describe('로그인 (Google ID 토큰 → 서명 쿠키)', () => {
  it('명단에 있는 계정은 7일짜리 __Host- 쿠키를 받는다', async () => {
    const res = await login(loginRequest(await signer.sign(claims('boss@gvcs-mg.org'))), ENV, { getJwk: signer.getJwk });

    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/^__Host-tkd_session=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
  });

  it('명단 밖·다른 도메인·학생 계정·잘못된 토큰은 거부한다', async () => {
    const attempt = async (token) => (await login(loginRequest(token), ENV, { getJwk: signer.getJwk })).status;

    expect(await attempt(await signer.sign(claims('other@gvcs-mg.org')))).toBe(403);
    expect(await attempt(await signer.sign(claims('boss@gmail.com', { hd: undefined })))).toBe(403);
    expect(await attempt(await signer.sign(claims('mg99999901@gvcs-mg.org')))).toBe(403);
    expect(await attempt('not-a-token')).toBe(401);
    expect(await attempt(await signer.sign(claims('boss@gvcs-mg.org', { exp: NOW_SEC - 1 })))).toBe(401);
  });

  it('공개키를 받지 못하면 서버 오류로 돌려준다', async () => {
    const down = async () => { const e = new Error('jwks_unavailable'); e.code = 'jwks_unavailable'; throw e; };

    const res = await login(loginRequest(await signer.sign(claims('boss@gvcs-mg.org'))), ENV, { getJwk: down });

    expect(res.status).toBe(500);
  });

  it('로그아웃은 쿠키를 지운다', () => {
    expect(logout().headers.get('set-cookie')).toMatch(/Max-Age=0$/);
  });
});

describe('요청마다 관리자 확인 (N-40)', () => {
  it('서명된 쿠키가 있고 명단에 있으면 그 계정이다', async () => {
    const value = await signSession('boss@gvcs-mg.org', ENV.SESSION_SECRET, 600);

    expect(await currentAdmin(withCookie(value), ENV)).toBe('boss@gvcs-mg.org');
  });

  it('쿠키가 없거나 변조되면 401, 명단에서 빠지면 바로 403', async () => {
    const value = await signSession('boss@gvcs-mg.org', ENV.SESSION_SECRET, 600);

    await expect(currentAdmin(new Request('https://tkd.gvcs.site/'), ENV)).rejects.toMatchObject({ code: 'unauthorized' });
    await expect(currentAdmin(withCookie(`${value}x`), ENV)).rejects.toMatchObject({ code: 'unauthorized' });
    await expect(currentAdmin(withCookie(value), { ...ENV, ADMIN_EMAILS: 't2@gvcs-mg.org' })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('세션 비밀이 짧으면 어떤 요청도 받지 않는다', async () => {
    await expect(currentAdmin(new Request('https://tkd.gvcs.site/'), { ...ENV, SESSION_SECRET: 'short' })).rejects.toMatchObject({ code: 'server_error' });
  });
});

// Worker 를 거친 경로 — 설정 값은 vitest.config.js 의 합성 바인딩(관리자 boot@gvcs-mg.org).
describe('로그인 경로 연결 (계획 Task 11)', () => {
  const BINDING_SECRET = 'test-session-secret-0123456789abcdef';
  const site = (path, init = {}) => SELF.fetch(`https://tkd.gvcs.site${path}`, init);
  const post = (path, body = {}, headers = {}) =>
    site(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const cookieOf = async (email) => `${SESSION_COOKIE}=${await signSession(email, BINDING_SECRET, 600)}`;

  it('/api/login 은 잘못된 토큰을 401로 거부하고 쿠키를 주지 않는다', async () => {
    const res = await post('/api/login', { credential: 'not-a-token' });

    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('/api/logout 은 쿠키를 지운다', async () => {
    const res = await post('/api/logout');

    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/^__Host-tkd_session=; .*Max-Age=0$/);
  });

  it('/api/me 는 로그인한 관리자의 이메일을 돌려주고, 쿠키가 없으면 401', async () => {
    const res = await site('/api/me', { headers: { cookie: await cookieOf('boot@gvcs-mg.org') } });

    expect(await res.json()).toEqual({ email: 'boot@gvcs-mg.org' });
    expect((await site('/api/me')).status).toBe(401);
  });

  it('C-92 /api/admin/* 는 쿠키가 없으면 401, 명단 밖이면 403', async () => {
    expect((await site('/api/admin/tournaments')).status).toBe(401);
    expect((await post('/api/admin/tournaments')).status).toBe(401);
    const outsider = await site('/api/admin/tournaments', { headers: { cookie: await cookieOf('other@gvcs-mg.org') } });
    expect(outsider.status).toBe(403);
  });

  it('C-92 관리자라도 없는 관리 경로는 404', async () => {
    const res = await site('/api/admin/없는-경로', { headers: { cookie: await cookieOf('boot@gvcs-mg.org') } });

    expect(res.status).toBe(404);
  });

  it('다른 사이트에서 온 로그인·관리 요청은 인증보다 먼저 거부한다', async () => {
    expect((await post('/api/login', { credential: 'x' }, { 'sec-fetch-site': 'cross-site' })).status).toBe(400);
    expect((await post('/api/admin/tournaments', {}, { 'sec-fetch-site': 'cross-site' })).status).toBe(400);
  });

  it('로그인·로그아웃은 POST, 내 정보는 GET 만 받는다', async () => {
    expect((await site('/api/login')).status).toBe(404);
    expect((await post('/api/me')).status).toBe(404);
  });
});
