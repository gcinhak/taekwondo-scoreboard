// 규칙 탭(PRD F-02 '프리셋', §5.6, D17 — 화면 이름은 '규칙') — 공식 규칙(WT 2026-06 기본, KTA 2026)은 고치지도 지우지도 않고(K17),
// [규칙 만들기]로 공식 규칙의 값을 가져오거나 처음부터 부문별 규칙을 만든다. 직접 만든 규칙은 표의 [복사해 만들기]로 다시 복사한다.
// 경기가 시작되면 그 경기의 값은 고정된다(규칙을 고쳐도 진행 중·끝난 경기는 바뀌지 않는다). 경기가 쓰는 규칙은 지우지 못한다.
import { PRESET_FIELDS, emptyFields, fieldValue, ruleStarts, rulesFromForm, rulesSummary } from '/shared/admin-view.js';
import { validatePreset } from '/shared/preset.js';
import { button, el } from './dom.js';
import { action, call, field, input, notify, openForm } from './admin-ui.js';

const enc = encodeURIComponent;
const LABEL_OF = Object.freeze({ ...Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, f.label])), points: '기술별 점수' });

/** 칸 하나 — 체크칸이거나 글자칸. */
function control(f, rules) {
  if (f.kind === 'bool') {
    const box = el('input', { attrs: { type: 'checkbox', 'data-path': f.path } });
    box.checked = fieldValue(rules, f);
    return el('label', { className: 'check', text: ` ${f.label}` }, [box]);
  }
  const attrs = f.kind === 'text' ? { maxlength: '40' } : { inputmode: 'decimal' };
  const node = input({ ...attrs, value: fieldValue(rules, f), 'data-path': f.path });
  return field(f.unit ? `${f.label} (${f.unit})` : f.label, node, f.hint);
}

const readValues = (form) => Object.fromEntries([...form.querySelectorAll('[data-path]')]
  .map((n) => [n.dataset.path, n.type === 'checkbox' ? n.checked : n.value]));

/** 만들기·고치기 공용 대화상자. 보내기 전에 화면에서 먼저 검사한다(서버도 다시 검사한다). */
function presetForm(ctx, { title, base, submitLabel, send, intro }) {
  const box = el('div', { className: 'preset-fields' }, PRESET_FIELDS.map((f) => control(f, base)));
  openForm({
    title, fields: [...(intro ? [el('p', { className: 'hint', text: intro })] : []), box], submitLabel,
    async onSubmit() {
      const values = readValues(box);
      const empty = emptyFields(values);   // 빈 칸이 있으면 범위 오류보다 먼저 어느 칸인지 알린다(처음부터 만들 때)
      if (empty.length) return `빈 칸을 채우십시오: ${empty.join(', ')}`;
      const rules = rulesFromForm(base, values);
      const checked = validatePreset(rules);
      if (!checked.ok) return Object.entries(checked.errors).map(([k, msg]) => `${LABEL_OF[k] ?? k}: ${msg}`).join(' ');
      await send(checked.value);
      ctx.reload();
      return undefined;
    },
  });
}

const createRules = (ctx) => (rules) => call('POST', `/api/admin/tournaments/${enc(ctx.id)}/presets`, rules);

const copyForm = (ctx, preset) => presetForm(ctx, {
  title: `'${preset.name}' 복사해 만들기`, base: { ...preset.rules, name: `${preset.name} 복사본` }, submitLabel: '만들기', send: createRules(ctx),
});

const editForm = (ctx, preset) => presetForm(ctx, {
  title: `'${preset.name}' 고치기`, base: preset.rules, submitLabel: '저장',
  send: (rules) => call('PUT', `/api/admin/presets/${enc(preset.id)}`, rules),
});

