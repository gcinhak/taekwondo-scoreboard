// 운영자 콘솔의 대화상자 — 시계 보정(T-08), 결과 입력(F-57, R-44), 부심 수·정족수·간이 모드(F-59, F-60).
// 콘솔 본문은 상태가 바뀔 때마다 다시 그려지므로, 입력칸이 있는 조작은 본문 밖의 <dialog> 에서 받는다(입력 중인 값이 지워지지 않게).
import { TEXT_MAX } from '/shared/match-list.js';
import { button, el } from './dom.js';

const RESULT_TYPES = Object.freeze([
  ['PTF', '최종점수승'], ['RSC', '주심직권승'], ['WDR', '기권승'], ['DSQ', '실격승'], ['DQB', '비스포츠맨쉽 실격승'],
  ['NONE', '승자 없음(메모)'], ['DDQ', '양 선수 실격'], ['DWR', '양 선수 기권'], ['DDB', '양 선수 비스포츠맨쉽 실격'],
]);
const NO_WINNER = new Set(['NONE', 'DDQ', 'DWR', 'DDB']);
const CLOCK_RE = /^(\d{1,2}):([0-5]\d)(?:\.(\d))?$/;
const MAX_CLOCK_MS = 600_000;
const MS = Object.freeze({ minute: 60_000, second: 1_000, tenth: 100 });

/**
 * 확인으로 닫은 뒤 — 브라우저가 초점을 연 단추(보정… 등)로 되돌리면 Space 가 시계 대신 그 단추를 다시 누른다(C-110).
 * 그래서 확인 때만 초점을 푼다. 취소·Esc 는 연 단추로 돌아가 키보드로 이어서 움직일 수 있게 둔다.
 */
function releaseFocus() {
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
}

