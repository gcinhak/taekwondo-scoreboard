// 부심 화면 조각 — 참여(F-10)·자리 고르기(F-14)·대기와 시험 입력(F-48, F-16)·설정(F-45, F-46)·상태 줄(F-43).
// 점수·다른 부심의 입력은 서버가 보내지 않으므로 여기서도 그리지 않는다(D8).
import { BUTTONS, SLOTS, unusedSeatNotice } from '/shared/judge-input.js';
import { button, el } from './dom.js';

const MAX_SEATS = 4;
// 시계 상태(F-43) — 라운드는 가면 '진행', 멈추면 '정지'(기록원·전광판과 같은 말). 휴식은 시계가 가도 '휴식'
const PHASE = Object.freeze({
  idle: '대기', ready: '시작 전', round: '정지', 'round-end': '라운드 끝', rest: '휴식', 'match-end': '경기 끝', final: '경기 확정',
});
const clockState = (view) => (view.running && view.phase === 'round' ? '진행' : PHASE[view.phase] ?? '');
const LABEL = Object.freeze({ head: '머리', body: '몸통', punch: '주먹', turn: '회전', chung: '청', hong: '홍' });
const CONN = Object.freeze({ open: '연결 정상', connecting: '연결 중', down: '연결 끊김', final: '연결 끊김' });

const names = (m) => `청 ${m.chung?.name || '(미정)'} · 홍 ${m.hong?.name || '(미정)'}`;
const slotLabel = (slot) => slot.split(':').map((p) => LABEL[p]).join(' ');
// 키 이름 — 글자·숫자 키는 그 글자로, 기호 키는 기호로(브라우저의 영어 이름 Semicolon·Period 를 보이지 않게).
const SYMBOL_KEY = Object.freeze({
  Semicolon: ';', Period: '.', Comma: ',', Slash: '/', Quote: "'", Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Space: '스페이스', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  NumpadAdd: '숫자판 +', NumpadSubtract: '숫자판 -', NumpadMultiply: '숫자판 *', NumpadDivide: '숫자판 /', NumpadDecimal: '숫자판 .', NumpadEnter: '숫자판 Enter',
});
const keyLabel = (code) => SYMBOL_KEY[code] ?? code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, '숫자판 ');

const seatBadge = (view) => {
  if (!view?.seat) return '자리 없음';
  return unusedSeatNotice(view) ? `부심 ${view.seat} — 쓰지 않음` : `부심 ${view.seat}`;
};

/** 위쪽 상태 줄(F-43) — 경기 번호·이름·라운드·시계 상태·자리·연결, 끝에 설정(버튼 칸을 가리지 않게 여기 둔다). */
export function statusBar(view, status, onSettings) {
  const m = view?.match;
  const parts = m
    ? [`제${m.number}경기`, names(m), view.round ? `${view.round}라운드` : '', clockState(view)]
    : [view?.court?.name ?? '', '경기 대기'];
  return el('header', { className: 'status-bar' }, [
    el('span', { className: 'status-text', text: parts.filter(Boolean).join(' · ') }),
    el('span', { className: 'seat-badge', text: seatBadge(view) }),
    el('span', { className: `conn ${status}`, text: CONN[status] ?? '' }),
    button('설정', onSettings, { className: 'settings-btn' }),
  ]);
}

/** 참여 — 코트 이름 확인 → 부심 PIN(F-10). */
export function joinView({ court, notice, onSubmit, label = '부심 PIN (숫자 6자리)', manual = '/manual/#judge' }) {
  const input = el('input', {
    attrs: { id: 'pin', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', pattern: '[0-9]*', 'aria-describedby': 'pin-error' },
  });
  const error = el('p', { className: 'error', attrs: { id: 'pin-error', role: 'alert' } });
  const submit = el('button', { className: 'primary', text: '참여', attrs: { type: 'submit' } });
  const form = el('form', { className: 'card' }, [el('label', { text: label, attrs: { for: 'pin' } }), input, error, submit]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submit.disabled = true;
    error.textContent = '';
    try { await onSubmit(input.value.trim()); } catch (err) { error.textContent = err.message; input.select(); } finally { submit.disabled = false; }
  });
  setTimeout(() => input.focus(), 0);
  return el('main', { className: 'narrow join' }, [
    el('h1', { text: court ? court.name : '코트 확인' }),
    el('p', { className: 'hint', text: court ? court.tournament : '' }),
    ...(notice ? [el('p', { className: 'error', text: notice, attrs: { role: 'alert' } })] : []),
    form,
    el('p', { className: 'hint' }, [el('a', { text: '사용 안내', attrs: { href: manual, target: '_blank', rel: 'noopener' } })]),
  ]);
}