/** 고른 출발점으로 편집 창을 연다 — 공식 규칙이면 그 값이 채워져 있고, 처음부터면 모든 칸이 비어 있다. */
function openStart(ctx, start) {
  const blank = !start.from;
  presetForm(ctx, {
    title: blank ? '처음부터 규칙 만들기' : `${start.from} 값으로 규칙 만들기`, base: start.base, submitLabel: '만들기',
    intro: blank ? '모든 칸을 채우십시오. 칸마다 아래에 넣을 수 있는 범위가 있습니다. 점수차승을 비우면 쓰지 않습니다.' : '바꿀 값만 고치고 이름을 정하십시오.',
    send: createRules(ctx),
  });
}

/** [규칙 만들기] — 공식 규칙의 값을 가져올지, 처음부터 만들지 고른다(F-02). 고른 뒤 이 창을 닫고 편집 창을 연다. */
function startForm(ctx) {
  const starts = ruleStarts(ctx.detail.presets);
  const choices = starts.map((s, i) => {
    const radio = el('input', { attrs: { type: 'radio', name: 'rule-start', value: s.key } });
    radio.checked = i === 0;
    return el('label', { className: 'choice' }, [radio, el('span', { className: 'choice-text' }, [
      el('strong', { text: s.label }), el('span', { className: 'hint', text: s.summary }),
    ])]);
  });
  openForm({
    title: '규칙 만들기', submitLabel: '다음',
    fields: [
      el('p', { className: 'hint', text: '공식 규칙의 값을 가져와 고치거나, 처음부터 모든 값을 정합니다.' }),
      el('div', { className: 'choices', attrs: { role: 'radiogroup', 'aria-label': '시작할 값' } }, choices),
    ],
    async onSubmit() {
      const key = choices.map((c) => c.querySelector('input')).find((r) => r.checked)?.value;
      const start = starts.find((s) => s.key === key);
      if (!start) return '하나를 고르십시오.';
      setTimeout(() => openStart(ctx, start), 0);   // 이 창이 닫힌 뒤에 연다(초점이 뒤로 빠지지 않게)
      return undefined;
    },
  });
}

function presetRow(ctx, preset) {
  const tags = [preset.builtin ? '공식' : '', preset.isDefault ? '기본' : ''].filter(Boolean).join('·');
  const own = !preset.builtin && !ctx.closed;
  return el('tr', {}, [
    el('td', {}, [el('strong', { text: preset.name }), ...(tags ? [el('span', { className: 'tag', text: tags })] : [])]),
    el('td', { className: 'hint', text: rulesSummary(preset.rules) }),
    el('td', { className: 'actions' }, [
      button('복사해 만들기', () => copyForm(ctx, preset), { ariaLabel: `${preset.name} 복사해 만들기`, disabled: ctx.closed }),
      button('고치기', () => editForm(ctx, preset), { ariaLabel: `${preset.name} 고치기`, disabled: !own }),
      action('지우기', async () => {
        if (!window.confirm(`이 규칙을 지울까요? — ${preset.name}`)) return false;
        await call('DELETE', `/api/admin/presets/${enc(preset.id)}`);
        return true;
      }, { ariaLabel: `${preset.name} 지우기`, disabled: !own, then: (done) => { if (done) { notify('규칙을 지웠습니다.'); ctx.reload(); } } }),
    ]),
  ]);
}

/** @param {{ detail: { presets: object[] }, closed: boolean }} ctx */
export async function presetsTab(ctx) {
  const head = el('tr', {}, ['규칙', '주요 값', '관리'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('div', {}, [
    el('div', { className: 'row between tab-head' }, [
      el('p', { className: 'hint', text: '공식 규칙(WT·KTA)은 고칠 수 없습니다. 부문별 규칙(예: 중등부 1분 30초)은 [규칙 만들기]로 만드십시오. 이미 시작한 경기의 값은 바뀌지 않습니다.' }),
      button('규칙 만들기', () => startForm(ctx), { className: 'primary', disabled: ctx.closed }),
    ]),
    el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, ctx.detail.presets.map((p) => presetRow(ctx, p)))]),
  ]);
}
