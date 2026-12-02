// 경기 탭(PRD F-03, F-04) — 코트별 경기 목록, 한 건 추가·고치기·지우기, 시작 전 경기의 순서 바꾸기, CSV 가져오기(admin-import.js).
// 선수 칸은 비워 둘 수 있다(앞 경기 승자가 정해지면 사람이 채운다 — Q8, 명단으로 짠 대진은 자동으로 채운다 — F-09 admin-draw.js).
// 시작한 경기는 고치거나 옮기지 못한다(서버가 409).
import { matchStatusLabel, moveItem, playerLabel } from '/shared/admin-view.js';
import { TEXT_MAX, inUse } from '/shared/match-list.js';
import { button, el } from './dom.js';
import { bracketBoard } from './admin-bracket.js';
import { drawPanel } from './admin-draw.js';
import { groupedCourt } from './admin-groups.js';
import { importPanel } from './admin-import.js';
import { resultForm } from './admin-result.js';
import { listSwapper } from './admin-swap.js';
import { action, call, field, input, notify, openForm, openPanel, select, withFullName } from './admin-ui.js';

const enc = encodeURIComponent;
const NUMBER_MAX = 12;

/** 한 건 추가·고치기 공용 대화상자. match 가 없으면 추가. */
function matchForm(ctx, match = null) {
  const { courts, presets } = ctx.detail;
  const court = select(courts.map((c) => [c.id, c.name]), match?.courtId ?? courts[0]?.id, { 'aria-label': '코트' });
  // 고칠 때는 지금 프리셋이 골라져 있다(서버는 비워 보내면 그대로 둔다 — '기본으로 바꾸기'가 아니다)
  // 규칙 탭에서 [사용]을 켠 규칙만(C-151) — 고치는 경기가 이미 끈 규칙이면 그 규칙도 둔다
  const presetOptions = presets.filter((p) => inUse(p) || p.id === match?.presetId).map((p) => [p.id, p.name]);
  const defaultName = presets.find((p) => p.isDefault)?.name;
  const preset = select(match ? presetOptions : [['', defaultName ? `기본 규칙(${defaultName})` : '기본 규칙'], ...presetOptions], match?.presetId ?? '', { 'aria-label': '규칙' });
  const text = (key, max = TEXT_MAX) => input({ value: match?.[key] ?? '', maxlength: String(max) });
  const inputs = {
    number: text('number', NUMBER_MAX), division: text('division'),
    chungName: text('chungName'), chungTeam: text('chungTeam'), hongName: text('hongName'), hongTeam: text('hongTeam'),
  };
  openForm({
    title: match ? `제${match.number}경기 고치기` : '대진 추가',   // 단추 이름과 같게(2026-12-02 사용자 요청 "경기 추가 -> 대진 추가")
    fields: [
      field('코트', court, match ? '다른 코트로 옮기면 그 코트의 끝에 붙습니다.' : ''),
      field('경기 번호', inputs.number, match ? '비우면 지금 번호를 그대로 둡니다.' : '비우면 코트 번호 + 일련번호(1코트는 101, 102 …)'),
      field('부문(체급)', inputs.division),
      el('div', { className: 'pair-fields' }, [field('청 이름', inputs.chungName), field('청 소속', inputs.chungTeam), field('홍 이름', inputs.hongName), field('홍 소속', inputs.hongTeam)]),
      field('규칙', preset),
    ],
    submitLabel: match ? '저장' : '추가',
    async onSubmit() {
      const body = {
        courtId: court.value, ...Object.fromEntries(Object.entries(inputs).map(([k, n]) => [k, n.value.trim()])),
        ...(preset.value ? { presetId: preset.value } : {}),
      };
      if (match) await call('PUT', `/api/admin/matches/${enc(match.id)}`, body);
      else await call('POST', `/api/admin/tournaments/${enc(ctx.id)}/matches`, body);
      ctx.reload();
    },
  });
}

/**
 * 시작 전 경기를 한 칸 옮긴다 — 서버는 그 코트의 시작 전 경기를 빠짐없이 받아야 한다(K18).
 * 옮기는 동안 그 코트의 다른 단추를 잠근다(그리기 전의 순서로 두 번 옮겨 앞 이동을 덮어쓰지 않게).
 */
async function move(ctx, pressed, pendingIds, index, delta, courtId) {
  const section = pressed.closest('.court-matches');
  const others = [...(section?.querySelectorAll('button') ?? [])].filter((b) => !b.disabled);
  others.forEach((b) => { b.disabled = true; });
  try {
    await call('POST', `/api/admin/courts/${enc(courtId)}/order`, { matchIds: moveItem(pendingIds, index, delta) });
    await ctx.reload();
  } finally {
    others.forEach((b) => { b.disabled = false; });
  }
}

