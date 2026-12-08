// 규칙 탭(PRD F-02 '프리셋', §5.6, D17 — 화면 이름은 '규칙') — 공식 규칙(WT 2026-06 기본, KTA 2026)은 고치지도 지우지도 않고(K17),
// [규칙 만들기]로 공식 규칙의 값을 가져오거나 처음부터 부문별 규칙을 만든다. 직접 만든 규칙은 표의 [복사해 만들기]로 다시 복사한다.
// 경기가 시작되면 그 경기의 값은 고정된다(규칙을 고쳐도 진행 중·끝난 경기는 바뀌지 않는다). 경기가 쓰는 규칙은 지우지 못한다.
// 규칙마다 [사용]을 켜고 끄고(끈 규칙은 대진 추가·한번에 넣기 양식·대진 생성·기록원 화면에서 고를 수 없다 — C-151), [기본으로]로 이 대회의
// 기본 규칙을 바꾼다(규칙 칸을 비운 경기가 쓴다 — C-150). 옛 기본을 쓰는 시작 전 경기가 있으면 함께 바꿀지 묻는다(2026-12-02 사용자 결정).
// 편집 창은 이름 아래에 칸을 묶음(경기 시간 · 승패와 감점 · 기술별 점수 · 부심 판정)으로 나누고 단위를 입력칸 오른쪽에 붙인다.
// 고칠 칸은 칸마다 표시하고(aria-invalid) 첫 칸으로 가며, 원래 값과 달라진 칸에는 '바뀜'을 붙인다. 만들기 단추와 오류 문구는 창 아래에 붙어 있다.
import {
  PRESET_FIELDS, PRESET_GROUPS, changedPaths, checkRuleForm, fieldValue, ruleStarts, rulesSummary, serverErrorPaths,
} from '/shared/admin-view.js';
import { button, el } from './dom.js';
import { action, actionCell, call, errorText, input, notify, openForm } from './admin-ui.js';
import { weightGroup } from './admin-weight-field.js';

const enc = encodeURIComponent;
const NAME_FIELD = PRESET_FIELDS.find((f) => f.path === 'name');
const INTRO = Object.freeze({
  copy: "이름을 정하고 바꿀 값만 고치십시오. 바꾼 칸에는 '바뀜'이 붙습니다.",
  blank: '모든 칸을 채우십시오. 칸마다 아래에 넣을 수 있는 범위가 있습니다. 점수차승을 비우면 쓰지 않습니다.',
  edit: "바꾼 칸에는 '바뀜'이 붙습니다. 이미 시작한 경기의 값은 바뀌지 않습니다.",
});

const fieldId = (path) => `rule-${path.replace('.', '-')}`;
const changedMark = () => el('span', { className: 'changed-mark', text: '바뀜', attrs: { 'aria-hidden': 'true' } });
const hintLine = (f, id) => el('p', { className: 'hint', text: f.hint, attrs: { id: `${id}-hint` } });

/** 숫자·이름 칸 — 이름표, 단위가 붙은 입력칸('바뀜'은 칸 안 오른쪽), 범위 한 줄(입력칸의 설명으로 읽힌다). */
function inputField(f, rules) {
  const id = fieldId(f.path);
  const attrs = f.kind === 'text' ? { maxlength: '40', ...(f.placeholder ? { placeholder: f.placeholder } : {}) } : { inputmode: 'decimal' };
  const node = input({ ...attrs, id, value: fieldValue(rules, f), 'data-path': f.path, 'aria-describedby': `${id}-hint` });
  return el('div', { className: `rule-field kind-${f.kind}`, attrs: { 'data-field': f.path } }, [
    el('label', { text: f.label, attrs: { for: id } }),
    el('div', { className: 'with-unit' }, [node, changedMark(), ...(f.unit ? [el('span', { className: 'unit', text: f.unit, attrs: { 'aria-hidden': 'true' } })] : [])]),
    hintLine(f, id),
  ]);
}

/** 체크칸 — 상자와 글을 입력칸 높이의 한 칸으로(이름표 줄은 비워 옆 칸의 입력칸과 줄을 맞춘다), 아래에 켜면 무엇이 달라지는지. */
function checkField(f, rules) {
  const id = fieldId(f.path);
  const box = el('input', { attrs: { type: 'checkbox', id, 'data-path': f.path, 'aria-describedby': `${id}-hint` } });
  box.checked = fieldValue(rules, f);
  return el('div', { className: 'rule-field kind-bool', attrs: { 'data-field': f.path } }, [
    el('span', { className: 'field-spacer', attrs: { 'aria-hidden': 'true' } }),
    el('label', { className: 'check-box', attrs: { for: id } }, [box, el('span', { text: f.label }), changedMark()]),
    hintLine(f, id),
  ]);
}

