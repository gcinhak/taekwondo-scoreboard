// 참여 흐름(PRD F-10, F-11) — 부심·운영자 화면이 함께 쓴다: 코트 확인 → PIN → 기기 토큰 저장 → 시작.
// 토큰은 이 응답에서만 보이므로 바로 저장한다(F-13 — 다음부터는 PIN 없이 같은 역할로 돌아온다).
// PIN 과 함께 이 브라우저의 기기 표지를 보낸다 — 틀린 횟수를 기기마다 세어 같은 와이파이의 다른 기기를 잠그지 않는다(F-15, C-168).
import { api, el, replace } from './dom.js';
import { joinView } from './judge-views.js';
import { deviceTag, saveToken } from './tokens.js';

const PIN_RE = /^\d{6}$/;

/** 코트를 찾지 못했거나 확인하지 못했을 때의 화면. */
const notFound = (err) => el('main', { className: 'narrow' }, [
  el('h1', { text: err.status === 404 ? '코트를 찾을 수 없습니다' : '코트를 확인하지 못했습니다' }),
  el('p', { text: err.status === 404 ? '코트 코드를 확인하거나 대회 관리자에게 물어보세요.' : err.message }),
  el('a', { text: '처음으로', attrs: { href: '/' } }),
]);

/**
 * 참여 화면을 그린다. PIN 이 맞으면 토큰을 저장하고 onJoined(token)을 부른다. 틀리면 PIN 칸 아래에 서버 문구를 보인다.
 * @param {{ app: HTMLElement, courtCode: string, role: 'judge'|'operator', label?: string, notice?: string, onJoined: (token: string) => void }} p
 */
export async function showJoin({ app, courtCode, role, label, notice, onJoined }) {
  const join = async (pin) => {
    if (!PIN_RE.test(pin)) throw new Error('PIN 은 숫자 6자리입니다.');
    try {
      const { token } = await api('POST', '/api/join', { code: courtCode, role, pin, device: deviceTag() });
      saveToken(role, courtCode, token);
      onJoined(token);
    } catch (err) {
      throw new Error(err.message ?? '참여하지 못했습니다.');
    }
  };
  try {
    const court = await api('GET', `/api/court/${encodeURIComponent(courtCode)}`);
    replace(app, joinView({ court, notice, onSubmit: join, manual: `/manual/#${role === 'operator' ? 'operator' : 'judge'}`, ...(label ? { label } : {}) }));
  } catch (err) {
    replace(app, notFound(err));
  }
}
