// 기기 표지(PRD F-15, C-168, 계획 K24) — PIN 틀린 횟수를 기기(브라우저)마다 세려고 브라우저가 한 번 만들어 두는 무작위 글자.
// 학교 와이파이처럼 여러 기기가 한 접속 주소를 쓰면, 주소로 세는 잠금은 한 기기의 실수로 모두를 잠근다.
// 비밀이 아니다 — 지우거나 바꾸면 새 기기로 셀 뿐이라, 기기를 바꿔 가며 두드리는 것은 코트·역할 합산 한도가 막는다
// (src/routes/join.js). 서버에는 해시로만 남는다(N-43).
const TAG_BYTES = 16;
const TAG_RE = /^[0-9a-f]{32}$/;

/** @param {unknown} value @returns {boolean} 표지 꼴(32자리 16진수 소문자)인지 */
export const isDeviceTag = (value) => typeof value === 'string' && TAG_RE.test(value);

/** @returns {string} 새 표지 — 브라우저와 서버(workerd) 모두의 crypto.getRandomValues 로 만든다 */
export const newDeviceTag = () => [...crypto.getRandomValues(new Uint8Array(TAG_BYTES))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');