const control = (f, rules) => (f.kind === 'bool' ? checkField(f, rules) : inputField(f, rules));

/** 묶음 하나 — 이름(무엇을 정하는지), 칸들, 필요하면 펼쳐 보는 뜻풀이. */
function groupBox(group, rules) {
  const note = group.note ? [' ', el('span', { className: 'legend-note', text: group.note })] : [];
  const help = group.help
    ? [el('details', { className: 'group-help' }, [el('summary', { text: '이 값들의 뜻' }), el('ul', {}, group.help.map((line) => el('li', { text: line })))])]
    : [];
  return el('fieldset', { className: `rule-group group-${group.key}` }, [
    el('legend', {}, [group.label, ...note]),
    el('div', { className: 'rule-grid' }, group.fields.map((f) => control(f, rules))),
    ...help,
  ]);
}

const readValues = (box) => Object.fromEntries([...box.querySelectorAll('[data-path]')]
  .map((n) => [n.dataset.path, n.type === 'checkbox' ? n.checked : n.value]));
const cellOf = (node) => node.closest('.rule-field');

/** 고칠 칸 표시 — 칸마다 빨간 테두리와 범위 글(aria-invalid). 첫 칸으로 초점을 옮겨 창 가운데에 보이게 한다. */
function markInvalid(box, paths) {
  for (const node of box.querySelectorAll('[data-path]')) {
    const bad = paths.includes(node.dataset.path);
    cellOf(node).classList.toggle('invalid', bad);
    if (bad) node.setAttribute('aria-invalid', 'true');
    else node.removeAttribute('aria-invalid');
  }
  const first = box.querySelector('[aria-invalid="true"]');
  if (!first) return;
  first.focus({ preventScroll: true });
  first.scrollIntoView({ block: 'center' });
}

/** 원래 값과 달라진 칸에 '바뀜'. */
function markChanged(box, base) {
  const changed = changedPaths(base, readValues(box));
  for (const node of box.querySelectorAll('[data-path]')) cellOf(node).classList.toggle('changed', changed.includes(node.dataset.path));
}

/**
 * 만들기·고치기 공용 대화상자. 보내기 전에 화면에서 먼저 검사한다(서버도 다시 검사한다).
 * compare — 바뀐 칸 표시(처음부터 만들 때는 견줄 값이 없어 끈다), pickName — 열 때 이름 글자를 골라 둔다(복사본 이름을 바로 고쳐 쓰게).
 */
function presetForm(ctx, { title, base, submitLabel, send, intro, compare = true, pickName = false }) {
  const weight = weightGroup(base);   // 체급(C-153) — 남·여 상한 목록, 공식 체급표 불러오기
  const box = el('div', { className: 'rule-form' }, [inputField(NAME_FIELD, base), ...PRESET_GROUPS.map((g) => groupBox(g, base)), weight.node]);
  const dialog = openForm({
    title, submitLabel, className: 'rule-dialog',
    fields: [el('p', { className: 'hint intro', text: intro }), box],
    async onSubmit() {
      const result = checkRuleForm(base, readValues(box));
      markInvalid(box, result.ok ? [] : result.paths);
      if (!result.ok) return result.message;
      const classes = weight.read();   // 다른 칸을 다 고친 뒤 체급 — 초점과 문구가 같은 칸을 가리키게
      if (classes.message) return classes.message;
      try {
        await send({ ...result.value, weightClasses: classes.value });
      } catch (err) {
        markInvalid(box, serverErrorPaths(err));   // 같은 이름(409) 등 서버에서만 걸리는 것 — 문구는 openForm 이 보인다
        throw err;
      }
      ctx.reload();
      return undefined;
    },
  });
  const footError = dialog.querySelector('.dialog-foot .error');
  box.addEventListener('input', (e) => {
    const node = e.target.closest('[data-path]');
    if (node) {   // 고치는 칸은 바로 표시를 풀고, 표시한 칸을 다 고치면 아래 문구도 지운다
      cellOf(node).classList.remove('invalid');
      node.removeAttribute('aria-invalid');
    }
    if (!box.querySelector('.rule-field.invalid')) footError.textContent = '';
    if (compare) markChanged(box, base);
  });
  if (pickName) {
    const name = dialog.querySelector('[data-path="name"]');
    name.focus();
    name.select();
  }
}

const createRules = (ctx) => (rules) => call('POST', `/api/admin/tournaments/${enc(ctx.id)}/presets`, rules);

const copyForm = (ctx, preset) => presetForm(ctx, {
  title: `'${preset.name}' 복사해 만들기`, base: { ...preset.rules, name: `${preset.name} 복사본` }, submitLabel: '만들기',
  intro: INTRO.copy, pickName: true, send: createRules(ctx),
});

