// 태권도 전광판 Worker. 상태 변경 요청 검사(CSRF)를 라우팅보다 먼저 하고, 코트 연결은 코트의 Durable Object 로 넘긴다.
// /api/admin/* 는 처리기보다 먼저 관리자 확인(currentAdmin)을 통과해야 한다(N-40, C-92). 화면 HTML 은 형식이 맞는 주소에만 준다(K20).
import adminHtml from './pages/admin.html';
import boardHtml from './pages/board.html';
import homeHtml from './pages/home.html';
import judgeHtml from './pages/judge.html';
import operatorHtml from './pages/operator.html';
import { CourtRoom } from './court-room.js';
import { currentAdmin } from './lib/admin-auth.js';
import { runCleanup } from './lib/cleanup.js';
import { findCourtByBoardKey, findCourtByCode, findCourtInfo, isBoardKey, isCourtCode } from './lib/courts.js';
import { HttpError, fail, guardMutation, json } from './lib/http.js';
import { page, robots } from './lib/pages.js';
import { handleAdmin } from './routes/admin.js';
import { login, logout, me } from './routes/auth.js';
import { join } from './routes/join.js';

export { CourtRoom };

const COURT_WS = /^\/ws\/court\/([^/]+)$/;
const BOARD_WS = /^\/ws\/board\/([^/]+)$/;
const COURT_INFO = /^\/api\/court\/([^/]+)$/;
const READ_METHODS = new Set(['GET', 'HEAD']);

// 화면 주소 → [HTML, CSP 종류, 경로 조각 검사]. 코드·키의 형식만 보고, 있는지는 화면이 API·WebSocket 으로 확인한다.
const PAGES = Object.freeze([
  [/^\/$/, homeHtml, 'device', null],
  [/^\/c\/([^/]+)$/, judgeHtml, 'device', isCourtCode],
  [/^\/op\/([^/]+)$/, operatorHtml, 'device', isCourtCode],
  [/^\/op\/([^/]+)\/board$/, boardHtml, 'device', isCourtCode],   // 노트북 한 대 운영의 전광판 창(F-67) — 기록원 기기의 토큰으로 붙는다
  [/^\/b\/([^/]+)$/, boardHtml, 'device', isBoardKey],
  [/^\/admin$/, adminHtml, 'admin', null],
]);

function routePage(pathname, env) {
  for (const [pattern, html, kind, check] of PAGES) {
    const m = pattern.exec(pathname);
    if (m && (!check || check(m[1]))) return page(html, env, kind);
  }
  return null;
}

/** 참여 화면의 코트 확인(F-10). 로그인 없이 코드만으로 — 코트·대회 이름만 돌려준다. */
async function courtInfo(env, code) {
  const info = await findCourtInfo(env.DB, code);
  return info ? json({ name: info.name, tournament: info.tournament }) : fail('not_found', '코트를 찾을 수 없습니다.');
}

/** 코트의 DO 로 WebSocket 연결을 넘긴다. 코트·대회 id 는 Worker 가 확인해 머리글로 붙인다(DO 는 바깥에서 직접 닿지 않는다). */
function connect(request, env, court, board) {
  const headers = new Headers({ upgrade: 'websocket', 'x-court-id': court.id, 'x-tournament-id': court.tournament_id });
  if (board) headers.set('x-board', '1');
  const stub = env.COURT.get(env.COURT.idFromName(court.id));
  return stub.fetch(new Request('https://court/connect', { headers }));
}

/** 대회 관리 API. 관리자 확인을 통과한 요청만 처리기에 닿는다. */
async function routeAdmin(request, env) {
  const actor = await currentAdmin(request, env);
  return handleAdmin(request, env, actor, Date.now());
}

async function route(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/join' && request.method === 'POST') return join(request, env);
  if (pathname === '/api/login' && request.method === 'POST') return login(request, env);
  if (pathname === '/api/logout' && request.method === 'POST') return logout();
  if (pathname === '/api/me' && request.method === 'GET') return me(request, env);
  if (pathname.startsWith('/api/admin/')) return routeAdmin(request, env);
  const info = request.method === 'GET' && COURT_INFO.exec(pathname);
  if (info) return courtInfo(env, info[1]);
  if (pathname === '/robots.txt' && READ_METHODS.has(request.method)) return robots();
  const html = READ_METHODS.has(request.method) ? routePage(pathname, env) : null;
  if (html) return html;
  const isWs = request.method === 'GET' && (COURT_WS.test(pathname) || BOARD_WS.test(pathname));
  if (isWs && request.headers.get('upgrade') !== 'websocket') return fail('invalid', '화면에서 바로 여는 주소가 아닙니다.'); // D1 조회보다 먼저
  const courtCode = request.method === 'GET' && COURT_WS.exec(pathname);
  if (courtCode) {
    const court = await findCourtByCode(env.DB, courtCode[1]);
    return court ? connect(request, env, court, false) : fail('not_found');
  }
  const boardKey = request.method === 'GET' && BOARD_WS.exec(pathname);
  if (boardKey) {
    const court = await findCourtByBoardKey(env.DB, boardKey[1]);
    return court ? connect(request, env, court, true) : fail('not_found');
  }
  return fail('not_found');
}

export default {
  async fetch(request, env) {
    const blocked = guardMutation(request);
    if (blocked) return blocked;
    try {
      return await route(request, env);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.code, err.userMessage, undefined, err.fields);
      console.error('server_error', err instanceof Error ? err.name : 'unknown'); // 경로·입력값은 남기지 않는다(N-41)
      return fail('server_error');
    }
  },

  /** 하루 한 번(wrangler.jsonc triggers) — 삭제 기한이 지난 대회와 오래된 PIN 시도 기록을 지운다(D14). */
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runCleanup(env, controller.scheduledTime).catch((err) => {
      console.error('cleanup_error', err instanceof Error ? err.name : 'unknown');
    }));
  },
};
