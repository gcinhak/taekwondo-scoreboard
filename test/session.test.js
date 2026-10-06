// 세션 쿠키 서명·검증(src/lib/session.js — std-photo 사본). std-photo verify-unit 의 5건을 옮겼다.
import { describe, expect, it } from 'vitest';
import { safeEqual, signSession, verifySession } from '../src/lib/session.js';

const b64url = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('세션 서명', () => {
  it('서명한 값을 검증하면 소문자 이메일이 돌아온다', async () => {
    const v = await signSession('A@gvcs-mg.org', 's3cret', 60, 1000);

    expect(await verifySession(v, 's3cret', 1001)).toBe('a@gvcs-mg.org');
  });

  it('만료 시각이 되면 null 이다', async () => {
    const v = await signSession('a@gvcs-mg.org', 's3cret', 60, 1000);

    expect(await verifySession(v, 's3cret', 1059)).toBe('a@gvcs-mg.org');
    expect(await verifySession(v, 's3cret', 1060)).toBeNull();
  });

  it('다른 비밀키로는 검증되지 않는다', async () => {
    const v = await signSession('a@gvcs-mg.org', 's3cret', 60, 1000);

    expect(await verifySession(v, 'other', 1001)).toBeNull();
  });

  it('이메일 부분을 바꾸면 검증되지 않는다', async () => {
    const [, exp, mac] = (await signSession('a@gvcs-mg.org', 's3cret', 60, 1000)).split('.');
    const forged = [b64url('b@gvcs-mg.org'), exp, mac].join('.');

    expect(await verifySession(forged, 's3cret', 1001)).toBeNull();
  });

  it('빈 값·조각 수 오류·문자열 아님은 null 이다', async () => {
    expect(await verifySession(null, 's3cret')).toBeNull();
    expect(await verifySession('', 's3cret')).toBeNull();
    expect(await verifySession('x.y', 's3cret')).toBeNull();
    expect(await verifySession(42, 's3cret')).toBeNull();
  });

  it('safeEqual 은 길이·내용이 모두 같을 때만 참이다', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'ab')).toBe(false);
  });
});