const editForm = (ctx, preset) => presetForm(ctx, {
  title: `'${preset.name}' 고치기`, base: preset.rules, submitLabel: '저장', intro: INTRO.edit,
  send: (rules) => call('PUT', `/api/admin/presets/${enc(preset.id)}`, rules),
});

/** 고른 출발점으로 편집 창을 연다 — 공식 규칙이면 그 값이 채워져 있고, 처음부터면 모든 칸이 비어 있다. */
function openStart(ctx, start) {
  const blank = !start.from;
  presetForm(ctx, {
    title: blank ? '처음부터 규칙 만들기' : `${start.from} 값으로 규칙 만들기`, base: start.base, submitLabel: '만들기',
    intro: blank ? INTRO.blank : INTRO.copy, compare: !blank, pickName: !blank, send: createRules(ctx),
  });
}

/** 고를 것 한 칸 — 제목, 주요 값 꼬리표(기본 공식 규칙과 다른 값은 강조), 처음부터는 한 줄 설명. 단추 이름은 제목만, 꼬리표는 설명으로 읽힌다. */
function startChoice(start, checked) {
  const id = `rule-start-${start.key}`;
  const radio = el('input', { attrs: { type: 'radio', name: 'rule-start', value: start.key, 'aria-labelledby': `${id}-title`, 'aria-describedby': `${id}-desc` } });
  radio.checked = checked;
  const facts = start.facts.map((f) => el('span', { className: f.differs ? 'rule-fact differs' : 'rule-fact' }, [
    f.text, ...(f.differs ? [el('span', { className: 'sr-only', text: ` (${start.diffFrom} 값과 다름)` })] : []),
  ]));
  const note = start.facts.some((f) => f.differs)
    ? [el('span', { className: 'hint diff-note', text: `강조한 값이 ${start.diffFrom} 값과 다릅니다.`, attrs: { 'aria-hidden': 'true' } })]
    : [];
  const desc = facts.length ? [el('span', { className: 'rule-facts' }, facts), ...note] : [el('span', { className: 'hint', text: start.summary })];
  return el('label', { className: 'choice' }, [radio, el('span', { className: 'choice-text' }, [
    el('strong', { text: start.label, attrs: { id: `${id}-title` } }),
    el('span', { className: 'choice-desc', attrs: { id: `${id}-desc` } }, desc),
  ])]);
}

