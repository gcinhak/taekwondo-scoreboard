// 접속 탭(PRD F-05, 구현 결정 K25 — 2026-12-08 사용자 결정 "추천대로 진행한다"). 코트마다 코드·주소와 [안내지 인쇄]·[PIN 재발급], 위에 [모든 코트 인쇄].
// 안내지 인쇄는 서버의 보관본을 받아 그대로 다시 인쇄한다 — 아무 기기도 끊지 않고 몇 번이든 된다. 보관본이 없는 코트(이 판 전에 발급했거나
// 서버에 보관 설정이 없을 때)는 PIN 재발급을 해야 인쇄할 수 있다고 알린다.
// 재발급하면 이전 PIN 은 즉시 무효가 되고 연결된 기록원·부심이 끊긴다(K12 — 코트 단위). 전광판 링크는 고를 때만 바꾸며, 그때는 전광판도 끊긴다(K17).
import { courtLinks } from '/shared/admin-view.js';
import { el } from './dom.js';
import { issueSheet } from './admin-sheet.js';
import { action, actionCell, call, openForm } from './admin-ui.js';

const enc = encodeURIComponent;
const NO_STORAGE = '서버에 안내지 보관 설정이 없어 다시 인쇄할 수 없습니다. [PIN 재발급]을 하면 그 화면에서 한 번 볼 수 있습니다 — 그때 인쇄하십시오.';
const NEEDS_REISSUE = '안내지를 보관하기 전에 발급한 코트가 있습니다. 그 코트는 [PIN 재발급]을 한 번 하면, 그 뒤로는 언제든 다시 인쇄할 수 있습니다.';

const showSheet = (ctx, courts, warning) => ctx.show(issueSheet({ tournamentName: ctx.detail.tournament.name, courts, onClose: ctx.reload, warning }));

/** 보관본을 받아 안내지를 연다(PIN 은 그대로, 기기도 그대로). */
async function printCourts(ctx, courts) {
  const opened = await Promise.all(courts.map((c) => call('GET', `/api/admin/courts/${enc(c.id)}/access`)));
  showSheet(ctx, opened.map((r) => r.court));
}

function reissueForm(ctx, court) {
  const board = el('input', { attrs: { type: 'checkbox' } });
  openForm({
    title: `${court.name} PIN 재발급`,
    fields: [
      el('p', { text: 'PIN 이 새어 나갔거나 바꿔야 할 때만 씁니다. 안내지를 다시 뽑는 것만이라면 [안내지 인쇄]를 누르십시오.' }),
      el('p', { text: '기록원·부심 PIN 을 새로 만듭니다. 이전 PIN 은 바로 쓸 수 없고, 연결된 기록원·부심 기기는 끊깁니다(새 PIN 으로 다시 들어옵니다).' }),
      el('label', { className: 'check', text: ' 전광판 링크도 바꾸기(링크가 새어 나갔을 때 — 전광판도 끊기고 새 링크로 다시 열어야 합니다)' }, [board]),
      ...(court.printable ? [] : [el('p', { className: 'hint', text: '이 코트의 전광판 링크는 보관돼 있지 않습니다. 바꾸지 않으면 새 안내지에 전광판 링크가 빠집니다(켜져 있는 전광판은 그대로 씁니다).' })]),
    ],
    submitLabel: '재발급', danger: true,
    async onSubmit() {
      const { court: issued, kicked } = await call('POST', `/api/admin/courts/${enc(court.id)}/reissue`, { boardKey: board.checked });
      showSheet(ctx, [issued], kicked ? '' : '연결된 기기를 끊지 못했습니다. 이전 PIN 으로 붙어 있는 기기가 남았을 수 있으니 한 번 더 재발급하십시오.');
    },
  });
}

function courtRow(ctx, court) {
  const links = courtLinks(location.origin, court);
  const printable = court.printable && !ctx.closed;
  return el('tr', {}, [
    el('td', { className: 'num', text: String(court.position) }),
    el('td', { text: court.name }),
    el('td', { className: 'num code', text: court.code }),
    el('td', {}, [el('a', { text: '부심', attrs: { href: links.judge, target: '_blank', rel: 'noopener' } }), ' · ',
      el('a', { text: '기록원', attrs: { href: links.operator, target: '_blank', rel: 'noopener' } })]),
    el('td', {}, [el('span', { className: `pill ${court.printable ? 'open' : 'rest'}`, text: court.printable ? '인쇄할 수 있음' : 'PIN 재발급 필요' })]),
    actionCell([
      action('안내지 인쇄', () => printCourts(ctx, [court]), { ariaLabel: `${court.name} 안내지 인쇄`, className: 'primary', disabled: !printable }),
      action('PIN 재발급', async () => reissueForm(ctx, court), { ariaLabel: `${court.name} PIN 재발급`, className: 'danger', disabled: ctx.closed }),
    ]),
  ]);
}

/** 탭 위의 알림 — 종료한 대회, 보관 설정 없음, 재발급이 필요한 코트. 없으면 null. */
function topNotice(ctx) {
  if (ctx.closed) return el('p', { className: 'hint', text: '종료한 대회입니다. PIN 과 전광판 링크는 모두 무효이고 안내지 보관본도 지웠습니다.' });
  if (!ctx.detail.canReprint) return el('p', { className: 'alert-band warn', text: NO_STORAGE });
  if (ctx.detail.courts.some((c) => !c.printable)) return el('p', { className: 'alert-band warn', text: NEEDS_REISSUE });
  return null;
}

/** @param {{ detail: { courts: object[], canReprint: boolean }, closed: boolean }} ctx */
export async function accessTab(ctx) {
  const { courts } = ctx.detail;
  const printable = courts.filter((c) => c.printable);
  const head = el('tr', {}, ['번호', '이름', '코드', '주소', '안내지', '관리'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  const notice = topNotice(ctx);
  return el('div', { className: 'access-tab' }, [
    el('p', { className: 'hint', text: '접속 안내지는 몇 번이든 다시 인쇄할 수 있고, 인쇄해도 연결된 기기는 끊기지 않습니다. PIN 은 [PIN 재발급]을 할 때만 바뀝니다.' }),
    ...(notice ? [notice] : []),
    el('div', { className: 'row' }, [
      action('모든 코트 인쇄', () => printCourts(ctx, printable), { className: 'primary', disabled: ctx.closed || printable.length === 0 }),
    ]),
    el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, courts.map((c) => courtRow(ctx, c)))]),
  ]);
}
