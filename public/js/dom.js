// 화면 코드가 함께 쓰는 DOM 도우미(PRD N-46). DOM 은 createElement·textContent 로만 만든다 — innerHTML 은 쓰지 않는다.
export const $ = (id) => document.getElementById(id);

/**
 * 요소를 만든다. attrs 는 코드에 적힌 고정 속성 이름만 쓴다(on* 이벤트 속성은 막는다 — CSP 도 막는다).
 * @param {string} tag
 * @param {{ text?: string, className?: string, attrs?: Record<string, string> }} [props]
 * @param {(Node|string)[]} [children]
 */
export function el(tag, { text, className, attrs = {} } = {}, children = []) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) {
    if (/^on/i.test(name)) throw new Error('event attributes are not allowed');
    node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

/** 버튼. 같은 글자의 버튼이 여럿이면 ariaLabel 로 구별한다. */
export function button(label, onClick, { className = '', ariaLabel, disabled = false } = {}) {
  const attrs = ariaLabel ? { type: 'button', 'aria-label': ariaLabel } : { type: 'button' };
  const node = el('button', { text: label, className, attrs });
  node.disabled = disabled;
  node.addEventListener('click', onClick);
  return node;
}

/** 요소의 내용을 새 자식들로 바꾼다. */
export function replace(node, ...children) {
  node.replaceChildren(...children);
  return node;
}

/** 글자를 넣고, 비면 숨긴다. */
export function setText(node, text) {
  node.textContent = text || '';
  node.hidden = !text;
}

/** 화면 읽기 프로그램에 알릴 문구 — #app 밖의 고정 알림 칸(#announce, aria-live)에 넣는다. #app 은 통째로 다시 그려져 그 안의 status 는 읽히지 않을 수 있다. */
export function announce(text) {
  const node = document.getElementById('announce');
  if (node) node.textContent = text;
}

/** JSON API 부르기 — 오류는 { error: { code, message } } 를 그대로 던진다(문구는 서버가 정한 한국어). */
export async function api(method, path, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch {
    throw { code: 'network', message: '연결할 수 없습니다. 네트워크를 확인하고 다시 시도하세요.', status: 0 };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw { ...(data.error ?? { code: 'server_error', message: '일시적인 오류가 발생했습니다.' }), status: res.status };
  return data;
}
