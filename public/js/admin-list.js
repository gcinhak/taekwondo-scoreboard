// 대회 목록과 대회 만들기(PRD F-01, F-05). 만든 직후에는 코트별 접속 정보(PIN·전광판 링크)를 이때만 보여 준다.
import { MAX_COURTS } from '/shared/admin-view.js';
import { kstDateTime } from '/shared/export.js';
import { button, el } from './dom.js';
import { issueSheet } from './admin-sheet.js';
import { call, errorText, field, input, openForm, select } from './admin-ui.js';

const DEFAULT_COURTS = 2;
const kstDate = (ms) => kstDateTime(ms).slice(0, 10);
const today = () => kstDate(Date.now());

/** 코트 수를 고르면 그만큼 이름 칸을 보인다(기본 'N코트'). */
function courtFields() {
  const names = el('div', { className: 'court-names' });
  const count = select(Array.from({ length: MAX_COURTS }, (_, i) => [String(i + 1), `${i + 1}면`]), String(DEFAULT_COURTS), { 'aria-label': '코트 수' });
  const draw = () => {
    const kept = [...names.querySelectorAll('input')].map((n) => n.value);
    names.replaceChildren(...Array.from({ length: Number(count.value) }, (_, i) => input({
      value: kept[i] ?? `${i + 1}코트`, maxlength: '20', 'aria-label': `${i + 1}번째 코트 이름`,
    })));
  };
  count.addEventListener('change', draw);
  draw();
  return { nodes: [field('코트 수', count), names], names: () => [...names.querySelectorAll('input')].map((n) => n.value.trim()) };
}

function createForm({ show, go }) {
  const name = input({ maxlength: '60', required: '' });
  const startsOn = input({ type: 'date', value: today(), required: '' });
  const endsOn = input({ type: 'date', value: today(), required: '' });
  const courts = courtFields();
  openForm({
    title: '새 대회',
    fields: [field('대회 이름', name), field('시작일', startsOn), field('마지막 날', endsOn, '기간은 31일까지. 마지막 날 + 30일에 자동으로 지워집니다.'), ...courts.nodes],
    submitLabel: '만들기',
    async onSubmit() {
      const created = await call('POST', '/api/admin/tournaments', {
        name: name.value.trim(), startsOn: startsOn.value, endsOn: endsOn.value, courts: courts.names(),
      });
      const { tournament } = created;
      show(issueSheet({ tournamentName: tournament.name, courts: created.courts, onClose: () => go(`#/t/${encodeURIComponent(tournament.id)}/courts`) }));
    },
  });
}

function row(t) {
  const link = el('a', { text: t.name, attrs: { href: `#/t/${encodeURIComponent(t.id)}` } });
  return el('tr', { className: t.closedAt ? 'closed' : '' }, [
    el('td', {}, [link]), el('td', { className: 'num', text: t.startsOn === t.endsOn ? t.startsOn : `${t.startsOn} ~ ${t.endsOn}` }),
    el('td', {}, [el('span', { className: `pill ${t.closedAt ? 'closed' : 'open'}`, text: t.closedAt ? '종료됨' : '진행 중' })]), el('td', { className: 'num', text: kstDate(t.deleteAfter) }),
  ]);
}

/** 대회 목록(시작일 늦은 것부터). */
export async function listView(ctx) {
  ctx.show(el('p', { className: 'loading', text: '불러오고 있습니다.' }));
  try {
    const { tournaments } = await call('GET', '/api/admin/tournaments');
    const head = el('tr', {}, ['대회', '기간', '상태', '자동 삭제일'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
    ctx.show(el('div', { className: 'wide' }, [
      el('div', { className: 'row between list-head' }, [el('h2', { text: '대회' }), button('새 대회', () => createForm(ctx), { className: 'primary' })]),
      tournaments.length
        ? el('div', { className: 'panel' }, [el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, tournaments.map(row))])])
        : el('p', { className: 'hint empty', text: '아직 대회가 없습니다. [새 대회]로 만드십시오.' }),
    ]));
  } catch (err) {
    ctx.show(el('div', { className: 'wide' }, [el('p', { className: 'error', text: errorText(err) }), button('다시 시도', () => listView(ctx))]));
  }
}
