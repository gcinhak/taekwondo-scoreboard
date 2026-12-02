// 내보내기 CSV 의 행 만들기(PRD F-70~F-72, C-79~C-81). 순수 모듈 — Worker 가 D1 의 결과·이벤트를 넣어 부른다. 시각은 KST.
// 결과 유형·이벤트에는 WT 표준 코드(Naming Standard)를 함께 적는다: 결과 PTF·RSC·WDR·DSQ·DQB·DDQ·DWR·DDB, 득점 P·BK·HK·TBK·THK,
// 감점 GJ, 정정 AD(점수 추가)·SU(점수 삭제), 부심 J1~J4. 그 밖의 승자 없는 결과(NONE)는 코드 없이 메모로 남긴다(R-44).

const KST_OFFSET_MS = 9 * 3_600_000;
const MAX_ROUNDS = 3;   // 3전 다승제(R-01)
const MARK = 'O';
const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1_000;
const MS_PER_TENTH = 100;

const COLOR = Object.freeze({ chung: '청', hong: '홍' });
const STATUS = Object.freeze({ pending: '대기', live: '진행', done: '끝' });
const RESULT_NAME = Object.freeze({
  PTF: '최종점수승', RSC: '주심직권승', WDR: '기권승', DSQ: '실격승', DQB: '비스포츠맨쉽 실격승',
  DDQ: '양 선수 실격', DWR: '양 선수 기권', DDB: '양 선수 비스포츠맨쉽 실격', NONE: '승자 없음',
  BYE: '부전승',   // 승자 자동 진출(F-09)이 상대가 오지 않는 경기를 끝낸 것
});
const ROUND_REASON = Object.freeze({
  points: '점수', gap: '점수차', penalty: '감점 한도', 'tiebreak-turn': '동점(회전 기술 점수)', 'tiebreak-technique': '동점(기술 가치)',
  superiority: '우세 판정', 'both-penalty': '양 선수 감점 한도', declared: '주심 선언',
});
export const roundReasonLabel = (reason) => ROUND_REASON[reason] ?? reason ?? '';
/** 라운드 사유 코드 목록(관리 화면의 결과 고치기 선택칸). */
export const ROUND_REASONS = Object.freeze(Object.keys(ROUND_REASON));
export const resultName = (type) => RESULT_NAME[type] ?? '';
const KIND = Object.freeze({
  score: '득점', turn: '회전 추가 득점', penalty: '감점', cancel: '취소', unrecognized: '미인정 누름',
  clock: '시계', round: '라운드 확정', match: '경기 확정', settings: '부심 설정',
});
const CLOCK_ACTION = Object.freeze({
  start: '시작', stop: '정지', expire: '시간 종료', 'early-stop': '조기 종료', adjust: '시간 수정', 'skip-rest': '휴식 건너뛰기',
  // 계시(T-06) — 재개도 kyeshi-start, 연장 뒤 시간은 늘어난 남은 시간(연장 폭은 명령마다 — 기록원 화면은 1분)
  'kyeshi-start': '계시 시작', 'kyeshi-stop': '계시 정지', 'kyeshi-add': '계시 연장', 'kyeshi-end': '계시 끝',
});
const TECH_CODE = Object.freeze({ punch: 'P', body: 'BK', head: 'HK' });
const TURN_CODE = Object.freeze({ body: 'TBK', head: 'THK' });
const CORRECTION_SOURCES = new Set(['manual', 'accepted']);

