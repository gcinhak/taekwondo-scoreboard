// 명단으로 대진 짜기(PRD F-09, C-136~C-142 — 2026-12-02 사용자 요청). 대진 탭의 [대진 생성] 단추로 여는 창의 내용.
// 명단 파일(엑셀·CSV)을 화면에서 읽어(parseRoster) 체급·대진·코트를 짜고(makeDraw), 미리보기에서 체급 수·[다시 섞기]·두 선수 자리 바꾸기·
// 체급의 코트 바꾸기를 한 뒤 [넣기](다음 경기 연결과 함께 — 승자 자동 진출) 또는 경기 목록 양식(CSV·엑셀)으로 내려받는다.
// 내려받은 파일을 '한번에 넣기'로 올리면 연결이 없어 자동 진출이 되지 않는다 — 화면과 파일(부문 끝 '청 = 101 승자')에 알린다.
// 개인전·단체전(명단의 '팀' 칸, 2~5명)을 각각 켜고 끄고, 3·4위전을 넣을지 고르며, 단체전 경기 규칙을 고른다(C-141, C-142).
// 개인전 대진 방식은 체급별 토너먼트 또는 몸무게 순 4명 조 토너먼트(C-143).
// 3·4위전·단체전 규칙을 바꿀 때는 다시 섞지 않는다(손으로 바꾼 자리를 지킨다). 개인전·단체전·체급 수를 바꾸면 새로 짠다.
import {
  FORMATS, ROSTER_COLUMNS, arrange, drawRows, feedsOf, makeDraw, moveClass, numberDraw, parseRoster, rosterBook, setTeamPreset, swapSeats,
} from '/shared/bracket.js';
import { toCsv } from '/shared/csv.js';
import { TEXT_MAX, inUse } from '/shared/match-list.js';
import { ruleFacts } from '/shared/admin-view.js';
import { writeBook, writeXlsx } from '/shared/xlsx-write.js';
import { button, el, replace } from './dom.js';
import { ACCEPT, readRows } from './admin-import.js';
import { action, call, errorText, notify, saveBlob, select } from './admin-ui.js';

const BOM = '﻿';
const CLASSES_DEFAULT = 4;
const CLASSES_MAX = 8;
const CSV_TYPE = 'text/csv;charset=utf-8';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NO_AUTO = "내려받은 파일을 '한번에 넣기'로 올리면 승자 자동 진출은 되지 않습니다 — 빈 칸은 부문 끝의 '청 = 101 승자' 안내를 보고 사람이 채웁니다. 자동 진출은 [넣기]로 넣은 대진만 됩니다.";

/** 명단 엑셀 양식(C-155) — 고른 개인전 규칙의 체급표로 체급 칸 드롭다운(2026-12-02 사용자 요청: 몸무게 대신 규칙의 체급을 골라 넣기). */
const rosterTemplate = (preset) => saveBlob(new Blob([writeBook(rosterBook(preset))], { type: XLSX_TYPE }), '선수명단-양식.xlsx');
// 체급 수 칸은 남·여 둘 다 체급표가 있을 때만 잠근다(한쪽만 있으면 없는 쪽은 몸무게 순 균등 — 그 수를 고칠 수 있게)
const hasTable = (preset) => Boolean(preset?.rules?.weightClasses?.male?.length && preset?.rules?.weightClasses?.female?.length);

/** 서버로 보낼 경기 — 화면에서만 쓰는 칸(round·klass)은 뺀다. */
const toSend = (m) => ({
  key: m.key, courtId: m.courtId, division: m.division, chungName: m.chungName, chungTeam: m.chungTeam, hongName: m.hongName, hongTeam: m.hongTeam,
  next: m.next, loserNext: m.loserNext, presetId: m.presetId ?? null,
});

const errorList = (errors) => el('div', { className: 'error-list', attrs: { role: 'alert' } }, [
  el('p', { className: 'error', text: `명단 오류 ${errors.length}건 — 파일을 고쳐 다시 고르십시오.` }),
  el('ul', {}, errors.map((e) => el('li', { text: e.line ? `${e.line}번째 줄: ${e.message}` : e.message }))),
]);

