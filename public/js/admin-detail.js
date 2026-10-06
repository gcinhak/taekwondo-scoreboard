// 대회 하나 — 머리(이름·기간·종료 여부)와 탭(코트·규칙·경기·현황·대회 종료). 탭 내용은 탭별 모듈이 그린다.
import { button, el, replace } from './dom.js';
import { courtsTab } from './admin-courts.js';
import { manageTab } from './admin-manage.js';
import { matchesTab } from './admin-matches.js';
import { presetsTab } from './admin-presets.js';
import { statusTab } from './admin-status.js';
import { call, errorText } from './admin-ui.js';

// 탭은 대회 관리 흐름 순서(사용자 요청 2026-10-06): 코트 → 규칙 → 경기 → 현황(대회 중) → 대회 종료.
const TABS = Object.freeze([
  ['courts', '코트', courtsTab], ['presets', '규칙', presetsTab], ['matches', '경기', matchesTab], ['status', '현황', statusTab], ['manage', '대회 종료', manageTab],
]);
// 주소에 탭이 없으면(대회 목록에서 열 때) 현황 — 대회 당일 가장 자주 본다. 새 대회는 만든 뒤 코트 탭으로 간다(admin-list.js).
const DEFAULT_TAB = 'status';

/**
 * @param {{ show: (...n:Node[]) => void, go: (hash:string) => void, id: string, tab: string }} p
 */
export async function detailView({ show, go, id, tab }) {
  const base = `#/t/${encodeURIComponent(id)}`;
  const again = () => {   // 고친 뒤 다시 그릴 때 보던 자리를 지킨다(긴 경기 목록)
    const y = window.scrollY;
    return detailView({ show, go, id, tab }).then(() => window.scrollTo(0, y));
  };
  show(el('p', { className: 'loading', text: '불러오고 있습니다.' }));
  let detail;
  try {
    detail = await call('GET', `/api/admin/tournaments/${encodeURIComponent(id)}`);
  } catch (err) {
    show(el('div', { className: 'wide' }, [
      el('p', { className: 'error', text: err.status === 404 ? '대회를 찾을 수 없습니다(지워졌을 수 있습니다).' : errorText(err) }),
      el('div', { className: 'row' }, [el('a', { text: '대회 목록', attrs: { href: '#/' } }), button('다시 시도', again)]),
    ]));
    return;
  }
  const { tournament } = detail;
  const current = TABS.find(([key]) => key === tab) ?? TABS.find(([key]) => key === DEFAULT_TAB);
  const nav = el('nav', { className: 'tabs', attrs: { 'aria-label': '대회 메뉴' } }, TABS.map(([key, label]) => el('a', {
    text: label, attrs: { href: `${base}/${key}`, ...(key === current[0] ? { 'aria-current': 'page' } : {}) },
  })));
  const body = el('section', { className: 'tab-body', attrs: { 'aria-label': current[1] } }, [el('p', { className: 'loading', text: '불러오고 있습니다.' })]);
  const closed = Boolean(tournament.closedAt);
  const dates = `${tournament.startsOn}${tournament.endsOn === tournament.startsOn ? '' : ` ~ ${tournament.endsOn}`}`;
  show(el('div', { className: 'wide' }, [
    el('div', { className: 'page-head' }, [
      el('a', { className: 'back', text: '← 대회 목록', attrs: { href: '#/' } }),
      el('div', { className: 'row between' }, [el('h2', { text: tournament.name }), el('span', { className: `pill ${closed ? 'closed' : 'open'}`, text: closed ? '종료됨' : '진행 중' })]),
      el('p', { className: 'meta', text: `${dates}${closed ? ' · PIN·QR 접속이 모두 막혔습니다' : ''}` }),
    ]),
    nav, body,
  ]));
  const ctx = { detail, id, base, show, go, reload: again, closed };
  try {
    replace(body, await current[2](ctx));
  } catch (err) {
    replace(body, el('p', { className: 'error', text: errorText(err) }), button('다시 시도', again));
  }
}
