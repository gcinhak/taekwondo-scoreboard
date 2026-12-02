// 경기 목록 가져오기(PRD F-03, K18, C-135) — 파일을 화면에서 행으로 바꾼다. 엑셀(.xlsx)은 첫 시트를 읽고(readXlsx), 그 밖은 CSV 로
// 읽는다(decodeCsv: UTF-8, 아니면 EUC-KR → parseCsv). 옛 엑셀(.xls)은 다시 저장하라고 알린다. 서버에 미리보기(dryRun)를 받아
// 오류 행(빈 칸, 없는 코트·프리셋, 번호 중복)을 보여 준 뒤, 오류가 없을 때만 넣는다. 서버는 파일 형식을 모르고 행만 받는다.
import { decodeCsv, parseCsv, toCsv } from '/shared/csv.js';
import { XLSX_ERRORS, fileKind, readXlsx } from '/shared/xlsx.js';
import { MATCH_COLUMNS, MAX_ROWS, ruleNames, templateRows } from '/shared/match-list.js';
import { button, el, replace } from './dom.js';
import { action, call, errorText, notify, saveBlob } from './admin-ui.js';

const MAX_FILE_BYTES = 1_048_576;   // 서버 한도와 같다(admin-matches.js MAX_IMPORT_BYTES)
const BOM = '﻿';                // 엑셀이 UTF-8 로 열게
export const ACCEPT = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 양식 파일 내려받기 — 머리글과 '#' 안내 줄(지금 쓸 수 있는 규칙·코트 이름). 안내 줄은 가져올 때 건너뛴다. */
const downloadTemplate = (detail) => saveBlob(new Blob([BOM + toCsv(templateRows(detail))], { type: 'text/csv;charset=utf-8' }), '경기목록-양식.csv');

/** 고른 파일 → 행. 엑셀(.xlsx 첫 시트)·CSV(UTF-8·EUC-KR). 명단으로 대진 짜기(admin-draw.js)도 쓴다. */
export async function readRows(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('파일이 너무 큽니다(1MB까지).');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = fileKind(bytes);
  if (kind === 'xls') throw new Error(XLSX_ERRORS.oldXls);
  if (kind === 'xlsx') return readXlsx(bytes);
  const text = decodeCsv(bytes);
  try {
    return parseCsv(text);
  } catch {
    throw new Error('CSV 를 읽지 못했습니다 — 따옴표가 닫히지 않은 칸이 있습니다.');
  }
}

function previewTable(ctx, matches) {
  const courtName = new Map(ctx.detail.courts.map((c) => [c.id, c.name]));
  const presetName = new Map(ctx.detail.presets.map((p) => [p.id, p.name]));
  const head = el('tr', {}, ['줄', '번호', '코트', '부문', '청', '홍', '규칙'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, matches.map((m) => el('tr', {}, [
    el('td', { className: 'num', text: String(m.line) }), el('td', { className: 'num', text: m.number }), el('td', { text: courtName.get(m.courtId) ?? '' }),
    el('td', { text: m.division }), el('td', { text: [m.chungName, m.chungTeam].filter(Boolean).join(' · ') }),
    el('td', { text: [m.hongName, m.hongTeam].filter(Boolean).join(' · ') }), el('td', { text: presetName.get(m.presetId) ?? '' }),
  ])))]);
}

/** 미리보기 — 오류가 하나라도 있으면 넣지 않는다(어느 행이 맞는지 시스템이 고르지 않는다). */
function preview(ctx, rows, result, done) {
  const errors = result.errors ?? [];
  const insert = action(`${result.matches.length}경기 넣기`, async () => call('POST', `/api/admin/tournaments/${encodeURIComponent(ctx.id)}/matches/import`, { rows, dryRun: false }), {
    className: 'primary', disabled: errors.length > 0 || result.matches.length === 0,
    then: (res) => { done(); notify(`${res.inserted}경기를 넣었습니다.`); ctx.reload(); },
  });
  return el('div', { className: 'import-preview' }, [
    errors.length
      ? el('div', { className: 'error-list', attrs: { role: 'alert' } }, [
        el('p', { className: 'error', text: `오류 ${errors.length}건 — 파일을 고쳐 다시 고르십시오.` }),
        el('ul', {}, errors.map((e) => el('li', { text: e.line ? `${e.line}번째 줄: ${e.message}` : e.message }))),
      ])
      : el('p', { text: `오류 없음 — ${result.matches.length}경기를 넣을 수 있습니다.` }),
    ...(result.matches.length ? [previewTable(ctx, result.matches)] : []),
    el('div', { className: 'row' }, [insert]),
  ]);
}

/**
 * [한번에 넣기] 창의 내용(2026-12-02 사용자 요청 — 대진 탭 단추로 여는 팝업). 넣고 나면 done(창 닫기)을 부른다.
 * @param {{ id: string, detail: object, reload: () => void }} ctx
 * @param {() => void} done
 */
export function importPanel(ctx, done) {
  const out = el('div', { attrs: { 'aria-live': 'polite' } });
  const file = el('input', { attrs: { type: 'file', accept: ACCEPT, 'aria-label': '경기 목록 파일 고르기' } });
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    replace(out, el('p', { className: 'loading', text: '읽고 있습니다.' }));
    try {
      const rows = await readRows(chosen);
      const result = await call('POST', `/api/admin/tournaments/${encodeURIComponent(ctx.id)}/matches/import`, { rows, dryRun: true });
      replace(out, preview(ctx, rows, result, done));
    } catch (err) {
      replace(out, el('p', { className: 'error', attrs: { role: 'alert' }, text: errorText(err) }));
    }
  });
  return el('div', { className: 'import' }, [
    el('p', { className: 'hint', text: `엑셀(.xlsx — 첫 시트)이나 CSV 파일을 고릅니다. 받은 양식을 엑셀로 열어 채운 뒤 엑셀 통합 문서로 저장해도 됩니다. 칸 순서: ${MATCH_COLUMNS.join(', ')}. 첫 줄이 '경기 번호'로 시작하면 머리글로 봅니다. 코트만 꼭 채우고(이름이나 번호), 경기 번호·규칙은 비우면 자동입니다. ${MAX_ROWS}줄까지.` }),
    el('p', { className: 'hint', text: `규칙 칸에 쓸 수 있는 이름: ${ruleNames(ctx.detail.presets).join(' · ')}(비우면 기본 규칙). 받은 양식에도 적혀 있습니다 — '#'으로 시작하는 안내 줄은 읽지 않으니 지우지 않아도 됩니다.` }),
    el('div', { className: 'row' }, [file, button('양식 받기', () => downloadTemplate(ctx.detail))]),
    out,
  ]);
}