/** 1회전 자리 — 선수 이름 단추를 차례로 두 번 누르면 맞바꾼다. */
function seatList(state, classIndex, pick) {
  const klass = state.draw.classes[classIndex];
  const seatButton = (player, pair, side) => {
    const picked = state.picked?.klass === classIndex && state.picked.pair === pair && state.picked.side === side;
    const label = player.members ? `${player.name} (${player.members.length}명)` : [player.name, player.team].filter(Boolean).join(' · ');
    const node = button(label, () => pick({ klass: classIndex, pair, side }), { className: 'seat' });
    if (player.members) node.title = player.members.join(' · ');
    node.setAttribute('aria-pressed', String(picked));
    node.dataset.seat = `${classIndex}-${pair}-${side}`;   // 다시 그린 뒤 초점을 같은 자리로
    return node;
  };
  return el('ol', { className: 'seats', attrs: { 'aria-label': `${klass.label} 1회전 자리` } }, klass.slots.map((pair, i) => el('li', {}, [
    seatButton(pair[0], i, 0),
    ...(pair.length === 2 ? [el('span', { className: 'vs', text: 'vs' }), seatButton(pair[1], i, 1)] : [el('span', { className: 'bye', text: '부전승' })]),
  ])));
}

/** 체급 대진표 — 회전마다 한 줄, 경기마다 번호·청·홍(빈 칸은 어느 경기의 승자·패자가 오는지). */
function bracketView(matches, numbers, feeds) {
  const rounds = [...new Set(matches.map((m) => m.round))];
  const side = (m, slot, label) => {
    const name = m[`${slot}Name`];
    const feed = (feeds.get(m.key) ?? []).find((f) => f.slot === slot);
    return el('span', { className: `${slot}${name ? '' : ' waiting'}`, text: `${label} ${name || (feed ? `${feed.number} ${feed.who}` : '')}` });
  };
  return el('div', { className: 'bracket' }, rounds.map((round) => el('div', { className: 'round' }, [
    el('h5', { text: round }),
    ...matches.filter((m) => m.round === round).map((m) => el('div', { className: 'bout' }, [
      el('span', { className: 'num', text: numbers.get(m.key) }), side(m, 'chung', '청'), side(m, 'hong', '홍'),
    ])),
  ])));
}

function classCard(ctx, state, i, numbers, feeds, handlers) {
  const klass = state.draw.classes[i];
  const matches = state.draw.matches.filter((m) => m.klass === i);
  const court = select(ctx.detail.courts.map((c) => [c.id, c.name]), klass.courtId, { 'aria-label': `${klass.label} 코트` });
  court.addEventListener('change', () => handlers.move(i, court.value));
  return el('section', { className: 'draw-class', attrs: { 'aria-label': klass.label } }, [
    el('div', { className: 'row between' }, [
      el('h4', {}, [el('span', { text: klass.label }), el('span', { className: 'count', text: `${klass.players.length}${klass.kind === 'team' ? '팀' : '명'} · ${matches.length}경기` })]),
      court,
    ]),
    seatList(state, i, handlers.pick),
    bracketView(matches, numbers, feeds),
  ]);
}

/**
 * 개인전에서 빠진 선수(C-156 — 2026-12-02 걸어 보기 개선) — 체급표에 없는 체급·한 명뿐인 체급의 선수와, 체급을 고쳐 넣은 선수.
 * 체급을 고르면 그 체급에서 함께 겨룬다(통합체급). '빼기'로 되돌린다. 고르면 대진을 새로 짠다.
 */