/**
 * 청·홍 칸 — '이름(소속)', 길면 이름만 '..'으로 줄이고 마우스를 올리면 전체(말풍선 — installNameTip). 비었으면 (미정).
 * 바꿀 수 있는 칸이면 이름 옆에 ⇄(admin-swap.js — 누르면 바꿀 선수 창).
 */
function playerCell(m, slot, swapper) {
  const { full, shown } = playerLabel(m[`${slot}Name`], m[`${slot}Team`]);
  const name = withFullName(el('span', { className: 'pname', text: shown || '(미정)' }), full, shown);
  return el('td', { className: `${slot}-cell` }, [name, ...(swapper.has(m, slot) ? [swapper.button(m, slot)] : [])]);
}

// 규칙 열은 두지 않는다(2026-12-02 사용자 요청 — 경기마다 규칙은 [고치기] 창에서 보고 바꾼다)
/** 목록 줄. grouped 면 '대진별' 모양 — 순번(코트 진행 순서)·회전 칸, 순서 바꾸기(↑↓)는 없다. */
function matchRow(ctx, m, { pendingIds, swapper, grouped = null }) {
  const i = pendingIds.indexOf(m.id);
  const pending = m.status === 'pending' && !ctx.closed;
  const tags = [m.manual ? '수기 입력' : '', m.extra ? '번외' : ''].filter(Boolean).join('·');
  const resultLabel = m.status === 'done' ? '결과 고치기' : '결과 입력';
  const lead = grouped
    ? [el('td', { className: 'num order', text: String(grouped.order) }), el('td', { className: 'num', text: m.number }), el('td', { className: 'round', text: grouped.round })]
    : [el('td', { className: 'num', text: m.number }), el('td', { text: m.division })];
  const moves = grouped ? [] : [
    action('↑', (btn) => move(ctx, btn, pendingIds, i, -1, m.courtId), { ariaLabel: `제${m.number}경기 앞으로`, disabled: !pending || i <= 0 }),
    action('↓', (btn) => move(ctx, btn, pendingIds, i, 1, m.courtId), { ariaLabel: `제${m.number}경기 뒤로`, disabled: !pending || i >= pendingIds.length - 1 }),
  ];
  return el('tr', { className: `match ${m.status}` }, [
    ...lead,
    playerCell(m, 'chung', swapper),
    playerCell(m, 'hong', swapper),
    el('td', {}, [el('span', { className: `pill ${m.status}`, text: matchStatusLabel(m.status) }), ...(tags ? [el('span', { className: 'tag', text: tags })] : [])]),
    el('td', { className: 'actions' }, [
      ...moves,
      button('고치기', () => matchForm(ctx, m), { ariaLabel: `제${m.number}경기 고치기`, disabled: !pending }),
      // 결과 고치기·수기 입력은 종료한 대회에서도 된다(K19 ② — 대회 종료 뒤 착오를 바로잡는다)
      button(resultLabel, () => resultForm(ctx, m), { ariaLabel: `제${m.number}경기 ${resultLabel}`, disabled: m.status === 'live' }),
      action('지우기', async () => {
        if (!window.confirm(`제${m.number}경기를 지울까요?`)) return false;
        await call('DELETE', `/api/admin/matches/${enc(m.id)}`);
        return true;
      }, { ariaLabel: `제${m.number}경기 지우기`, disabled: !pending, then: (done) => { if (done) { notify('경기를 지웠습니다.'); ctx.reload(); } } }),
    ]),
  ]);
}

function courtSection(ctx, court, matches, order, swapper) {
  const list = matches.filter((m) => m.courtId === court.id).sort((a, b) => a.position - b.position);
  const pendingIds = list.filter((m) => m.status === 'pending').map((m) => m.id);
  const head = el('tr', {}, ['번호', '부문', '청', '홍', '상태', '관리'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  const done = list.filter((m) => m.status === 'done').length;
  return el('section', { className: 'court-matches', attrs: { 'aria-label': `${court.name} 경기` } }, [
    el('h3', {}, [el('span', { text: court.name }), el('span', { className: 'count', text: `${list.length}경기 · 끝 ${done}` })]),
    ...(!list.length ? [el('p', { className: 'hint empty', text: '경기가 없습니다.' })]
      : order === 'group' ? groupedCourt(list, (m, grouped) => matchRow(ctx, m, { pendingIds, swapper, grouped }))
        : [el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, list.map((m) => matchRow(ctx, m, { pendingIds, swapper })))])]),
  ]);
}

