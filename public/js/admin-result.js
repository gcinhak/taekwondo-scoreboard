// 경기 결과 입력·고치기(PRD F-07, F-61, K19 ①) — 끝난 경기는 고치기(이력에 누가·언제·사유·고치기 전 값), 시작 전 경기는 수기 입력.
// 둘 다 사유를 반드시 적는다. 서버는 보낸 라운드로 통째로 바꾸므로, 끝난 경기는 지금 결과(목록의 result)로 칸을 채워 둔다.
import { resultName, roundReasonLabel } from '/shared/export.js';
import { NO_WINNER_TYPES, WIN_TYPES } from '/shared/match.js';
import { el } from './dom.js';
import { call, field, input, notify, openForm, select } from './admin-ui.js';

const MAX_ROUNDS = 3;
const TEXT_MAX = 200;
const COLORS = Object.freeze([['', '없음'], ['chung', '청'], ['hong', '홍']]);
const ROUND_REASONS = Object.freeze(['points', 'gap', 'penalty', 'tiebreak-turn', 'tiebreak-technique', 'superiority', 'both-penalty', 'declared']);
const TYPE_OPTIONS = Object.freeze([...WIN_TYPES, ...NO_WINNER_TYPES].map((t) => [t, `${resultName(t)} (${t})`]));

const num = (value, label) => input({ value: value === undefined ? '' : String(value), inputmode: 'numeric', 'aria-label': label });

/** 라운드 한 줄의 칸들. 칸이 모두 비면 그 라운드는 보내지 않는다. */
function roundRow(n, r) {
  const cells = {
    chungScore: num(r?.chung.score, `${n}라운드 청 점수`), chungPen: num(r?.chung.penalties, `${n}라운드 청 감점`),
    hongScore: num(r?.hong.score, `${n}라운드 홍 점수`), hongPen: num(r?.hong.penalties, `${n}라운드 홍 감점`),
    winner: select(COLORS, r?.winner ?? '', { 'aria-label': `${n}라운드 승자` }),
    reason: select([['', '—'], ...ROUND_REASONS.map((k) => [k, roundReasonLabel(k)])], r?.reason ?? '', { 'aria-label': `${n}라운드 사유` }),
  };
  const node = el('tr', {}, [el('th', { text: `${n}R`, attrs: { scope: 'row' } }), ...Object.values(cells).map((c) => el('td', {}, [c]))]);
  const read = () => {
    const filled = [cells.chungScore, cells.chungPen, cells.hongScore, cells.hongPen].some((c) => c.value.trim() !== '') || cells.winner.value;
    if (!filled) return null;
    const int = (c) => (c.value.trim() === '' ? 0 : Number(c.value.trim()));
    return {
      round: n, winner: cells.winner.value || null, ...(cells.reason.value ? { reason: cells.reason.value } : {}),
      chung: { score: int(cells.chungScore), penalties: int(cells.chungPen) }, hong: { score: int(cells.hongScore), penalties: int(cells.hongPen) },
    };
  };
  return { node, read };
}

/**
 * @param {{ reload: () => void }} ctx
 * @param {{ id: string, number: string, status: string, result: object|null }} match
 */
export function resultForm(ctx, match) {
  const now = match.result;
  const type = select(TYPE_OPTIONS, now?.resultType ?? 'PTF', { 'aria-label': '결과 유형' });
  const winner = select(COLORS.slice(1), now?.winner ?? 'chung', { 'aria-label': '승자' });
  const syncWinner = () => { winner.disabled = NO_WINNER_TYPES.has(type.value); };
  type.addEventListener('change', syncWinner);
  syncWinner();
  const rows = Array.from({ length: MAX_ROUNDS }, (_, i) => roundRow(i + 1, now?.rounds?.find((r) => r.round === i + 1)));
  const head = el('tr', {}, ['', '청 점수', '청 감점', '홍 점수', '홍 감점', '승자', '사유'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  const note = input({ value: now?.note ?? '', maxlength: String(TEXT_MAX) });
  const reason = input({ maxlength: String(TEXT_MAX), required: '' });
  const editing = match.status === 'done';
  openForm({
    title: `제${match.number}경기 ${editing ? '결과 고치기' : '결과 수기 입력'}`,
    fields: [
      el('p', { className: 'hint', text: editing ? '고친 값과 사유·고치기 전 값이 이력에 남습니다.' : '경기를 하지 않고 결과만 넣어 끝냅니다(예: 계체 실패). 결과 파일에 수기 입력으로 표시됩니다.' }),
      el('div', { className: 'pair-fields' }, [field('결과 유형', type), field('승자', winner)]),
      el('table', { className: 'rounds-edit' }, [el('thead', {}, [head]), el('tbody', {}, rows.map((r) => r.node))]),
      field('메모(선택)', note), field('고치는 사유(꼭 적습니다)', reason),
    ],
    submitLabel: '저장',
    async onSubmit() {
      if (!reason.value.trim()) return '고치는 사유를 적어 주십시오.';
      await call('PUT', `/api/admin/matches/${encodeURIComponent(match.id)}/result`, {
        resultType: type.value, winner: NO_WINNER_TYPES.has(type.value) ? null : winner.value,
        note: note.value.trim() || null, reason: reason.value.trim(), rounds: rows.map((r) => r.read()).filter(Boolean),
      });
      notify(`제${match.number}경기 결과를 저장했습니다.`);
      ctx.reload();
      return undefined;
    },
  });
}