function excludedList(state, handlers) {
  const out = state.draw.excluded ?? [];
  const moved = Object.entries(state.overrideInfo ?? {}).filter(([line]) => !out.some((x) => String(x.line) === line)).map(([, x]) => x);
  // 고쳐 넣었는데도 그 체급이 한 명뿐이면 빠진 쪽에 남는다 — 고른 체급을 그대로 보여 '빼기'로 되돌릴 수 있게(리뷰 반영)
  const rows = [...out.map((x) => ({ ...x, value: state.overrides?.[x.line] ?? '' })), ...moved.map((x) => ({ ...x, value: state.overrides[x.line] }))].sort((a, b) => a.line - b.line);
  if (!rows.length) return [];
  const outLines = new Set(out.map((x) => x.line));
  return [el('section', { className: 'excluded', attrs: { 'aria-label': '개인전에서 빠진 선수' } }, [
    el('h4', { text: `개인전에서 빠진 선수 ${out.length}명${moved.length ? ` · 체급을 고쳐 넣은 선수 ${moved.length}명` : ''}` }),
    el('p', { className: 'hint', text: '체급을 고르면 그 체급에서 함께 겨룹니다 — 한 명뿐인 체급은 옆 체급과 합칩니다(통합체급, WT 6.1.1·KTA 제6조). 그대로 두면 대진에 들어가지 않습니다. 고르면 대진을 새로 짭니다.' }),
    el('ul', {}, rows.map((x) => {
      const why = x.reason === 'single' ? `${x.division} ${x.label} 한 명뿐` : `체급 '${x.label}'이 ${x.sex} 체급표에 없음`;
      const pick = select([['', '빼기'], ...x.choices.map((c) => [c, `${c}에 넣기`])], x.value, { 'aria-label': `${x.line}번째 줄 ${x.name} 체급`, 'data-opt': `excluded-${x.line}` });
      pick.addEventListener('change', () => handlers.override(x.line, pick.value, x));
      const stillOut = Boolean(x.value) && outLines.has(x.line);   // 고쳐 넣은 체급도 한 명뿐
      const status = x.value ? `${x.value}에 넣음${stillOut ? ' — 그 체급도 한 명뿐이라 아직 빠져 있습니다' : ''}` : why;
      return el('li', {}, [el('span', { text: `${x.line}번째 줄 ${x.name} — ${status}` }), pick]);
    })),
  ])];
}

/** 어느 규칙의 체급표로 나눴는지(리뷰 반영 — 기본 규칙에 체급표가 생겨 옛 몸무게 명단도 그 표로 나뉜다). */
function classSource(preset) {
  if (!preset) return '';
  const fact = ruleFacts(preset.rules).at(-1);
  return fact === '체급표 없음'
    ? `개인전 규칙 '${preset.name}'에 체급표가 없어 몸무게 순으로 인원이 고른 체급(부문마다 체급 수)으로 나눴습니다.`
    : `개인전 규칙 '${preset.name}'의 체급표(${fact.replace(/^체급 /, '')})로 나눴습니다 — 명단의 체급, 비었으면 몸무게로 정한 체급.`;
}

function summary(ctx, draw, format) {
  const counts = ctx.detail.courts.map((c) => `${c.name} ${draw.matches.filter((m) => m.courtId === c.id).length}경기`).join(' · ');
  const of = (kind) => draw.classes.filter((k) => k.kind === kind);
  const players = of('individual').reduce((n, k) => n + k.players.length, 0);
  const teams = of('team').reduce((n, k) => n + k.players.length, 0);
  const parts = [
    ...(of('individual').length ? [`개인전 ${players}명 · ${format === FORMATS.group4 ? '조' : '체급'} ${of('individual').length}개`] : []),
    ...(of('team').length ? [`단체전 ${teams}팀 · 부문 ${of('team').length}개`] : []),
  ];
  return el('p', { className: 'draw-summary', text: `${parts.join(' · ') || '경기 없음'} · 모두 ${draw.matches.length}경기 — ${counts}` });
}

const checkbox = (label, checked, onChange, disabled = false) => {
  const box = el('input', { attrs: { type: 'checkbox', 'data-opt': label } });
  box.checked = checked;
  box.disabled = disabled;
  box.addEventListener('change', () => onChange(box.checked));
  return el('label', { className: 'inline check' }, [box, label]);
};

