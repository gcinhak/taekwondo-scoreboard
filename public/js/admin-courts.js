// 코트 탭(PRD F-01, F-05) — 이름 바꾸기, 코트 추가(8면까지), 접속 수단 재발급. 재발급하면 이전 PIN 은 즉시 무효가 되고
// 연결된 운영자·부심이 끊긴다(K12 — 코트 단위). 전광판 링크는 고를 때만 바꾸며, 그때는 전광판도 끊긴다(K17).
import { courtLinks } from '/shared/admin-view.js';
import { button, el } from './dom.js';
import { issueSheet } from './admin-sheet.js';
import { call, field, input, openForm } from './admin-ui.js';

const MAX_COURTS = 8;
const enc = encodeURIComponent;

function renameForm(ctx, court) {
  const name = input({ value: court.name, maxlength: '20', required: '' });
  openForm({
    title: `${court.name} 이름 바꾸기`, fields: [field('코트 이름', name, '전광판·부심 화면 머리의 이름도 바뀝니다.')],
    async onSubmit() { await call('PUT', `/api/admin/courts/${enc(court.id)}`, { name: name.value.trim() }); ctx.reload(); },
  });
}

function addForm(ctx) {
  const name = input({ value: `${ctx.detail.courts.length + 1}코트`, maxlength: '20', required: '' });
  openForm({
    title: '코트 추가', fields: [field('코트 이름', name)], submitLabel: '추가',
    async onSubmit() {
      const { court } = await call('POST', `/api/admin/tournaments/${enc(ctx.id)}/courts`, { name: name.value.trim() });
      ctx.show(issueSheet({ tournamentName: ctx.detail.tournament.name, courts: [court], onClose: ctx.reload }));
    },
  });
}

function reissueForm(ctx, court) {
  const board = el('input', { attrs: { type: 'checkbox' } });
  openForm({
    title: `${court.name} 접속 수단 재발급`,
    fields: [
      el('p', { text: '운영자·부심 PIN 을 새로 만듭니다. 이전 PIN 은 바로 쓸 수 없고, 연결된 운영자·부심 기기는 끊깁니다(새 PIN 으로 다시 들어옵니다).' }),
      el('label', { className: 'check', text: ' 전광판 링크도 바꾸기(링크가 새어 나갔을 때 — 전광판도 끊기고 새 링크로 다시 열어야 합니다)' }, [board]),
    ],
    submitLabel: '재발급', danger: true,
    async onSubmit() {
      const { court: issued, kicked } = await call('POST', `/api/admin/courts/${enc(court.id)}/reissue`, { boardKey: board.checked });
      ctx.show(issueSheet({
        tournamentName: ctx.detail.tournament.name, courts: [issued], onClose: ctx.reload,
        warning: kicked ? '' : '연결된 기기를 끊지 못했습니다. 이전 PIN 으로 붙어 있는 기기가 남았을 수 있으니 한 번 더 재발급하십시오.',
      }));
    },
  });
}

function courtRow(ctx, court) {
  const links = courtLinks(location.origin, court);
  return el('tr', {}, [
    el('td', { className: 'num', text: String(court.position) }),
    el('td', { text: court.name }),
    el('td', { className: 'num code', text: court.code }),
    el('td', {}, [el('a', { text: '부심', attrs: { href: links.judge, target: '_blank', rel: 'noopener' } }), ' · ',
      el('a', { text: '운영자', attrs: { href: links.operator, target: '_blank', rel: 'noopener' } })]),
    el('td', { className: 'actions' }, [
      button('이름 바꾸기', () => renameForm(ctx, court), { ariaLabel: `${court.name} 이름 바꾸기`, disabled: ctx.closed }),
      button('재발급…', () => reissueForm(ctx, court), { ariaLabel: `${court.name} 재발급`, disabled: ctx.closed }),
    ]),
  ]);
}

/** @param {{ detail: { courts: object[] }, closed: boolean }} ctx */
export async function courtsTab(ctx) {
  const { courts } = ctx.detail;
  const head = el('tr', {}, ['번호', '이름', '코드', '주소', ''].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('div', {}, [
    el('p', { className: 'hint', text: 'PIN 과 전광판 링크는 만들 때와 재발급할 때만 보입니다(서버에는 해시만 둡니다). 잃어버렸으면 재발급하십시오.' }),
    el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, courts.map((c) => courtRow(ctx, c)))]),
    el('div', { className: 'row' }, [button('코트 추가', () => addForm(ctx), { disabled: ctx.closed || courts.length >= MAX_COURTS })]),
  ]);
}
