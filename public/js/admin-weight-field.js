// 규칙 편집 창의 '체급' 묶음(PRD F-02, C-153 — 2026-12-02 사용자 요청 "규칙에 체급을 설정하는 것을 추가한다", 결정: 규칙마다 남·여 표 하나).
// 남·여 체급 상한(kg)을 쉼표로 적고, '공식 체급표 불러오기'로 WT·KTA 공식 표(weight-classes.js)를 채운다. 적는 대로 체급 이름을 보인다.
// 명단의 체급 칸(대진 생성 — 명단 양식 드롭다운)이 이 표를 쓴다. admin-presets.js 의 presetForm 이 쓴다.
import { OFFICIAL_TABLES, checkWeightClasses, classLabels, formatLimits, parseLimits } from '/shared/weight-classes.js';
import { el } from './dom.js';
import { input, select } from './admin-ui.js';

const SIDES = Object.freeze([['male', '남자'], ['female', '여자']]);
const HINT = '가벼운 체급부터 상한 몸무게(kg)를 쉼표로 적습니다. 마지막 상한 위는 + 체급(78 → +78kg)입니다. 비우면 체급표 없음 — 대진 생성이 몸무게로 나눕니다.';

/** 적은 글 → 보일 체급 이름 줄. */
function preview(text) {
  const parsed = parseLimits(text);
  if (parsed.message) return parsed.message;
  return parsed.value.length ? classLabels(parsed.value).join(' · ') : '체급표 없음';
}

/**
 * @param {{ weightClasses?: { male: number[], female: number[] } }} base 고치기 전 규칙 값
 * @returns {{ node: HTMLElement, read: () => ({ value: { male: number[], female: number[] } } | { message: string }), refresh: () => void }}
 */
export function weightGroup(base) {
  const start = { male: base.weightClasses?.male ?? [], female: base.weightClasses?.female ?? [] };
  const cells = SIDES.map(([key, name]) => {
    const id = `rule-weight-${key}`;
    const node = input({ id, value: formatLimits(start[key]), 'data-weight': key, 'aria-describedby': `${id}-hint` });
    const shown = el('p', { className: 'hint weight-preview', text: preview(node.value), attrs: { id: `${id}-hint`, 'aria-live': 'polite' } });
    const cell = el('div', { className: 'rule-field kind-weight', attrs: { 'data-field': `weight-${key}` } }, [
      el('label', { text: `${name} 체급 상한(kg)`, attrs: { for: id } }),
      el('div', { className: 'with-unit' }, [node, el('span', { className: 'changed-mark', text: '바뀜', attrs: { 'aria-hidden': 'true' } })]),
      shown,
    ]);
    return { key, node, shown, cell };
  });
  const official = select([['', '고르십시오'], ...OFFICIAL_TABLES.map((t) => [t.key, t.name])], '', { 'aria-label': '공식 체급표 불러오기', id: 'rule-weight-official' });
  const source = el('p', { className: 'hint weight-source' });
  const refresh = () => {
    for (const c of cells) {
      c.shown.textContent = preview(c.node.value);
      const now = parseLimits(c.node.value);
      c.cell.classList.toggle('changed', Boolean(now.message) || formatLimits(now.value) !== formatLimits(start[c.key]));
    }
  };
  official.addEventListener('change', () => {
    const t = OFFICIAL_TABLES.find((x) => x.key === official.value);
    if (!t) return;
    for (const c of cells) {
      c.node.value = formatLimits(t[c.key]);
      c.cell.classList.remove('invalid');
      c.node.removeAttribute('aria-invalid');
    }
    source.textContent = `출처: ${t.source}`;
    refresh();
  });
  for (const c of cells) c.node.addEventListener('input', refresh);

  /** 두 칸 → 체급표. 틀리면 그 칸을 표시하고 문구. */
  const read = () => {
    const parsed = cells.map((c) => ({ c, r: parseLimits(c.node.value) }));
    const bad = parsed.find(({ r }) => r.message);
    const value = bad ? null : Object.fromEntries(parsed.map(({ c, r }) => [c.key, r.value]));
    const message = bad ? `체급: ${bad.r.message}` : checkWeightClasses(value);
    const wrong = bad ? bad.c : cells.find((c) => message?.startsWith(c.key === 'male' ? '남자' : '여자'));
    for (const c of cells) {
      c.cell.classList.toggle('invalid', c === wrong);
      if (c === wrong) c.node.setAttribute('aria-invalid', 'true');
      else c.node.removeAttribute('aria-invalid');
    }
    if (wrong) wrong.node.focus();
    return message ? { message } : { value };
  };

  const node = el('fieldset', { className: 'rule-group group-weight' }, [
    el('legend', {}, ['체급', ' ', el('span', { className: 'legend-note', text: '대진 생성의 명단 양식 — 체급 칸 목록' })]),
    el('div', { className: 'weight-official' }, [el('label', { text: '공식 체급표 불러오기', attrs: { for: 'rule-weight-official' } }), official]),
    source,
    el('div', { className: 'rule-grid weight-grid' }, cells.map((c) => c.cell)),
    el('p', { className: 'hint', text: HINT }),
  ]);
  return { node, read, refresh };
}