/** epoch ms → 'YYYY-MM-DD HH:MM:SS.mmm'(KST). 없으면 ''. */
export function kstDateTime(ms) {
  if (!Number.isFinite(ms)) return '';
  const iso = new Date(ms + KST_OFFSET_MS).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 23)}`;
}

const colorName = (color) => COLOR[color] ?? '';
const roundReason = (reason) => ROUND_REASON[reason] ?? reason ?? '';

// ── 결과 CSV(경기 한 줄) ─────────────────────────────────────────────

const roundColumns = (n) => [`R${n} 청`, `R${n} 홍`, `R${n} 청 감점`, `R${n} 홍 감점`, `R${n} 승자`, `R${n} 사유`];

export const RESULT_HEADER = Object.freeze([
  '경기 번호', '코트', '부문', '청 이름', '청 소속', '홍 이름', '홍 소속', '상태', '승자', '결과 코드', '결과',
  ...Array.from({ length: MAX_ROUNDS }, (_, i) => roundColumns(i + 1)).flat(),
  '수기 입력', '번외', '결과 수정', '메모', '시작', '끝',
]);

function roundCells(rounds, n) {
  const r = (rounds ?? []).find((x) => x.round === n);
  if (!r) return ['', '', '', '', '', ''];
  return [r.chung.score, r.hong.score, r.chung.penalties, r.hong.penalties, colorName(r.winner), roundReason(r.reason)];
}

function outcomeCells(result) {
  if (!result) return ['', '', ''];
  const code = result.resultType === 'NONE' ? '' : result.resultType;
  return [result.winner ? colorName(result.winner) : '없음', code ?? '', RESULT_NAME[result.resultType] ?? ''];
}

/**
 * 경기 한 줄. result 는 D1 matches.result(JSON 을 푼 것) — { resultType, winner, note, rounds[], edits[] } 또는 null.
 * @param {{number:string, courtName:string, division:string, chungName:string, chungTeam:string, hongName:string, hongTeam:string,
 *   status:string, extra:boolean, manual:boolean, result:object|null, startedAt:number|null, endedAt:number|null}} m
 */
export function resultRow(m) {
  const r = m.result;
  return [
    m.number, m.courtName ?? '', m.division, m.chungName, m.chungTeam, m.hongName, m.hongTeam, STATUS[m.status] ?? m.status,
    ...outcomeCells(r),
    ...Array.from({ length: MAX_ROUNDS }, (_, i) => roundCells(r?.rounds, i + 1)).flat(),
    m.manual ? MARK : '', m.extra ? MARK : '', r?.edits?.length ? MARK : '', r?.note ?? '',
    kstDateTime(m.startedAt), kstDateTime(m.endedAt),
  ];
}

// ── 이벤트 CSV(이벤트 한 줄) ─────────────────────────────────────────

export const EVENT_HEADER = Object.freeze(['경기 번호', '순번', '시각', '라운드', '종류', '코드', '정정', '색', '내용', '부심', '사유']);

function clockText(ms) {
  if (!Number.isFinite(ms)) return '';
  const seconds = String(Math.floor((ms % MS_PER_MINUTE) / MS_PER_SECOND)).padStart(2, '0');
  return `${Math.floor(ms / MS_PER_MINUTE)}:${seconds}.${Math.floor((ms % MS_PER_SECOND) / MS_PER_TENTH)}`;
}

const CODE_OF = Object.freeze({
  score: (e) => TECH_CODE[e.tech] ?? '',
  turn: (e, byId) => TURN_CODE[byId.get(e.scoreId)?.tech] ?? '',
  penalty: () => 'GJ',
  unrecognized: (e) => TECH_CODE[e.button] ?? '',
  cancel: (e, byId) => (byId.has(e.targetId) ? codeOf(byId.get(e.targetId), byId) : ''),
  match: (e) => (e.resultType && e.resultType !== 'NONE' ? e.resultType : ''),
});
function codeOf(e, byId) {
  return CODE_OF[e.kind]?.(e, byId) ?? '';
}

function correctionOf(e) {
  if (e.kind === 'cancel') return 'SU';
  return (e.kind === 'score' || e.kind === 'turn') && CORRECTION_SOURCES.has(e.source) ? 'AD' : '';
}

function colorOf(e, byId) {
  if (e.color) return colorName(e.color);
  if (e.kind === 'cancel') return colorOf(byId.get(e.targetId) ?? {}, byId);
  return e.kind === 'match' ? colorName(e.winner) : '';
}

const undoOr = (e, text) => (e.action === 'undo' ? '되돌리기' : text);
const DETAIL_OF = Object.freeze({
  clock: (e) => `${CLOCK_ACTION[e.action] ?? e.action} ${clockText(e.remainingMs)}`.trim(),
  penalty: (e) => (e.passive ? '소극적 행위' : ''),
  unrecognized: (e) => (e.button === 'turn' ? '회전' : ''),
  round: (e) => undoOr(e, `승자 ${e.winner ? colorName(e.winner) : '없음'}`),
  match: (e) => undoOr(e, `${RESULT_NAME[e.resultType] ?? ''} ${colorName(e.winner)}`.trim()),
  settings: (e) => `부심 ${e.judges}명, 인정 ${e.quorum}명${e.solo ? ', 기록원 직접 입력' : ''}`,
});

function reasonOf(e) {
  if (e.kind === 'round') return e.action === 'undo' ? '' : roundReason(e.reason);
  if (e.kind === 'match') return e.note ?? '';
  return e.reason === 'undo' ? '되돌리기' : e.reason ?? '';
}

/**
 * 한 경기의 이벤트 행들. events 는 D1 match_events 를 순번대로 — [{ seq, event }].
 * @param {string} number 경기 번호
 * @param {{seq:number, event:object}[]} events
 */
export function eventRows(number, events) {
  const byId = new Map(events.map(({ event }) => [event.id, event]));
  return events.map(({ seq, event: e }) => [
    number, seq, kstDateTime(e.at), e.round ?? '', KIND[e.kind] ?? e.kind, codeOf(e, byId), correctionOf(e),
    colorOf(e, byId), DETAIL_OF[e.kind]?.(e) ?? '', (e.seats ?? []).map((s) => `J${s}`).join(' '), reasonOf(e),
  ]);
}
