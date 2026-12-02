// 대회 탭(PRD F-72, F-73, §4.3, K19 ②③) — 결과·이벤트 내보내기, 대회 종료 처리(되돌리지 않음, 전광판까지 끊음),
// 삭제(두 번 확인 + 대회 이름 — 서버도 이름을 다시 확인한다). 지우지 않아도 마지막 날 + 30일에 자동으로 지워진다(D14).
import { playerLabel } from '/shared/admin-view.js';
import { podium, podiumRows } from '/shared/bracket-view.js';
import { toCsv } from '/shared/csv.js';
import { kstDateTime } from '/shared/export.js';
import { button, el } from './dom.js';
import { action, call, download, field, input, notify, openForm, saveBlob } from './admin-ui.js';

const enc = encodeURIComponent;

function closeForm(ctx) {
  openForm({
    title: '대회 종료 처리',
    fields: [el('p', { text: '모든 코트의 기록원·부심·전광판 연결을 끊고, PIN 과 전광판 링크로 더는 들어올 수 없게 합니다. 되돌릴 수 없습니다. 결과 내보내기와 결과 고치기는 계속 됩니다.' })],
    submitLabel: '종료 처리', danger: true,
    async onSubmit() {
      const { kicked } = await call('POST', `/api/admin/tournaments/${enc(ctx.id)}/close`);
      notify(kicked ? '대회를 종료 처리했습니다.' : '종료 처리했지만 일부 코트의 기기를 끊지 못했습니다. 그 코트를 재발급하면 끊깁니다.', kicked ? 'ok' : 'bad');
      ctx.reload();
    },
  });
}

/** 삭제 — 첫 번째 확인(내보내기 여부 + 대회 이름), 두 번째 확인(마지막 물음). */
function deleteForm(ctx) {
  const { name } = ctx.detail.tournament;
  const exported = el('input', { attrs: { type: 'checkbox' } });
  const typed = input({ 'aria-label': '대회 이름 확인' });
  openForm({
    title: '대회 삭제',
    fields: [
      el('p', { text: '대회의 경기 목록·결과·경기 기록·코트·규칙을 모두 지웁니다. 되돌릴 수 없습니다.' }),
      el('label', { className: 'check', text: ' 결과와 경기 기록을 내보내 두었습니다' }, [exported]),
      field(`지우려면 대회 이름을 그대로 적으십시오 — ${name}`, typed),
    ],
    submitLabel: '지우기', danger: true,
    async onSubmit() {
      if (!exported.checked) return '먼저 결과와 경기 기록을 내보내 두십시오(이 탭의 내보내기).';
      if (typed.value.trim() !== name) return '대회 이름이 맞지 않습니다.';
      if (!window.confirm(`정말 지웁니까? 되돌릴 수 없습니다 — ${name}`)) return '지우지 않았습니다.';
      await call('DELETE', `/api/admin/tournaments/${enc(ctx.id)}`, { confirmName: typed.value.trim() });
      notify(`대회를 지웠습니다 — ${name}`);
      ctx.go('#/');
      return undefined;
    },
  });
}

/** 내보내기 단추 — fetch 로 받아 오류면 알린다(오류 응답을 CSV 파일로 저장하지 않게). */
const exportButton = (path, filename, text) => action(text, () => download(path, filename), { then: () => notify(`${filename} 를 받았습니다.`) });

const BOM = '\uFEFF';   // 엑셀이 UTF-8 로 열게

/**
 * 시상 순위(C-158 — 2026-12-02 걸어 보기 개선: 순위가 대진별 묶음을 하나씩 펼쳐야 보였다) — 명단으로 짠 대진마다 1~4위, 끝나지 않은 대진은 진행.
 * [순위 CSV 받기]는 끝난 대진의 순위(한 줄에 한 사람). 대회 중에도 대진이 끝나는 대로 쓴다(시상).
 */
function podiumSection(matches) {
  const brackets = podium(matches);
  const finished = brackets.filter((b) => b.ranks).length;
  const save = button('순위 CSV 받기', () => {
    saveBlob(new Blob([BOM + toCsv(podiumRows(matches))], { type: 'text/csv;charset=utf-8' }), '시상순위.csv');
    notify('시상순위.csv 를 받았습니다.');
  }, { disabled: finished === 0 });
  const row = (b) => el('tr', {}, [
    el('td', { text: b.title }), el('td', { className: 'num', text: `${b.done}/${b.total}` }),
    el('td', { className: 'ranks' }, b.ranks
      ? b.ranks.map((r) => el('span', { className: `rank r${r.rank}` }, [el('strong', { text: `${r.rank}위` }), ` ${playerLabel(r.name, r.team).full}`]))
      : [el('span', { className: 'hint', text: '진행 중' })]),
  ]);
  return el('section', { className: 'podium', attrs: { 'aria-label': '시상 순위' } }, [
    el('h3', { text: '시상 순위' }),
    el('p', { className: 'hint', text: `대진이 끝나면 1~4위가 나옵니다(3·4위전을 빼면 준결승 패자 둘이 공동 3위). 명단으로 짠 대진만 — 한 건씩·파일로 넣은 경기는 순위를 매기지 않습니다. 끝난 대진 ${finished} / ${brackets.length}.` }),
    ...(brackets.length ? [el('table', { className: 'list' }, [
      el('thead', {}, [el('tr', {}, ['대진', '진행', '순위'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })))]),
      el('tbody', {}, brackets.map(row)),
    ])] : []),
    el('div', { className: 'row' }, [save]),
  ]);
}

/** @param {{ id: string, detail: { tournament: object }, closed: boolean }} ctx */
export async function manageTab(ctx) {
  const { tournament } = ctx.detail;
  const base = `/api/admin/tournaments/${enc(ctx.id)}/export`;
  const { matches } = await call('GET', `/api/admin/tournaments/${enc(ctx.id)}/matches`);
  return el('div', { className: 'manage' }, [
    podiumSection(matches),
    el('section', { attrs: { 'aria-label': '내보내기' } }, [
      el('h3', { text: '내보내기' }),
      el('p', { className: 'hint', text: '엑셀에서 바로 열립니다. 결과에는 WT 결과 코드, 경기 기록에는 득점·감점·정정 코드가 함께 적힙니다.' }),
      el('div', { className: 'row' }, [
        exportButton(`${base}/results.csv`, '경기결과.csv', '결과 CSV(경기 한 줄)'), exportButton(`${base}/events.csv`, '경기기록.csv', '경기 기록 CSV(대회 전체)'),
      ]),
    ]),
    el('section', { className: 'danger-zone', attrs: { 'aria-label': '대회 종료' } }, [
      el('h3', { text: '대회 종료' }),
      ...(tournament.closedAt
        ? [el('p', { text: `${kstDateTime(tournament.closedAt).slice(0, 16)}에 종료 처리했습니다.` })]
        : [el('p', { className: 'hint', text: '모든 경기를 마치면 종료 처리합니다. PIN·QR 로 더는 들어올 수 없습니다.' }), button('대회 종료 처리', () => closeForm(ctx), { className: 'danger' })]),
    ]),
    el('section', { className: 'danger-zone', attrs: { 'aria-label': '삭제' } }, [
      el('h3', { text: '삭제' }),
      el('p', { className: 'hint', text: `지우지 않아도 ${kstDateTime(tournament.deleteAfter).slice(0, 10)}에 자동으로 지워집니다.` }),
      button('대회 삭제', () => deleteForm(ctx), { className: 'danger' }),
    ]),
  ]);
}
