// 대회 하나 — 머리(이름·기간·종료 여부)와 탭(코트·규칙·대진·접속·현황·대회 종료). 탭 내용은 탭별 모듈이 그린다.
// 같은 대회 안에서 탭을 옮기면 머리와 탭 줄은 그대로 두고 탭 아래 내용만 다시 불러온다(2026-12-02 사용자 요청 "탭 및 위의 제목은 계속
// 남아 있고, 탭 아래 내용만 불러올 수 있도록"). 고친 뒤 다시 읽을 때(ctx.reload)도 화면 전체를 지우지 않고 머리와 탭 내용만 새로 그린다.
import { button, el, replace } from './dom.js';
import { accessTab } from './admin-access.js';
import { courtsTab } from './admin-courts.js';
import { manageTab } from './admin-manage.js';
import { matchesTab } from './admin-matches.js';
import { presetsTab } from './admin-presets.js';
import { statusTab } from './admin-status.js';
import { call, errorText } from './admin-ui.js';

// 탭은 대회 관리 흐름 순서(사용자 요청 2026-10-06): 코트 → 규칙 → 대진 → 접속(기기 준비·안내지 인쇄 — K25, 2026-12-08) → 현황(대회 중) → 대회 종료.
// '경기' 탭은 2026-12-02 사용자 결정으로 '대진'.
const TABS = Object.freeze([
  ['courts', '코트', courtsTab], ['presets', '규칙', presetsTab], ['matches', '대진', matchesTab], ['access', '접속', accessTab],
  ['status', '현황', statusTab], ['manage', '대회 종료', manageTab],
]);
// 주소에 탭이 없으면(대회 목록에서 열 때) 현황 — 대회 당일 가장 자주 본다. 새 대회는 만든 뒤 코트 탭으로 간다(admin-list.js).
const DEFAULT_TAB = 'status';

/** 지금 그려 둔 대회 틀 — 같은 대회의 탭을 옮길 때 다시 쓴다. { id, detail, root, head, nav, body } */
let shell = null;

const tabOf = (tab) => TABS.find(([key]) => key === tab) ?? TABS.find(([key]) => key === DEFAULT_TAB);
const loading = () => el('p', { className: 'loading', text: '불러오고 있습니다.' });

function headOf(tournament) {
  const closed = Boolean(tournament.closedAt);
  const dates = `${tournament.startsOn}${tournament.endsOn === tournament.startsOn ? '' : ` ~ ${tournament.endsOn}`}`;
  return el('div', { className: 'page-head' }, [
    el('div', { className: 'row between' }, [el('h2', { text: tournament.name }), el('span', { className: `pill ${closed ? 'closed' : 'open'}`, text: closed ? '종료됨' : '진행 중' })]),
    el('p', { className: 'meta', text: `${dates}${closed ? ' · PIN·QR 접속이 모두 막혔습니다' : ''}` }),
  ]);
}

function navOf(base) {
  return el('nav', { className: 'tabs', attrs: { 'aria-label': '대회 메뉴' } }, TABS.map(([key, label]) => el('a', { text: label, attrs: { href: `${base}/${key}`, 'data-tab': key } })));
}

/** 탭 줄의 표시와 탭 아래 내용만 바꾼다. isCurrent 가 거짓이면(그 사이 다른 화면으로 갔으면) 늦게 온 내용을 그리지 않는다. */
async function showTab({ show, go, id, tab, isCurrent }) {
  const current = tabOf(tab);
  for (const a of shell.nav.querySelectorAll('a')) {
    if (a.dataset.tab === current[0]) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  shell.body.setAttribute('aria-label', current[1]);
  replace(shell.body, loading());
  const base = `#/t/${encodeURIComponent(id)}`;
  const again = () => refresh({ show, go, id, tab, isCurrent });
  const ctx = { detail: shell.detail, id, base, show, go, reload: again, closed: Boolean(shell.detail.tournament.closedAt) };
  try {
    const content = await current[2](ctx);
    if (isCurrent()) replace(shell.body, content);
  } catch (err) {
    if (isCurrent()) replace(shell.body, el('p', { className: 'error', text: errorText(err) }), button('다시 시도', again));
  }
}

/**
 * 고친 뒤 다시 읽기 — 대회 정보를 새로 받아 머리와 지금 탭 내용만 다시 그린다. 보던 자리(긴 경기 목록)를 지킨다.
 * 접속 안내지처럼 화면 전체를 바꾼 뒤(틀이 떨어져 있음)에는 틀부터 다시 그린다 — 전에는 안내지를 닫으면 빈 화면이 남았다.
 */
async function refresh(p) {
  if (p.isCurrent() && !shell?.root.isConnected) return detailView(p);
  const y = window.scrollY;
  try {
    const detail = await call('GET', `/api/admin/tournaments/${encodeURIComponent(p.id)}`);
    if (!p.isCurrent() || !shell?.root.isConnected) return;
    const head = headOf(detail.tournament);
    shell.head.replaceWith(head);
    shell = { ...shell, detail, head };
  } catch (err) {
    if (p.isCurrent()) replace(shell.body, el('p', { className: 'error', text: errorText(err) }), button('다시 시도', () => refresh(p)));
    return;
  }
  await showTab(p);
  window.scrollTo(0, y);
}

/**
 * @param {{ show: (...n:Node[]) => void, go: (hash:string) => void, id: string, tab: string, isCurrent?: () => boolean }} p
 */
export async function detailView({ show, go, id, tab, isCurrent = () => true }) {
  const p = { show, go, id, tab, isCurrent };
  if (shell && shell.id === id && shell.root.isConnected) return showTab(p);   // 같은 대회 — 탭 아래만
  shell = null;
  show(loading());
  let detail;
  try {
    detail = await call('GET', `/api/admin/tournaments/${encodeURIComponent(id)}`);
  } catch (err) {
    show(el('div', { className: 'wide' }, [
      el('p', { className: 'error', text: err.status === 404 ? '대회를 찾을 수 없습니다(지워졌을 수 있습니다).' : errorText(err) }),
      el('div', { className: 'row' }, [el('a', { text: '대회 목록', attrs: { href: '#/' } }), button('다시 시도', () => detailView(p))]),
    ]));
    return;
  }
  if (!isCurrent()) return;
  const head = headOf(detail.tournament);
  const nav = navOf(`#/t/${encodeURIComponent(id)}`);
  const body = el('section', { className: 'tab-body' }, [loading()]);
  const root = el('div', { className: 'wide' }, [head, nav, body]);
  show(root);
  shell = { id, detail, root, head, nav, body };
  await showTab(p);
}