/**
 * 자리 고르기(F-14) — 연결 중인 자리는 고를 수 없고, 끊긴 자리는 10초가 지나야 넘겨받는다(서버가 판단).
 * 자리는 부심 수만큼만(C-161). notice 는 자리 화면의 안내 — 부심 수 밖이 된 자리·잃은 자리·남는 기기(judge-input seatNotice).
 */
export function seatView({ seats, judges, error, notice = '', onClaim }) {
  const count = Math.min(judges ?? MAX_SEATS, MAX_SEATS);
  const choices = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const s = seats?.[n];
    const label = s ? (s.connected ? '사용 중' : '끊김 — 잠시 뒤 넘겨받기') : '비어 있음';
    return button(`부심 ${n}`, () => onClaim(n), { className: `seat-choice ${s?.connected ? 'taken' : ''}`, disabled: Boolean(s?.connected), ariaLabel: `부심 ${n} — ${label}` });
  });
  return el('main', { className: 'narrow seats' }, [
    el('h1', { text: '자리를 고르세요' }),
    ...(notice ? [el('p', { className: 'notice', text: notice })] : []),   // 화면 읽기 프로그램에는 judge.js 가 바뀔 때만 알린다(늘 있는 알림 영역)
    el('div', { className: 'seat-grid' }, choices),
    ...(error ? [el('p', { className: 'error', text: error, attrs: { role: 'alert' } })] : []),
  ]);
}

/** 경기 사이 대기(F-48) — 다음 경기 정보와 시험 입력(F-16 — 운영자 콘솔에만 보이고 점수에 섞이지 않는다). */
export function waitView({ view, testResult, onTest }) {
  const next = view.next;
  const info = next
    ? [el('p', { className: 'next-title', text: `다음 경기 — 제${next.number}경기 ${next.division || ''}` }), el('p', { text: names(next) })]
    : [el('p', { text: '다음 경기가 아직 없습니다.' })];
  const tests = BUTTONS.map((b) => button(LABEL[b], () => onTest(b), { className: 'test-btn' }));
  return el('main', { className: 'narrow wait' }, [
    el('section', {}, [el('h1', { text: view.phase === 'final' ? '경기가 끝났습니다' : '경기를 기다립니다' }), el('div', { className: 'card' }, info)]),
    el('section', {}, [
      el('h2', { text: '시험 입력' }),
      el('p', { className: 'hint', text: '눌러 보면 기록원 화면에 표시됩니다. 점수에는 들어가지 않습니다.' }),
      el('div', { className: 'row' }, tests),
      el('p', { className: 'test-result', text: testResult || '', attrs: { role: 'status' } }),
    ]),
  ]);
}

/** 설정 — 좌우 바꾸기(F-45), 키 다시 지정(F-46 — 고르고 원하는 키를 누른다), 이 기기에서 나가기. */
export function settingsView({ flipped, keys, capturing, onFlip, onCapture, onReset, onLeave, onClose }) {
  const rows = SLOTS.map((slot) => el('div', { className: 'key-row' }, [
    el('span', { text: slotLabel(slot) }),
    el('kbd', { text: capturing === slot ? '키를 누르세요…' : keyLabel(keys[slot]) }),
    button('바꾸기', () => onCapture(slot), { ariaLabel: `${slotLabel(slot)} 키 바꾸기` }),
  ]));
  return el('div', { className: 'settings', attrs: { role: 'dialog', 'aria-label': '부심 화면 설정' } }, [
    // [닫기]는 머리에 붙여 둔다 — 가로로 든 휴대폰(높이 390px)에서도 스크롤 없이 닫는다(C-163)
    el('div', { className: 'settings-head' }, [el('h2', { text: '설정' }), button('닫기', onClose, { className: 'primary' })]),
    button(flipped ? '좌우: 홍 | 청 (바꾸기)' : '좌우: 청 | 홍 (바꾸기)', onFlip),
    el('h3', { text: '키보드 배치' }),
    ...rows,
    el('div', { className: 'row' }, [button('기본 배치로', onReset)]),
    el('hr'),
    button('이 기기에서 나가기', onLeave, { className: 'danger' }),
  ]);
}
