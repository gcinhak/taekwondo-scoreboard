/**
 * public/shared/qr.js — 발급 인쇄용 한 장의 QR(PRD F-05 — 전광판 링크, 부심 주소). 버전 6(106바이트)까지 — 전광판 주소는 약 68바이트.
 * 최소 QR 인코더 — 바이트 모드 · EC 레벨 M · 버전 1~6 전용(런타임 의존성 0개 규칙 때문에 직접 구현).
 * 형제 앱 ~/dev/projects/gvcs-signage-cf/public/shared/qr.js 를 그대로 옮겼다(머리 주석을 바꾸고, 문자열 HTML 을 만드는 qrSvg 는 뺐다 — N-46).
 * 화면은 qrMatrix 로 DOM 을 만든다(public/js/qr-node.js).
 * 버전 7 이상은 18비트 버전 정보 블록이 더 필요해 만들지 않는다 — 넘치면 null.
 */

/* ---------- GF(256) ---------- */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
(function () {
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
function gmul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]; }

function genPoly(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const ng = new Array(g.length + 1).fill(0);
    // g 는 최고차항이 앞(g[0]=1)인 내림차순. (x + α^i) 를 곱한다.
    for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); }
    g = ng;
  }
  return g;
}
function rsEncode(data, ecLen) {
  const g = genPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const f = res[i];
    if (!f) continue;
    for (let j = 0; j <= ecLen; j++) res[i + j] ^= gmul(g[j], f);
  }
  return res.slice(data.length);
}

/* ---------- 버전 표 (EC 레벨 M) : [EC코드워드/블록, 그룹1 블록수, 그룹1 데이터, 그룹2 블록수, 그룹2 데이터] ---------- */
const SPEC_M = {
  1: [10, 1, 16, 0, 0],
  2: [16, 1, 28, 0, 0],
  3: [26, 1, 44, 0, 0],
  4: [18, 2, 32, 0, 0],
  5: [24, 2, 43, 0, 0],
  6: [16, 4, 27, 0, 0]
};
// 정렬 패턴 중심 좌표 (버전 1 은 없음)
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
];

/* ---------- 벌점 (JIS X 0510 N1~N4) — 마스크 선택용 ---------- */
function penalty(m, size) {
  let p = 0;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < size; i++) {
      let run = 0, prev = -1;
      for (let j = 0; j < size; j++) {
        const v = k ? m[j][i] : m[i][j];
        if (v === prev) { run++; if (run === 5) p += 3; else if (run > 5) p += 1; }
        else { prev = v; run = 1; }
      }
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = m[y][x];
      if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) p += 3;
    }
  }
  const A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < size; i++) {
      for (let j = 0; j + 11 <= size; j++) {
        let a = true, b = true;
        for (let t = 0; t < 11; t++) {
          const v = k ? m[j + t][i] : m[i][j + t];
          if (v !== A[t]) a = false;
          if (v !== B[t]) b = false;
        }
        if (a) p += 40;
        if (b) p += 40;
      }
    }
  }
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) dark += m[y][x];
  p += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
  return p;
}

/* ---------- 매트릭스 ---------- */
export function qrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let ver = 0;
  for (let v = 1; v <= 6; v++) {
    const e = SPEC_M[v];
    if (bytes.length <= e[1] * e[2] + e[3] * e[4] - 2) { ver = v; break; }
  }
  if (!ver) return null;

  const e = SPEC_M[ver];
  const dataCw = e[1] * e[2] + e[3] * e[4];

  // 비트열: 모드(0100) + 문자수(8비트, v1~9) + 데이터 + 종단자 + 패딩
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  push(4, 4); push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  for (let i = 0; i < 4 && bits.length < dataCw * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const dcw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dcw.push(v);
  }
  for (let i = 0; dcw.length < dataCw; i++) dcw.push(i % 2 ? 0x11 : 0xEC);

  // 블록 분할 → RS → 인터리브
  const blocks = [], ecs = [];
  let p = 0;
  [[e[1], e[2]], [e[3], e[4]]].forEach(([cnt, len]) => {
    for (let i = 0; i < cnt; i++) {
      const d = dcw.slice(p, p + len); p += len;
      blocks.push(d); ecs.push(rsEncode(Uint8Array.from(d), e[0]));
    }
  });
  const cw = [];
  const maxD = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) cw.push(b[i]);
  for (let i = 0; i < e[0]; i++) for (const c of ecs) cw.push(c[i]);

  // 기능 패턴
  const size = 17 + 4 * ver;
  const m = [], fn = [];
  for (let i = 0; i < size; i++) { m.push(new Uint8Array(size)); fn.push(new Uint8Array(size)); }
  const set = (x, y, v) => { if (x < 0 || y < 0 || x >= size || y >= size) return; m[y][x] = v; fn[y][x] = 1; };

  const finder = (ox, oy) => {
    for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) {
      const ring = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 && (dx === 0 || dx === 6 || dy === 0 || dy === 6);
      const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      set(ox + dx, oy + dy, (ring || core) ? 1 : 0);
    }
  };
  finder(0, 0); finder(size - 7, 0); finder(0, size - 7);
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0 ? 1 : 0); set(6, i, i % 2 === 0 ? 1 : 0); }
  for (const ay of ALIGN[ver]) for (const ax of ALIGN[ver]) {
    if (fn[ay][ax]) continue;   // 파인더와 겹치는 자리는 건너뛴다
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1 ? 1 : 0);
    }
  }
  set(8, size - 8, 1);                      // 항상 어두운 모듈
  for (let i = 0; i < 9; i++) {             // 포맷 정보 자리 예약
    if (!fn[i][8]) set(8, i, 0);
    if (!fn[8][i]) set(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    if (!fn[size - 1 - i][8]) set(8, size - 1 - i, 0);
    if (!fn[8][size - 1 - i]) set(size - 1 - i, 8, 0);
  }

  // 데이터 배치 (오른쪽 아래에서 2열씩 지그재그)
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (fn[y][x] || bi >= cw.length * 8) continue;
        m[y][x] = (cw[bi >> 3] >> (7 - (bi & 7))) & 1;
        bi++;
      }
    }
  }

  // 마스크 8종 중 벌점 최소 선택
  let best = null, bestP = Infinity;
  for (let k = 0; k < 8; k++) {
    const t = m.map((row) => Uint8Array.from(row));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!fn[y][x] && MASKS[k](x, y)) t[y][x] ^= 1;
    }
    placeFormat(t, size, k);
    const s = penalty(t, size);
    if (s < bestP) { bestP = s; best = t; }
  }
  return best;
}

// 포맷 정보 15비트 = (EC레벨 M=0b00)<<3 | 마스크, BCH(15,5) + 0x5412 마스킹
function placeFormat(t, size, mask) {
  const data = (0 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
  const f = ((data << 10) | rem) ^ 0x5412;
  const bit = (i) => (f >> i) & 1;
  for (let i = 0; i <= 5; i++) t[i][8] = bit(i);
  t[7][8] = bit(6);
  t[8][8] = bit(7);
  t[8][7] = bit(8);
  for (let i = 9; i < 15; i++) t[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) t[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) t[size - 15 + i][8] = bit(i);
  t[size - 8][8] = 1;
}