const ORDER_KEY = 'tkd:matches-order';
const ORDERS = Object.freeze([['play', '진행 순서'], ['group', '대진별']]);
const savedOrder = () => { try { return sessionStorage.getItem(ORDER_KEY) === 'group' ? 'group' : 'play'; } catch { return 'play'; } };
const saveOrder = (o) => { try { sessionStorage.setItem(ORDER_KEY, o); } catch { /* 이번 화면만 */ } };

/** 목록 차례 [진행 순서 | 대진별](2026-12-02 사용자 요청 — 대진별로 묶어 보기). */
function orderSwitch(current, choose) {
  return el('div', { className: 'segmented small', attrs: { role: 'group', 'aria-label': '목록 차례' } }, ORDERS.map(([key, label]) => {
    const b = button(label, () => choose(key));
    b.setAttribute('aria-pressed', String(key === current));
    return b;
  }));
}

const VIEW_KEY = 'tkd:matches-view';
const VIEWS = Object.freeze([['list', '경기 순서'], ['bracket', '대진표']]);   // 탭 이름이 '대진'(2026-12-02) — 목록은 '경기 순서'
const savedView = () => { try { return sessionStorage.getItem(VIEW_KEY) === 'bracket' ? 'bracket' : 'list'; } catch { return 'list'; } };
const saveView = (view) => { try { sessionStorage.setItem(VIEW_KEY, view); } catch { /* 저장이 막힌 브라우저 — 이번 화면만 */ } };

/** [목록 | 대진표] — 누른 쪽이 aria-pressed. 고른 보기는 탭 세션에 기억한다(다시 읽어도 같은 보기). */
function viewSwitch(current, choose) {
  return el('div', { className: 'segmented', attrs: { role: 'group', 'aria-label': '경기 보기' } }, VIEWS.map(([key, label]) => {
    const b = button(label, () => choose(key));
    b.setAttribute('aria-pressed', String(key === current));
    return b;
  }));
}

/** @param {{ detail: { courts: object[], presets: object[] }, id: string, closed: boolean }} ctx */
export async function matchesTab(ctx) {
  const { matches } = await call('GET', `/api/admin/tournaments/${enc(ctx.id)}/matches`);
  const root = el('div', { className: 'matches-tab' });
  const actions = { edit: (m) => matchForm(ctx, m), result: (m) => resultForm(ctx, m) };
  const swapper = listSwapper(ctx, matches);
  // [한번에 넣기]·[대진 생성] 창(2026-12-02 사용자 요청 — 대진 추가 오른쪽 단추, 팝업에서 처리). 내용은 이 탭을 그리는 동안 하나씩만
  // 만들어 두어, 창을 닫았다 다시 열어도 미리보기가 남는다. 넣으면 창을 닫고 탭을 다시 읽는다(새 탭 내용 = 새 창 내용).
  let closeOpen = () => {};
  const done = () => closeOpen();
  const panels = {};
  const openTool = (key, title, make) => {
    panels[key] ??= make();
    ({ close: closeOpen } = openPanel({ title, body: panels[key], className: `${key}-dialog` }));
  };
  const tools = [
    button('대진 추가', () => matchForm(ctx), { className: 'primary', disabled: ctx.closed }),
    button('한번에 넣기', () => openTool('import', '한번에 넣기', () => importPanel(ctx, done)), { disabled: ctx.closed }),
    button('대진 생성', () => openTool('draw', '대진 생성', () => drawPanel(ctx, matches, done)), { disabled: ctx.closed }),
  ];
  const show = (view, fromSwitch = false) => {
    saveView(view);
    const body = view === 'bracket'
      ? [bracketBoard(ctx, matches, actions)]
      : [el('div', { className: 'row order-row' }, [el('span', { className: 'hint', text: '목록 차례' }), orderSwitch(savedOrder(), (o) => { saveOrder(o); show(view); root.querySelector('.order-row [aria-pressed="true"]')?.focus(); })]),
        ...ctx.detail.courts.map((court) => courtSection(ctx, court, matches, savedOrder(), swapper))];
    root.replaceChildren(
      el('div', { className: 'row between matches-toolbar' }, [el('div', { className: 'row tools' }, tools), viewSwitch(view, (v) => show(v, true))]),
      ...body,
    );
    if (fromSwitch) root.querySelector('.segmented [aria-pressed="true"]')?.focus();   // 다시 그려도 누른 단추에 초점
  };
  show(savedView());
  return root;
}
