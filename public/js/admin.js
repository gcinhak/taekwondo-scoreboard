// 대회 관리 화면(PRD F-01~F-07, F-72, F-73 — 계획 Task 19). Google 계정으로 로그인한 대회 관리자만 쓴다(N-40).
// 주소: #/ 대회 목록, #/t/<id>/<탭> 대회 하나(현황·경기·코트·프리셋·대회). 서버 API 는 계획서 M4 절의 'API(구현)'.
import { $, button, el, replace } from './dom.js';
import { detailView } from './admin-detail.js';
import { listView } from './admin-list.js';
import { SESSION_ENDED, call, errorText, installNameTip } from './admin-ui.js';

const app = $('app');
const who = $('who');
const back = $('back');   // 머리 줄의 '← 대회 목록' — 대회 화면에서만(2026-12-02 사용자 요청)
const GSI_WAIT_MS = 10_000;
const GSI_POLL_MS = 100;
const clientId = document.querySelector('meta[name="google-client-id"]')?.content ?? '';
let gsiReady = false;
let email = null;

const show = (...nodes) => replace(app, ...nodes);
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
const sheetOpen = () => Boolean(app.querySelector('.sheet[data-once]'));   // 다시 인쇄할 수 없는 안내지만 묻는다(K25)
const SHEET_LEAVE = '접속 안내지 화면을 떠나면 PIN 과 전광판 링크를 다시 볼 수 없습니다(재발급해야 합니다). 떠날까요?';
let generation = 0;     // 화면을 그릴 때마다 올린다 — 늦게 온 앞 화면의 응답이 새 화면을 덮지 않게
let shownHash = location.hash;

const safeDecode = (text) => { try { return decodeURIComponent(text); } catch { return null; } };

function route() {
  if (!email) return;
  if (sheetOpen() && location.hash !== shownHash && !window.confirm(SHEET_LEAVE)) {
    history.replaceState(null, '', shownHash || '#/');   // 주소만 되돌린다(hashchange 가 다시 나지 않는다)
    return;
  }
  shownHash = location.hash;
  generation += 1;
  const mine = generation;
  const guarded = (...nodes) => { if (mine === generation) show(...nodes); };
  const [, kind, rawId, tab] = location.hash.split('/');
  const id = rawId ? safeDecode(rawId) : null;
  const inTournament = kind === 't' && Boolean(id);
  if (back) back.hidden = !inTournament;
  if (inTournament) detailView({ show: guarded, go, id, tab: tab ?? 'status', isCurrent: () => mine === generation });
  else listView({ show: guarded, go });
}

async function waitForGsi() {
  const deadline = Date.now() + GSI_WAIT_MS;
  while (!window.google?.accounts?.id) {
    if (Date.now() > deadline) throw new Error('Google 로그인 화면을 불러오지 못했습니다. 네트워크를 확인하고 새로 고치십시오.');
    await new Promise((r) => setTimeout(r, GSI_POLL_MS));
  }
  return window.google.accounts.id;
}

async function onCredential(response) {
  try {
    await call('POST', '/api/login', { credential: response.credential });
    await boot();
  } catch (err) {
    showLogin(errorText(err));
  }
}

async function showLogin(message = '') {
  email = null;
  who.hidden = true;
  if (back) back.hidden = true;
  const slot = el('div', { attrs: { id: 'gsi-button' } });
  const error = el('p', { className: 'error', attrs: { role: 'alert' }, text: message });
  show(el('div', { className: 'narrow login' }, [
    el('span', { className: 'brand-mark', attrs: { 'aria-hidden': 'true' } }, [el('i'), el('i')]),
    el('h2', { text: '대회 관리자 로그인' }), el('p', { className: 'hint', text: '학교 Google 계정으로 로그인합니다. 대회 관리자 명단에 있는 계정만 들어올 수 있습니다.' }),
    slot, error,
  ]));
  if (!clientId) { error.textContent = 'Google 로그인이 아직 설정되지 않았습니다. 시스템 담당자에게 알려 주십시오.'; return; }
  try {
    const gsi = await waitForGsi();
    if (!gsiReady) { gsi.initialize({ client_id: clientId, callback: onCredential, ux_mode: 'popup' }); gsiReady = true; }
    gsi.renderButton(slot, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'ko' });
  } catch (err) {
    error.textContent = errorText(err);
  }
}

async function logout() {
  try { await call('POST', '/api/logout'); } catch { /* 쿠키가 남아도 다음 확인에서 다시 묻는다 */ }
  window.google?.accounts?.id?.disableAutoSelect?.();
  showLogin();
}

function signedIn(address) {
  email = address;
  replace(who, el('span', { text: address }), button('로그아웃', logout));
  who.hidden = false;
  route();
}

async function boot() {
  show(el('p', { className: 'loading', text: '확인하고 있습니다.' }));
  try {
    const me = await call('GET', '/api/me');
    if (me.email) signedIn(me.email);
    else showLogin();
  } catch (err) {
    if (err.status === 401 || err.status === 403) { showLogin(err.status === 403 ? errorText(err) : ''); return; }
    show(el('div', { className: 'narrow' }, [el('p', { className: 'error', text: errorText(err) }), button('다시 시도', boot)]));
  }
}

window.addEventListener('hashchange', route);
installNameTip();   // 줄여 보인 선수 이름의 전체를 커서 옆에 바로
window.addEventListener('beforeunload', (e) => { if (sheetOpen()) e.preventDefault(); });
window.addEventListener(SESSION_ENDED, () => { if (email) showLogin('로그인이 끝났습니다. 다시 로그인하십시오.'); });
boot();
