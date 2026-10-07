// 대회 관리 화면의 공용 도우미 — API 호출, 입력 대화상자, 알림 줄. DOM 은 el·button 으로만 만든다(N-46).
import { api, button, el } from './dom.js';

const NOTICE_MS = 6_000;
const MUTATING = new Set(['POST', 'PUT', 'DELETE']);

/** 세션이 끝났을 때(401) 알리는 창 이벤트 — admin.js 가 로그인 화면으로 보낸다. */
export const SESSION_ENDED = 'admin:session-ended';

/** 관리 API 호출 — 서버가 바꾸는 요청에는 JSON 본문을 요구하므로(guardMutation) 본문이 없어도 {} 를 보낸다. */
export async function call(method, path, body) {
  try {
    return await api(method, path, body ?? (MUTATING.has(method) ? {} : undefined));
  } catch (err) {
    if (err?.status === 401 && path.startsWith('/api/admin/')) window.dispatchEvent(new Event(SESSION_ENDED));
    throw err;
  }
}

/** 받은 내용을 파일로 내려준다. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { attrs: { href: url, download: filename } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** 내보내기 파일 받기 — 오류 응답(JSON)을 파일로 저장하지 않게 fetch 로 받아 확인한다. */
export async function download(path, filename) {
  let res;
  try {
    res = await fetch(path);
  } catch {
    throw { message: '연결할 수 없습니다. 네트워크를 확인하고 다시 시도하세요.' };
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) window.dispatchEvent(new Event(SESSION_ENDED));
    throw data.error ?? { message: '파일을 받지 못했습니다.' };
  }
  saveBlob(await res.blob(), filename);
}

/** 오류 → 보일 문구. 칸별 오류(fields)가 있으면 이어 붙인다. */
export function errorText(err) {
  const base = err?.message || '처리하지 못했습니다. 잠시 뒤 다시 시도해 주십시오.';
  const fields = err?.fields ? Object.values(err.fields).join(' ') : '';
  return fields ? `${base} ${fields}` : base;
}

let noticeTimer = null;
document.getElementById('notice')?.addEventListener('click', (e) => { e.currentTarget.hidden = true; });   // 눌러서 닫는다
/** 화면 위쪽 알림 줄(#notice). tone: ok|bad — 실패 알림은 다음 알림까지 남긴다(놓치면 안 되는 경고가 있다). */
export function notify(text, tone = 'ok') {
  const node = document.getElementById('notice');
  if (!node) return;
  node.textContent = text;
  node.className = `notice ${tone}`;
  node.hidden = !text;
  clearTimeout(noticeTimer);
  if (tone === 'ok') noticeTimer = setTimeout(() => { node.hidden = true; }, NOTICE_MS);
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
 * 오류 문구와 단추는 창 아래 한 칸(.dialog-foot)에 둔다 — 긴 창(className 'rule-dialog')은 이 칸을 아래에 붙여 스크롤해도 보이게 한다.
 * @param {{ title: string, fields: Node[], submitLabel?: string, danger?: boolean, className?: string, onSubmit: () => Promise<string|void> }} p
 * @returns {HTMLDialogElement} 열린 창(열자마자 초점을 옮길 때 쓴다)
 */
export function openForm({ title, fields, submitLabel = '확인', danger = false, className = '', onSubmit }) {
  const error = el('p', { className: 'error', attrs: { role: 'alert' } });
  const ok = el('button', { className: danger ? 'danger' : 'primary', text: submitLabel, attrs: { type: 'submit' } });
  const foot = el('div', { className: 'dialog-foot' }, [error, el('div', { className: 'row dialog-actions' }, [button('취소', () => dialog.close()), ok])]);
  const form = el('form', {}, [el('h2', { text: title }), ...fields, foot]);
  const dialog = el('dialog', { className: ['admin-dialog', className].filter(Boolean).join(' '), attrs: { 'aria-label': title } }, [form]);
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

/** 단추 하나로 API 를 부르고(run 은 그 단추를 받는다), 실패하면 알림 줄에 보인다. 성공하면 then 을 부른다. */
export function action(label, run, { then, className = '', ariaLabel, disabled = false } = {}) {
  const node = button(label, async () => {
    node.disabled = true;
    try {
      const result = await run(node);
      then?.(result);
    } catch (err) {
      notify(errorText(err), 'bad');
    } finally {
      node.disabled = false;
    }
  }, { className, ariaLabel, disabled });
  return node;
}