/** 개인전·단체전·3·4위전·체급 수·단체전 규칙. */
function options(ctx, state, handlers) {
  const count = el('input', { attrs: { type: 'number', min: '1', max: String(CLASSES_MAX), value: String(state.classes), 'aria-label': '부문마다 체급 수', 'data-opt': 'classes' } });
  count.addEventListener('change', () => handlers.reclass(Number(count.value)));
  // 4명 조는 체급 수를 쓰지 않는다. 규칙에 체급표가 있으면 체급표대로 나눈다(C-154) — 체급 수는 체급표 없는 규칙에서만
  count.disabled = !state.individual || state.format === FORMATS.group4 || hasTable(ctx.detail.presets.find((p) => p.id === state.presetId));
  const format = select([[FORMATS.weight, '체급별 토너먼트'], [FORMATS.group4, '4명 조 토너먼트']], state.format, { 'aria-label': '대진 방식', 'data-opt': 'format' });
  format.addEventListener('change', () => handlers.events({ format: format.value }));
  format.disabled = !state.individual;
  const rule = select(ctx.detail.presets.filter(inUse).map((p) => [p.id, p.name]), state.teamPresetId, { 'aria-label': '단체전 규칙', 'data-opt': 'rule' });
  rule.addEventListener('change', () => handlers.teamPreset(rule.value));
  rule.disabled = !state.team;
  return el('div', { className: 'draw-options' }, [
    el('div', { className: 'row' }, [
      checkbox('개인전', state.individual, (on) => handlers.events({ individual: on })),
      checkbox(state.hasTeams ? '단체전' : '단체전(명단에 팀 없음)', state.team, (on) => handlers.events({ team: on }), !state.hasTeams),
      checkbox('3·4위전 넣기', state.thirdPlace, handlers.thirdPlace),
    ]),
    el('div', { className: 'row' }, [
      el('label', { className: 'inline', text: '대진 방식' }, [format]),
      el('label', { className: 'inline', text: '부문마다 체급 수' }, [count]),
      el('label', { className: 'inline', text: '단체전 규칙' }, [rule]),
      button('다시 섞기', handlers.shuffle),
    ]),
  ]);
}

function preview(ctx, state, handlers) {
  const { courts } = ctx.detail;
  const tooLong = state.draw.matches.some((m) => m.division.length > TEXT_MAX);   // 서버가 넣을 때 거절한다 — 미리 알린다
  const numbers = numberDraw(state.draw.matches, courts, ctx.usedNumbers);
  const feeds = feedsOf(state.draw.matches, numbers);
  const rows = () => drawRows(state.draw, courts, ctx.usedNumbers, ctx.detail.presets);
  const insert = action(`${state.draw.matches.length}경기 넣기`, () => call('POST', `/api/admin/tournaments/${encodeURIComponent(ctx.id)}/matches/draw`, { matches: state.draw.matches.map(toSend) }), {
    className: 'primary', disabled: state.draw.matches.length === 0 || tooLong,
    then: handlers.inserted,
  });
  return el('div', { className: 'draw-preview' }, [
    el('p', { className: 'hint', text: `고른 명단: ${state.fileName}` }),
    options(ctx, state, handlers),
    summary(ctx, state.draw, state.format),
    el('p', { className: 'hint draw-rule', text: classSource(ctx.detail.presets.find((p) => p.id === state.presetId)) }),
    ...(state.draw.warnings.length ? [el('ul', { className: 'warnings' }, state.draw.warnings.map((w) => el('li', { text: w })))] : []),
    ...excludedList(state, handlers),
    ...(Object.keys(ctx.courtLoad).length ? [el('p', { className: 'hint draw-load', text: `이미 넣은 경기(끝나지 않은 것): ${ctx.detail.courts.map((c) => `${c.name} ${ctx.courtLoad[c.id] ?? 0}`).join(' · ')} — 새 대진은 덜 찬 코트부터 나눕니다.` })] : []),
    ...(tooLong ? [el('p', { className: 'error', attrs: { role: 'alert' }, text: `부문 이름(학년·성별·체급·회전)이 ${TEXT_MAX}자를 넘는 경기가 있어 넣을 수 없습니다 — 명단의 학년 칸을 짧게 고쳐 다시 고르십시오.` })] : []),
    el('p', { className: 'hint', text: '체급별 토너먼트는 부문(학년 × 성별)마다 명단의 체급(비었으면 몸무게로 정한 체급)마다 대진 하나입니다. 4명 조 토너먼트는 체급 안에서 4명씩 한 조(남으면 3명 조, 몸무게가 모두 있으면 몸무게 순)이고 조마다 1~4위가 나옵니다. 선수(팀) 이름을 차례로 두 번 누르면 두 자리를 맞바꿉니다(같은 체급 안, 부전승 자리와도). 코트를 바꾸면 그 체급의 경기가 모두 옮겨 갑니다. 3·4위전을 빼면 준결승 패자는 공동 3위입니다(3·4위전을 넣고 빼도 코트 배정은 그대로).' }),
    ...state.draw.classes.map((_, i) => classCard(ctx, state, i, numbers, feeds, handlers)),
    el('p', { className: 'hint', text: NO_AUTO }),
    el('div', { className: 'row' }, [
      insert,
      button('CSV 로 받기', () => saveBlob(new Blob([BOM + toCsv(rows())], { type: CSV_TYPE }), '대진-경기목록.csv')),
      button('엑셀로 받기', () => saveBlob(new Blob([writeXlsx(rows())], { type: XLSX_TYPE }), '대진-경기목록.xlsx')),
    ]),
  ]);
}