/** [규칙 만들기] — 공식 규칙의 값을 가져올지, 처음부터 만들지 고른다(F-02). 고른 뒤 이 창을 닫고 편집 창을 연다. */
function startForm(ctx) {
  const starts = ruleStarts(ctx.detail.presets);
  const choices = starts.map((s, i) => startChoice(s, i === 0));
  openForm({
    title: '규칙 만들기', submitLabel: '다음', className: 'rule-start',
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

/** 기본 규칙을 바꾼다 — moveMatches 면 옛 기본을 쓰는 시작 전 경기도 함께. */
async function putDefault(ctx, preset, moveMatches) {
  const { moved } = await call('PUT', `/api/admin/presets/${enc(preset.id)}/default`, { moveMatches });
  notify(`기본 규칙을 '${preset.name}'(으)로 바꿨습니다.${moved ? ` 시작 전 경기 ${moved}개도 바꿨습니다.` : ''}`);
  await ctx.reload();
}

/** 옛 기본을 쓰는 시작 전 경기를 함께 바꿀지 묻는 창 — [함께 바꾸기] [새 경기부터] [취소]. */
function askMove(ctx, preset, current, count) {
  const dialog = el('dialog', { className: 'admin-dialog', attrs: { 'aria-label': '기본 규칙 바꾸기' } });
  const close = () => dialog.close();
  const error = el('p', { className: 'error', attrs: { role: 'alert' } });
  const choose = (moveMatches) => async () => {
    dialog.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await putDefault(ctx, preset, moveMatches);
      close();
    } catch (err) {
      error.textContent = errorText(err);
      dialog.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  };
  dialog.append(
    el('h2', { text: '기본 규칙 바꾸기' }),
    el('p', { text: `시작 전 경기 ${count}개가 지금 기본 규칙(${current.name})을 씁니다. 이 경기들도 '${preset.name}'(으)로 바꿀까요?` }),
    el('p', { className: 'hint', text: '시작했거나 끝난 경기, 다른 규칙을 고른 경기는 그대로입니다. [새 경기부터]를 고르면 이미 넣은 경기는 그대로 두고, 앞으로 규칙 칸을 비워 넣는 경기만 새 기본 규칙을 씁니다.' }),
    error,
    el('div', { className: 'row dialog-actions' }, [
      button('취소', close),
      button('새 경기부터', choose(false)),
      button('함께 바꾸기', choose(true), { className: 'primary' }),
    ]),
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** [기본으로] — 옛 기본을 쓰는 시작 전 경기가 있으면 묻고, 없으면 바로 바꾼다. */
async function makeDefault(ctx, preset) {
  const current = ctx.detail.presets.find((p) => p.isDefault);
  const { matches } = await call('GET', `/api/admin/tournaments/${enc(ctx.id)}/matches`);
  const count = current ? matches.filter((m) => m.status === 'pending' && m.presetId === current.id).length : 0;
  if (count === 0) return putDefault(ctx, preset, false);
  return askMove(ctx, preset, current, count);
}

/** [사용] 켜고 끄기 — 기본 규칙은 늘 사용(끌 수 없음). */
function useToggle(ctx, preset) {
  const on = preset.isDefault || preset.inUse !== false;
  const node = action(on ? '사용' : '사용 안 함', async () => {
    await call('PUT', `/api/admin/presets/${enc(preset.id)}/use`, { inUse: !on });
    return !on;
  }, {
    className: `use-toggle${on ? ' on' : ''}`, ariaLabel: `${preset.name} 사용`, disabled: preset.isDefault || ctx.closed,
    then: (now) => {
      notify(now ? `'${preset.name}'을(를) 씁니다.` : `'${preset.name}'을(를) 쓰지 않습니다 — 대진 추가·양식·대진 생성에서 고를 수 없습니다.`);
      ctx.reload().catch(() => notify('바꿨지만 화면을 다시 읽지 못했습니다. 새로 고침해 확인하십시오.', 'bad'));
    },
  });
  node.setAttribute('aria-pressed', String(on));
  if (preset.isDefault) node.title = '기본 규칙은 늘 사용합니다';
  return node;
}

/** [기본으로] 자리 — 기본 규칙 줄은 단추 대신 '지금 기본'(C-170 — 이 열에서 한 줄만 '지금 기본'이라 어느 것이 기본인지 바로 보인다). */
const defaultControl = (ctx, preset) => (preset.isDefault
  ? el('span', { className: 'default-mark', text: '지금 기본' })
  : action('기본으로', () => makeDefault(ctx, preset), { ariaLabel: `${preset.name} 기본으로`, disabled: ctx.closed }));

function presetRow(ctx, preset) {
  const own = !preset.builtin && !ctx.closed;
  const unused = !preset.isDefault && preset.inUse === false;
  return el('tr', { className: [preset.isDefault ? 'is-default' : '', unused ? 'unused' : ''].filter(Boolean).join(' ') }, [
    el('td', {}, [
      el('strong', { text: preset.name }),
      ...(preset.builtin ? [el('span', { className: 'tag', text: '공식' })] : []),
      ...(preset.isDefault ? [el('span', { className: 'tag default-badge', text: '기본' })] : []),
    ]),
    el('td', { className: 'hint', text: rulesSummary(preset.rules) }),
    el('td', {}, [useToggle(ctx, preset)]),
    actionCell([
      defaultControl(ctx, preset),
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

/** 표 위 띠 — 이 대회의 기본 규칙 이름(C-170 — 2026-12-03 사용자 요청 "기본으로 설정된 것이 무엇인지 더 명확하게"). */
function defaultBand(presets) {
  const current = presets.find((p) => p.isDefault);
  return el('p', { className: 'default-rule' }, [
    el('span', { className: 'label', text: '기본 규칙' }),
    el('strong', { text: current?.name ?? '(없음)' }),
    el('span', { className: 'hint', text: '규칙 칸을 비운 경기(대진 추가·한번에 넣기·대진 생성)가 이 규칙을 씁니다. 바꾸려면 다른 규칙의 [기본으로]를 누르십시오.' }),
  ]);
}

/** @param {{ detail: { presets: object[] }, closed: boolean }} ctx */
export async function presetsTab(ctx) {
  const head = el('tr', {}, ['규칙', '주요 값', '사용', '관리'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('div', {}, [
    el('div', { className: 'row between tab-head' }, [
      el('p', { className: 'hint', text: '공식 규칙(WT·KTA)은 고칠 수 없습니다. 부문별 규칙(예: 중등부 1분 30초)은 [규칙 만들기]로 만드십시오. 이미 시작한 경기의 값은 바뀌지 않습니다. [사용]을 끈 규칙은 대진 추가·한번에 넣기 양식·대진 생성에서 고를 수 없습니다.' }),
      button('규칙 만들기', () => startForm(ctx), { className: 'primary', disabled: ctx.closed }),
    ]),
    defaultBand(ctx.detail.presets),
    el('table', { className: 'list preset-list' }, [el('thead', {}, [head]), el('tbody', {}, ctx.detail.presets.map((p) => presetRow(ctx, p)))]),
  ]);
}
