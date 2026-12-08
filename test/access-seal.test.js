// 접속 안내지 보관본(K25, C-178) — PIN·전광판 키를 코트마다 암호화해 두고 관리자만 다시 연다.
import { describe, expect, it } from 'vitest';
import { accessSecretOk, openAccess, sealAccess } from '../src/lib/access-seal.js';

const SECRET = 'test-access-secret-0123456789abcdef';   // 합성 값
const OTHER = 'test-access-secret-fedcba9876543210';
const PLAIN = Object.freeze({ operatorPin: '123456', judgePin: '654321', boardKey: 'A'.repeat(43) });

describe('C-178 접속 안내지 보관본 (K25)', () => {
  it('봉한 것을 같은 코트·같은 비밀값으로 열면 원래 값이 나오고, 봉한 글에는 원문이 없다', async () => {
    const sealed = await sealAccess(SECRET, 'court-1', PLAIN);

    expect(await openAccess(SECRET, 'court-1', sealed)).toEqual(PLAIN);
    for (const value of Object.values(PLAIN)) expect(sealed).not.toContain(value);
  });

  it('같은 값을 두 번 봉해도 글이 다르다(매번 새 초기값)', async () => {
    expect(await sealAccess(SECRET, 'court-1', PLAIN)).not.toBe(await sealAccess(SECRET, 'court-1', PLAIN));
  });

  it('다른 코트에 옮겨 붙이거나, 다른 비밀값이거나, 한 글자라도 바뀌면 열리지 않는다', async () => {
    const sealed = await sealAccess(SECRET, 'court-1', PLAIN);
    const last = sealed.at(-2) === 'A' ? 'B' : 'A';
    const tampered = `${sealed.slice(0, -2)}${last}${sealed.at(-1)}`;

    expect(await openAccess(SECRET, 'court-2', sealed)).toBeNull();
    expect(await openAccess(OTHER, 'court-1', sealed)).toBeNull();
    expect(await openAccess(SECRET, 'court-1', tampered)).toBeNull();
  });

  it('보관본이 없거나 꼴이 다르면 열지 않는다', async () => {
    for (const bad of [null, undefined, '', 'v1', 'v2.AAAA.BBBB', 'v1.!!!.???', 42]) {
      expect(await openAccess(SECRET, 'court-1', bad)).toBeNull();
    }
  });

  it('전광판 키 없이 봉할 수 있다(전광판 키를 모르는 옛 코트의 재발급)', async () => {
    const { boardKey, ...pins } = PLAIN;

    expect(await openAccess(SECRET, 'court-1', await sealAccess(SECRET, 'court-1', pins))).toEqual(pins);
    expect(boardKey).toHaveLength(43);
  });

  it('비밀값은 32자 이상이어야 쓴다', () => {
    expect(accessSecretOk({ ACCESS_SECRET: SECRET })).toBe(true);
    expect(accessSecretOk({ ACCESS_SECRET: 'short' })).toBe(false);
    expect(accessSecretOk({})).toBe(false);
  });
});
