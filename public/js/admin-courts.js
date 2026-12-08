// 코트 탭(PRD F-01) — 이름 바꾸기, 코트 추가(8면까지). 안내지 인쇄와 PIN 재발급은 접속 탭(admin-access.js — K25)이 맡는다.
import { MAX_COURTS } from '/shared/admin-view.js';
import { button, el } from './dom.js';
import { actionCell, call, field, input, notify, openForm } from './admin-ui.js';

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
      notify(`${court.name}을(를) 더했습니다. 접속 안내지는 접속 탭에서 인쇄합니다.`);
      await ctx.reload();
    },
  });
}

function courtRow(ctx, court) {
  return el('tr', {}, [
    el('td', { className: 'num', text: String(court.position) }),
    el('td', { text: court.name }),
    el('td', { className: 'num code', text: court.code }),
    actionCell([
      button('이름 바꾸기', () => renameForm(ctx, court), { ariaLabel: `${court.name} 이름 바꾸기`, disabled: ctx.closed }),
    ]),
  ]);
}

/** @param {{ detail: { courts: object[] }, closed: boolean }} ctx */
export async function courtsTab(ctx) {
  const { courts } = ctx.detail;
  const head = el('tr', {}, ['번호', '이름', '코드', '관리'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('div', {}, [
    el('p', { className: 'hint', text: '코트 코드는 부심·기록원이 들어올 때 씁니다. 주소·PIN 이 적힌 접속 안내지는 접속 탭에서 인쇄합니다.' }),
    el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, courts.map((c) => courtRow(ctx, c)))]),
    el('div', { className: 'row' }, [button('코트 추가', () => addForm(ctx), { disabled: ctx.closed || courts.length >= MAX_COURTS })]),
  ]);
}
