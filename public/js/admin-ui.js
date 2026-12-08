// 대회 관리 화면의 공용 도우미 — API 호출, 입력 대화상자, 알림 줄. DOM 은 el·button 으로만 만든다(N-46).
import { api, button, el } from './dom.js';

const NOTICE_MS = 6_000;
const UNDO_NOTICE_MS = 12_000;   // [되돌리기]가 있는 알림은 더 오래 둔다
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
/**
 * 화면 위쪽 알림 줄(#notice). tone: ok|bad — 실패 알림은 다음 알림까지 남긴다(놓치면 안 되는 경고가 있다).
 * undo 가 있으면 글 뒤에 그 단추를 둔다(예: [되돌리기] — 누르면 알림을 닫고 run).
 * @param {string} text
 * @param {'ok'|'bad'} [tone]
 * @param {{ label: string, run: () => void }} [undo]
 */
export function notify(text, tone = 'ok', undo = null) {
  const node = document.getElementById('notice');
  if (!node) return;
  const extra = undo ? [button(undo.label, () => undo.run(), { className: 'notice-action' })] : [];
  node.replaceChildren(text, ...extra);
  node.className = `notice ${tone}`;
  node.hidden = !text;
  clearTimeout(noticeTimer);
  if (tone === 'ok') noticeTimer = setTimeout(() => { node.hidden = true; }, undo ? UNDO_NOTICE_MS : NOTICE_MS);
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

/**
 * 작업 창(팝업) — 제목 줄의 [닫기]·Esc 로 닫는다. body 는 창이 닫혀도 버리지 않는다(같은 화면에서 다시 열면 하던 것이 그대로 —
 * 대진 생성의 미리보기를 실수로 닫아도 잃지 않게). 대진 탭의 [한번에 넣기]·[대진 생성](2026-12-02 사용자 요청 "팝업에서 처리한다").
 * @param {{ title: string, body: Node, className?: string }} p
 * @returns {{ dialog: HTMLDialogElement, close: () => void }}
 */
export function openPanel({ title, body, className = '' }) {
  const dialog = el('dialog', { className: ['admin-dialog', 'panel-dialog', className].filter(Boolean).join(' '), attrs: { 'aria-label': title } });
  const close = () => dialog.close();
  dialog.append(el('div', { className: 'panel-head' }, [el('h2', { text: title }), button('닫기', close)]), body);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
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

/**
 * 단추(또는 꼬리표)를 늘어놓는 표 칸. 칸(td)은 표 칸 그대로 두고 안쪽 묶음(.cell-row)이 늘어놓는다 — td 를 flex 로 두면 표 칸이 아니게
 * 되어 같은 줄 다른 칸보다 낮아지고 칸 밑줄이 어긋났다(C-171 — 2026-12-03 사용자 지적 "관리 열의 칸 높이가 사용 열과 다르다").
 */
export const actionCell = (children, className = 'actions') => el('td', { className }, [el('div', { className: 'cell-row' }, children)]);

const TIP_GAP = 12;   // 커서와 말풍선 사이(px)

/**
 * 줄여 보인 선수 이름의 전체를 커서 오른쪽 위에 바로 띄우는 말풍선(2026-12-02 사용자 요청 — 브라우저 기본 title 은 늦게 뜨고 작다).
 * data-full 이 붙은 요소에 마우스를 올리면 뜨고 커서를 따라가며, 화면 가장자리에서는 안쪽으로 비킨다. 관리 화면에서 한 번만 설치한다.
 */
export function installNameTip() {
  const tip = el('div', { className: 'name-tip', attrs: { 'aria-hidden': 'true' } });
  tip.hidden = true;
  document.body.append(tip);
  let target = null;
  const place = (x, y) => {
    const { width, height } = tip.getBoundingClientRect();
    const left = Math.min(x + TIP_GAP, window.innerWidth - width - 4);
    const above = y - TIP_GAP - height;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${above >= 4 ? above : y + TIP_GAP * 2}px`;   // 위가 모자라면 커서 아래
  };
  document.addEventListener('pointerover', (e) => {
    const found = e.target instanceof Element ? e.target.closest('[data-full]') : null;
    if (found === target) return;
    target = found;
    tip.hidden = !found;
    if (found) { tip.textContent = found.dataset.full; place(e.clientX, e.clientY); }
  });
  document.addEventListener('pointermove', (e) => { if (target) place(e.clientX, e.clientY); });
  const hide = () => { target = null; tip.hidden = true; };
  document.addEventListener('pointerout', (e) => { if (target && !(e.relatedTarget instanceof Node && target.contains(e.relatedTarget))) hide(); });
  window.addEventListener('scroll', hide, { passive: true });
}

/** 줄여 보인 이름이면 전체를 말풍선(data-full)과 화면 읽기 이름(aria-label)으로 단다. 줄이지 않았으면 아무것도 달지 않는다. */
export function withFullName(node, full, shown) {
  if (full && full !== shown) {
    node.dataset.full = full;
    node.setAttribute('aria-label', full);
  }
  return node;
}
