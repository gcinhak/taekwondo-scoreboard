// 대회 관리 화면의 공용 도우미 — API 호출, 입력 대화상자, 알림 줄. DOM 은 el·button 으로만 만든다(N-46).
import { api, button, el } from './dom.js';

const NOTICE_MS = 6_000;
const MUTATING = new Set(['POST', 'PUT', 'DELETE']);

/** 관리 API 호출 — 서버가 바꾸는 요청에는 JSON 본문을 요구하므로(guardMutation) 본문이 없어도 {} 를 보낸다. */
export const call = (method, path, body) => api(method, path, body ?? (MUTATING.has(method) ? {} : undefined));

/** 오류 → 보일 문구. 칸별 오류(fields)가 있으면 이어 붙인다. */
export function errorText(err) {
  const base = err?.message || '처리하지 못했습니다. 잠시 뒤 다시 시도해 주십시오.';
  const fields = err?.fields ? Object.values(err.fields).join(' ') : '';
  return fields ? `${base} ${fields}` : base;
}

let noticeTimer = null;
/** 화면 위쪽 알림 줄(#notice). tone: ok|bad */
export function notify(text, tone = 'ok') {
  const node = document.getElementById('notice');
  if (!node) return;
  node.textContent = text;
  node.className = `notice ${tone}`;
  node.hidden = !text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { node.hidden = true; }, NOTICE_MS);
}

/** 이름표 붙은 입력칸. */
export const field = (label, control, hint) => el('label', { text: label }, [control, ...(hint ? [el('span', { className: 'hint', text: hint })] : [])]);

/** 입력칸 — 속성은 고정 이름만(dom.js el 규칙). */
export const input = (attrs = {}) => el('input', { attrs: { autocomplete: 'off', ...attrs } });

/** 선택칸. options: [값, 보일 글자][] */
export function select(options, value, attrs = {}) {
  const node = el('select', { attrs }, options.map(([v, text]) => el('option', { text, attrs: { value: v } })));
  node.value = value;
  return node;
}

/**
 * 입력 대화상자. onSubmit 이 오류 문구를 돌려주거나 던지면 닫지 않고 보여 준다. 보내는 동안 확인 단추를 잠근다.
 * @param {{ title: string, fields: Node[], submitLabel?: string, danger?: boolean, onSubmit: () => Promise<string|void> }} p
 */
export function openForm({ title, fields, submitLabel = '확인', danger = false, onSubmit }) {
  const error = el('p', { className: 'error', attrs: { role: 'alert' } });
  const ok = el('button', { className: danger ? 'danger' : 'primary', text: submitLabel, attrs: { type: 'submit' } });
  const form = el('form', {}, [el('h2', { text: title }), ...fields, error, el('div', { className: 'row' }, [ok, button('취소', () => dialog.close())])]);
  const dialog = el('dialog', { className: 'admin-dialog' }, [form]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    ok.disabled = true;
    error.textContent = '';
    try {
      const problem = await onSubmit();
      if (problem) error.textContent = problem;
      else dialog.close();
    } catch (err) {
      error.textContent = errorText(err);
    } finally {
      ok.disabled = false;
    }
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** 단추 하나로 API 를 부르고, 실패하면 알림 줄에 보인다. 성공하면 then 을 부른다. */
export function action(label, run, { then, className = '', ariaLabel, disabled = false } = {}) {
  const node = button(label, async () => {
    node.disabled = true;
    try {
      const result = await run();
      then?.(result);
    } catch (err) {
      notify(errorText(err), 'bad');
    } finally {
      node.disabled = false;
    }
  }, { className, ariaLabel, disabled });
  return node;
}