/**
 * @param {{ id: string, detail: { courts: {id:string, name:string, position:number}[] }, reload: () => void }} ctx
 * @param {{ number: string }[]} existing 이 대회의 경기(번호가 겹치지 않게)
 * @param {() => void} done 넣은 뒤 부른다(창 닫기)
 */
export function drawPanel(ctx, existing, done) {
  // 코트마다 이미 있는 경기(끝나지 않은 것) 수 — 대진 생성을 여러 번 해도 코트가 고르게(C-157)
  const courtLoad = existing.filter((m) => m.status !== 'done' && m.courtId)
    .reduce((acc, m) => ({ ...acc, [m.courtId]: (acc[m.courtId] ?? 0) + 1 }), {});
  const view = { ...ctx, usedNumbers: existing.map((m) => m.number), courtLoad };
  const { courts } = ctx.detail;
  const out = el('div', { attrs: { 'aria-live': 'polite' } });
  let state = null;
  const defaultRule = ctx.detail.presets.find((p) => p.isDefault)?.id ?? ctx.detail.presets[0]?.id ?? null;
  const presetOf = (id) => ctx.detail.presets.find((p) => p.id === id) ?? null;
  const drawOf = (s) => makeDraw(s.players, {
    classes: s.classes, format: s.format, courts, thirdPlace: s.thirdPlace, events: { individual: s.individual, team: s.team }, teamPresetId: s.teamPresetId,
    rules: presetOf(s.presetId)?.rules ?? null, presetId: s.presetId, overrides: s.overrides, courtLoad,
  });
  const redraw = (changes) => { const next = { ...state, ...changes, picked: null }; show({ ...next, draw: drawOf(next) }); };
  const show = (next, focus = null) => {
    state = next;
    // 다시 그린 뒤 초점을 같은 자리(선수 단추)나 같은 선택 칸으로 — 화면 전체를 새로 만들어 초점이 사라지지 않게(옛 칸이 지워지기 전에 읽는다)
    const opt = document.activeElement?.dataset?.opt;
    replace(out, preview(view, state, handlers));
    if (focus) out.querySelector(`button.seat[data-seat="${focus.klass}-${focus.pair}-${focus.side}"]`)?.focus();
    else if (opt) out.querySelector(`[data-opt="${CSS.escape(opt)}"]`)?.focus();
  };
  const handlers = {
    shuffle: () => redraw({}),
    // 빠진 선수의 체급 고쳐 넣기(C-156) — 줄 번호 → 체급, ''면 되돌리기
    override: (line, label, info) => {
      const overrides = { ...state.overrides };
      const overrideInfo = { ...state.overrideInfo };
      if (label) { overrides[line] = label; overrideInfo[line] = info; } else { delete overrides[line]; delete overrideInfo[line]; }
      redraw({ overrides, overrideInfo });
    },
    events: (changes) => redraw(changes),
    thirdPlace: (on) => show({ ...state, thirdPlace: on, picked: null, draw: arrange({ ...state.draw, thirdPlace: on }, courts) }),
    teamPreset: (id) => show({ ...state, teamPresetId: id, draw: setTeamPreset(state.draw, id, courts) }),
    reclass: (n) => {
      const classes = Number.isInteger(n) ? Math.min(CLASSES_MAX, Math.max(1, n)) : CLASSES_DEFAULT;
      if (classes === state.classes) return show(state);   // 같은 값이면 다시 섞지 않는다(칸을 떠날 때 change 가 또 온다)
      return redraw({ classes });
    },
    move: (i, courtId) => show({ ...state, picked: null, draw: moveClass(state.draw, i, courtId, courts) }),
    pick: (seat) => {
      const { picked } = state;
      if (!picked || picked.klass !== seat.klass) return show({ ...state, picked: seat }, seat);
      if (picked.pair === seat.pair && picked.side === seat.side) return show({ ...state, picked: null }, seat);
      return show({ ...state, picked: null, draw: swapSeats(state.draw, seat.klass, picked, seat, courts) }, seat);
    },
    // 넣은 뒤에는 미리보기를 걷는다 — [넣기]가 남아 있으면 다시 눌러 같은 대진이 한 번 더 들어간다
    inserted: (res) => {
      state = null;
      file.value = '';
      replace(out, el('p', { text: `${res.inserted}경기를 넣었습니다. 코트별 목록에서 확인하십시오.` }));
      done();
      notify(`${res.inserted}경기를 넣었습니다. 경기가 끝나면 승자가 다음 경기 칸에 자동으로 들어갑니다.`);
      ctx.reload();
    },
  };
  const file = el('input', { attrs: { type: 'file', accept: ACCEPT, 'aria-label': '선수 명단 파일 고르기' } });
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    replace(out, el('p', { className: 'loading', text: '읽고 있습니다.' }));
    try {
      const { players, errors } = parseRoster(await readRows(chosen));
      file.value = '';   // 고친 같은 파일을 다시 골라도 change 가 오게
      if (errors.length) { replace(out, errorList(errors)); return; }
      if (players.length < 2) { replace(out, el('p', { className: 'error', attrs: { role: 'alert' }, text: '명단에 선수가 2명 이상 있어야 합니다.' })); return; }
      const hasTeams = players.some((p) => p.squad);
      state = {
        fileName: chosen.name, players, hasTeams, classes: CLASSES_DEFAULT, format: FORMATS.weight, individual: true, team: hasTeams, thirdPlace: true, teamPresetId: defaultRule,
        presetId: individualRule.value, overrides: {}, overrideInfo: {},
      };
      redraw({});
    } catch (err) {
      file.value = '';
      replace(out, el('p', { className: 'error', attrs: { role: 'alert' }, text: errorText(err) }));
    }
  });
  // 개인전 규칙(C-154·C-155) — 체급표·명단 양식·넣는 경기의 규칙. 기본은 대회 기본 규칙. 바꾸면 미리보기를 다시 짠다
  const individualRule = select(ctx.detail.presets.filter(inUse).map((p) => [p.id, p.name]), defaultRule ?? '', { 'aria-label': '개인전 규칙', 'data-opt': 'individual-rule' });
  individualRule.addEventListener('change', () => { if (state) redraw({ presetId: individualRule.value, overrides: {}, overrideInfo: {} }); });   // 체급표가 바뀌면 고쳐 넣은 체급도 처음으로
  return el('div', { className: 'draw' }, [
    el('p', { className: 'hint', text: `[명단 양식 받기]로 엑셀 양식을 받아 채운 뒤 고르십시오(CSV 도 됩니다). 양식의 체급 칸은 고른 개인전 규칙의 체급표에서 고르는 목록이고, 몸무게는 적지 않아도 됩니다. 칸: ${ROSTER_COLUMNS.join(', ')} — 이름·학년·성별과 체급(또는 몸무게)이 필요하고, 몸무게·소속·학번·팀은 비워도 됩니다(양식 머리글에 '(선택)'). 성별 칸이 비면 학번 끝자리(1 남·2 여)로 정합니다. 단체전(단체 겨루기 — 태그 방식으로 교대)은 '팀' 칸에 같은 팀 이름을 적은 선수끼리 한 팀(2~5명)이고, 팀이 있는 선수는 체급을 비워도 됩니다(개인전에서 빠짐).` }),
    el('div', { className: 'row' }, [
      el('label', { className: 'inline', text: '개인전 규칙' }, [individualRule]),
      el('span', { className: 'hint', text: '바꾸면 대진을 새로 짭니다(바꾼 자리도 처음으로).' }),
      button('명단 양식 받기', () => rosterTemplate(presetOf(individualRule.value))),
    ]),
    el('div', { className: 'row' }, [file]),
    out,
  ]);
}
