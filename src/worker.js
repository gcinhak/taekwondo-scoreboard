// 태권도 전광판 Worker. 상태 변경 요청 검사(CSRF)를 라우팅보다 먼저 한다.
// 라우팅은 M3(코트 연결 /ws)·M4(대회 관리 /api/admin)에서 채운다 — 지금은 모든 경로가 404 다.
import { fail, guardMutation } from './lib/http.js';

export default {
  async fetch(request) {
    const blocked = guardMutation(request);
    if (blocked) return blocked;
    return fail('not_found');
  },
};
