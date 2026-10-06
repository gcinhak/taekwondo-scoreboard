// 화면 HTML 응답(PRD N-42, N-46, 구현 결정 K20). 요청마다 새 nonce 를 만들어 CSP 와 본문의 __NONCE__ 에 같이 넣는다(형제 앱 방식).
// 전광판·부심·운영자 화면은 바깥 출처를 하나도 열지 않는다. 대회 관리 화면만 Google 로그인(GIS) 출처를 연다.
import { BASE_HEADERS } from './http.js';

const GSI = 'https://accounts.google.com/gsi/';

const deviceCsp = (nonce) => [
  "default-src 'self'",
  `script-src 'nonce-${nonce}' 'self'`,
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

const adminCsp = (nonce) => [
  "default-src 'self'",
  `script-src 'nonce-${nonce}' 'self' ${GSI}client`,
  `style-src 'self' 'unsafe-inline' ${GSI}style`,   // GIS 버튼이 인라인 스타일을 쓴다(형제 앱과 같음)
  "img-src 'self' data:",
  "font-src 'self'",
  `frame-src ${GSI}`,
  `connect-src 'self' ${GSI}`,
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

const escapeAttr = (s) => String(s).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);

const ROBOTS_TXT = 'User-agent: *\nDisallow: /\n';

/** 검색 로봇 — 어떤 화면도 수집하지 않게 한다. 전광판 링크에 키가 들어 있다(N-42, C-94). */
export const robots = () => new Response(ROBOTS_TXT, {
  headers: { 'content-type': 'text/plain; charset=utf-8', ...BASE_HEADERS, 'cache-control': 'public, max-age=86400' },
});

/**
 * @param {string} html src/pages/*.html — __NONCE__·__CLIENT_ID__ 를 치환한다(치환 값은 함수로 넘겨 `$&` 같은 패턴이 해석되지 않게)
 * @param {object} env
 * @param {'device'|'admin'} kind
 */
export function page(html, env, kind = 'device') {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const body = html.replace(/__NONCE__/g, () => nonce).replace(/__CLIENT_ID__/g, () => escapeAttr(env.GOOGLE_CLIENT_ID || ''));
  return new Response(body, {
    headers: {
      'content-type': 'text/html; charset=utf-8', ...BASE_HEADERS, 'cache-control': 'no-store',
      'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',   // 전광판 키가 주소에 있다(N-42)
      'content-security-policy': kind === 'admin' ? adminCsp(nonce) : deviceCsp(nonce),
    },
  });
}
