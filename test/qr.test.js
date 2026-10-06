// 발급 인쇄용 QR(public/shared/qr.js — PRD F-05): 바이트 모드·오류 정정 M·버전 1~6. 형제 앱 시험을 옮겼다.
// 이 앱의 주소(전광판 링크 /b/<43자 키>, 부심 /c/<코드>)가 담기는지 본다.
import { describe, expect, it } from 'vitest';
import { qrMatrix } from '../public/shared/qr.js';

const MAX_BYTES = 106;   // 버전 6·EC M 바이트 모드의 한계
const BASE = 'https://tkd.gvcs.site';
const FINDER = [
  [1, 1, 1, 1, 1, 1, 1], [1, 0, 0, 0, 0, 0, 1], [1, 0, 1, 1, 1, 0, 1], [1, 0, 1, 1, 1, 0, 1],
  [1, 0, 1, 1, 1, 0, 1], [1, 0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 1, 1, 1],
];
const block = (m, top, left) => FINDER.map((row, y) => row.map((_, x) => (m[top + y][left + x] ? 1 : 0)));

describe('qrMatrix', () => {
  it('버전마다 담을 수 있는 바이트까지는 한 변 17 + 4 × 버전의 정사각 행렬이다', () => {
    const cases = [[1, 21], [14, 21], [15, 25], [26, 25], [27, 29], [42, 29], [62, 33], [84, 37], [85, 41], [106, 41]];

    for (const [bytes, size] of cases) {
      const m = qrMatrix('x'.repeat(bytes));

      expect([m.length, m.every((row) => row.length === size)]).toEqual([size, true]);
    }
  });

  it('107바이트부터는 null 이다(버전 7 이상은 만들지 않는다)', () => {
    expect(qrMatrix('x'.repeat(MAX_BYTES + 1))).toBeNull();
  });

  it('세 모서리에 위치 찾기 무늬가 있고 사이를 타이밍 무늬가 잇는다', () => {
    const m = qrMatrix(`${BASE}/c/K7MP2Q`);
    const size = m.length;
    const timing = m[6].slice(8, size - 8).map((cell, i) => (cell ? 1 : 0) === (i % 2 === 0 ? 1 : 0));

    expect([block(m, 0, 0), block(m, 0, size - 7), block(m, size - 7, 0)]).toEqual([FINDER, FINDER, FINDER]);
    expect(timing.every(Boolean)).toBe(true);
  });

  it('F-05 전광판 링크(43자 키)와 부심 주소가 담긴다', () => {
    const board = `${BASE}/b/${'a1B2-_'.repeat(7)}x`;   // 43자 base64url 키

    expect(qrMatrix(board)).not.toBeNull();
    expect(qrMatrix(`${BASE}/c/K7MP2Q`)).not.toBeNull();
  });

  it('한글은 UTF-8 바이트로 센다', () => {
    expect(qrMatrix('가'.repeat(35))).not.toBeNull();   // 105바이트
    expect(qrMatrix('가'.repeat(36))).toBeNull();       // 108바이트
  });
});