/** 대화상자를 띄운다. onOk 가 오류 문구를 돌려주면 닫지 않고 보여 준다. */
function openDialog(title, fields, onOk, { okLabel = '확인', cancelLabel = '취소' } = {}) {
  const error = el('p', { className: 'error', attrs: { role: 'alert' } });
  const ok = el('button', { className: 'primary', text: okLabel, attrs: { type: 'submit' } });
  const form = el('form', { attrs: { method: 'dialog' } }, [el('h2', { text: title }), ...fields, error, el('div', { className: 'row' }, [ok, button(cancelLabel, () => dialog.close())])]);
  const dialog = el('dialog', { className: 'op-dialog', attrs: { 'aria-label': title } }, [form]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const problem = onOk();
    if (problem) { error.textContent = problem; return; }
    dialog.close();
    releaseFocus();
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

const field = (label, control) => el('label', { text: label }, [control]);

/** 시계 보정(T-08) — 정지 중에만. '분:초' 또는 '분:초.1' 로 적는다. */
export function adjustDialog({ currentMs, act }) {
  const total = Math.ceil(currentMs / MS.second);
  const input = el('input', { attrs: { value: `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`, inputmode: 'decimal', autocomplete: 'off' } });
  openDialog('남은 시간 수정', [field('남은 시간 (분:초)', input), el('p', { className: 'hint', text: '주심 지시대로 맞춥니다. 이력에 남습니다.' })], () => {
    const m = CLOCK_RE.exec(input.value.trim());
    if (!m) return '분:초 형식으로 적어 주십시오(예: 1:23).';
    const ms = Number(m[1]) * MS.minute + Number(m[2]) * MS.second + Number(m[3] ?? 0) * MS.tenth;
    if (ms > MAX_CLOCK_MS) return '10분을 넘을 수 없습니다.';
    act({ type: 'adjust', remainingMs: ms });
    return null;
  });
  input.select();
}

/** 결과 입력(F-57, K10) — 유형·승자·메모. 승자 없는 유형이면 승자를 고르지 않는다(R-44). */
export function resultDialog({ act }) {
  const type = el('select', {}, RESULT_TYPES.map(([code, name]) => el('option', { text: code === 'NONE' ? name : `${name} (${code})`, attrs: { value: code } })));
  const winner = el('select', {}, [el('option', { text: '청', attrs: { value: 'chung' } }), el('option', { text: '홍', attrs: { value: 'hong' } })]);
  const note = el('textarea', { attrs: { rows: '2', maxlength: '200' } });
  const sync = () => { winner.disabled = NO_WINNER.has(type.value); };
  type.addEventListener('change', sync);
  openDialog('경기 결과 입력', [field('결과 유형', type), field('승자', winner), field('메모(선택)', note)], () => {
    const trimmed = note.value.trim();
    if (type.value === 'NONE' && !trimmed) return '승자 없음은 사유를 메모로 적어 주십시오.';
    act({ type: 'confirm-match', resultType: type.value, winner: NO_WINNER.has(type.value) ? null : winner.value, ...(trimmed ? { note: trimmed } : {}) });
    return null;
  });
}

/**
 * 경기 정보 고치기·번외 경기 만들기(F-50, C-76). match 가 있으면 그 시작 전 경기를 고치고, 없으면 번외 경기를 만든다.
 * 불러온 경기의 프리셋을 바꾸면 새 규칙으로 다시 준비된다(부심 설정도 새 프리셋 값으로).
 * @param {{ match?: object|null, presets: {id:string,name:string}[], act: (command:object) => void }} p
 */
export function matchInfoDialog({ match = null, presets, act }) {
  const text = (value) => el('input', { attrs: { value: value ?? '', maxlength: String(TEXT_MAX), autocomplete: 'off' } });
  const inputs = {
    division: text(match?.division), chungName: text(match?.chung?.name), chungTeam: text(match?.chung?.team),
    hongName: text(match?.hong?.name), hongTeam: text(match?.hong?.team),
  };
  const preset = el('select', {}, [...(match ? [] : [el('option', { text: '기본 규칙', attrs: { value: '' } })]),
    // 규칙 탭에서 [사용]을 켠 규칙만(C-151) — 고치는 경기의 지금 규칙은 꺼져 있어도 보인다(빈 칸으로 보이지 않게)
    ...presets.filter((p) => p.inUse !== false || p.id === match?.presetId).map((p) => el('option', { text: p.name, attrs: { value: p.id } }))]);
  preset.value = match?.presetId ?? '';
  openDialog(match ? `제${match.number}경기 정보 고치기` : '번외 경기 만들기', [
    ...(match ? [] : [el('p', { className: 'hint', text: '연습·시범 경기입니다. 대기 목록 맨 앞에 서고, 결과 파일에 번외로 표시됩니다.' })]),
    field('부문', inputs.division), field('청 이름', inputs.chungName), field('청 소속', inputs.chungTeam),
    field('홍 이름', inputs.hongName), field('홍 소속', inputs.hongTeam), field('규칙', preset),
  ], () => {
    const fields = {
      ...Object.fromEntries(Object.entries(inputs).map(([key, node]) => [key, node.value.trim()])),
      ...(preset.value ? { presetId: preset.value } : {}),
    };
    act(match ? { type: 'edit-match', matchId: match.id, ...fields } : { type: 'extra-match', ...fields });
    return null;
  });
}

/** 부심 수·정족수(F-60) — 시계가 멈춘 동안에만(C-31). 기록원 직접 입력은 머리 줄의 따로 된 단추(soloDialog)라 보내지 않는다(그대로 둔다). */
export function settingsDialog({ settings, act }) {
  const judges = el('select', {}, [2, 3, 4].map((n) => el('option', { text: `${n}명`, attrs: { value: String(n) } })));
  const quorum = el('select', {}, [1, 2, 3, 4].map((n) => el('option', { text: `${n}명`, attrs: { value: String(n) } })));
  judges.value = String(settings.judges);
  quorum.value = String(settings.quorum);
  openDialog('부심 설정', [field('부심 수', judges), field('득점 인정 인원(득점에 필요한 부심 수)', quorum)], () => {
    const j = Number(judges.value);
    const q = Number(quorum.value);
    if (q > j || q < Math.floor(j / 2) + 1) return '득점 인정 인원은 부심의 과반 이상, 부심 수 이하여야 합니다.';
    act({ type: 'settings', judges: j, quorum: q });
    return null;
  });
}

const SOLO_TEXT = Object.freeze({
  on: {
    title: '기록원 직접 입력을 켤까요?',
    lines: ['부심 없이 기록원이 점수 판의 직접 득점 단추로 득점을 넣습니다. 켜 있는 동안 부심의 누름은 받지 않습니다.',
      '부심 기기가 고장 났거나 부심이 모자랄 때 씁니다. 다시 누르면 끌 수 있습니다.'],
  },
  off: {
    title: '기록원 직접 입력을 끌까요?',
    lines: ['다시 부심의 누름으로 득점합니다. 부심이 득점 인정 인원만큼 연결되어 있어야 시계를 시작할 수 있습니다.'],
  },
});

const LAPTOP_TEXT = Object.freeze({
  on: {
    title: '노트북 한 대로 운영할까요?',
    lines: ['노트북을 TV 에 확장 화면으로 연결해 두세요. TV 에 전광판 창을 띄우고, 기록원 직접 입력도 함께 켜서 이 코트의 경기를 부심 없이 진행합니다(부심의 누름은 받지 않습니다).',
      '전광판 창이 열리면 TV 화면에서 [시작]을 한 번 누릅니다. 브라우저가 창 관리를 허용할지 물으면 허용해야 TV 에 바로 뜹니다(아니면 창을 TV 쪽으로 끌어 옮깁니다).'],
  },
  off: {
    title: '노트북 한 대 운영을 끝낼까요?',
    lines: ['다음에 불러오는 경기부터 부심 입력으로 진행합니다. 지금 경기의 기록원 직접 입력과 TV 전광판 창은 그대로 둡니다(직접 입력은 옆 단추로 끕니다).'],
  },
});

/** 노트북 한 대 운영 켜고 끄기(F-67) — 안내와 함께 한 번 더 묻는다. onYes 는 '예'를 누른 그 순간에 부른다(창 열기에 사용자 동작이 필요하다). */
export function laptopDialog({ on, onYes }) {
  const text = on ? LAPTOP_TEXT.off : LAPTOP_TEXT.on;
  openDialog(text.title, text.lines.map((line, i) => el('p', { className: i ? 'hint' : 'lead', text: line })), () => {
    onYes();
    return null;
  }, { okLabel: '예', cancelLabel: '아니요' });
}

/** 기록원 직접 입력 켜고 끄기(F-59) — 간단한 안내와 함께 한 번 더 묻고, '예'일 때만 바꾼다. 시계가 멈춘 동안에만(C-31). */
export function soloDialog({ on, act }) {
  const text = on ? SOLO_TEXT.off : SOLO_TEXT.on;
  openDialog(text.title, text.lines.map((line, i) => el('p', { className: i ? 'hint' : 'lead', text: line })), () => {
    act({ type: 'settings', solo: !on });
    return null;
  }, { okLabel: '예', cancelLabel: '아니요' });
}
