// 규칙 탭(PRD F-02 '프리셋', §5.6, D17 — 화면 이름은 '규칙') — 공식 규칙(WT 2026-06 기본, KTA 2026)은 고치지도 지우지도 않고(K17), 복사해 부문별 값을 만든다.
// 경기가 시작되면 그 경기의 값은 고정된다(프리셋을 고쳐도 진행 중·끝난 경기는 바뀌지 않는다). 경기가 쓰는 프리셋은 지우지 못한다.
import { PRESET_FIELDS, fieldValue, rulesFromForm } from '/shared/admin-view.js';
import { validatePreset } from '/shared/preset.js';
import { button, el } from './dom.js';
import { action, call, field, input, notify, openForm } from './admin-ui.js';

const enc = encodeURIComponent;
const LABEL_OF = Object.freeze({ ...Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, f.label])), points: '기술별 점수' });
const seconds = (ms) => `${ms / 1000}초`;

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

/** 만들기(복사)·고치기 공용 대화상자. 보내기 전에 화면에서 먼저 검사한다(서버도 다시 검사한다). */
function presetForm(ctx, { title, base, submitLabel, send }) {
  const box = el('div', { className: 'preset-fields' }, PRESET_FIELDS.map((f) => control(f, base)));
  openForm({
    title, fields: [box], submitLabel,
    async onSubmit() {
      const rules = rulesFromForm(base, readValues(box));
      const checked = validatePreset(rules);
      if (!checked.ok) return Object.entries(checked.errors).map(([k, msg]) => `${LABEL_OF[k] ?? k}: ${msg}`).join(' ');
      await send(checked.value);
      ctx.reload();
      return undefined;
    },
  });
}

const copyForm = (ctx, preset) => presetForm(ctx, {
  title: `'${preset.name}' 복사해 만들기`, base: { ...preset.rules, name: `${preset.name} 복사본` }, submitLabel: '만들기',
  send: (rules) => call('POST', `/api/admin/tournaments/${enc(ctx.id)}/presets`, rules),
});

const editForm = (ctx, preset) => presetForm(ctx, {
  title: `'${preset.name}' 고치기`, base: preset.rules, submitLabel: '저장',
  send: (rules) => call('PUT', `/api/admin/presets/${enc(preset.id)}`, rules),
});

function summary(r) {
  return [`라운드 ${seconds(r.roundMs)}`, `휴식 ${seconds(r.restMs)}`, r.pointGap === null ? '점수차승 없음' : `점수차승 ${r.pointGap}점`,
    `감점 한도 ${r.penaltyLimit}`, `부심 ${r.judges}명·인정 ${r.quorum}명`, r.passiveTwoPoints ? '마지막 10초 소극 감점 2점' : '마지막 10초 소극 감점 2점 없음'].join(' · ');
}

function presetRow(ctx, preset) {
  const tags = [preset.builtin ? '공식' : '', preset.isDefault ? '기본' : ''].filter(Boolean).join('·');
  const own = !preset.builtin && !ctx.closed;
  return el('tr', {}, [
    el('td', {}, [el('strong', { text: preset.name }), ...(tags ? [el('span', { className: 'tag', text: tags })] : [])]),
    el('td', { className: 'hint', text: summary(preset.rules) }),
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
    el('p', { className: 'hint', text: '공식 규칙(WT·KTA)은 고칠 수 없습니다. 부문별 값(예: 중등부 1분 30초)은 [복사해 만들기]로 만드십시오. 이미 시작한 경기의 값은 바뀌지 않습니다.' }),
    el('table', { className: 'list' }, [el('thead', {}, [head]), el('tbody', {}, ctx.detail.presets.map((p) => presetRow(ctx, p)))]),
  ]);
}
