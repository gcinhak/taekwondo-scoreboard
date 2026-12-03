// 기기 표지(PRD F-15, C-168) — PIN 틀린 횟수를 기기(브라우저)마다 세려고 브라우저가 한 번 만들어 두는 무작위 글자.
import { describe, expect, it } from 'vitest';
import { isDeviceTag, newDeviceTag } from '../public/shared/device-tag.js';

const TAG = 'a'.repeat(32);

describe('C-168 기기 표지 (F-15)', () => {
  it('새 표지는 32자리 16진수이고 만들 때마다 다르다', () => {
    const tags = Array.from({ length: 20 }, () => newDeviceTag());

    expect(tags.every((tag) => /^[0-9a-f]{32}$/.test(tag))).toBe(true);
    expect(tags.every(isDeviceTag)).toBe(true);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('표지 꼴이 아닌 값은 표지로 보지 않는다', () => {
    const others = [undefined, null, 42, {}, [TAG], '', TAG.slice(1), `${TAG}a`, TAG.toUpperCase(), `${TAG.slice(1)}g`, ` ${TAG.slice(1)}`];

    expect(isDeviceTag(TAG)).toBe(true);
    expect(others.filter(isDeviceTag)).toEqual([]);
  });
});
