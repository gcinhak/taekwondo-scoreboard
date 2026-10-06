// 경기 진행 리듀서(PRD §6.2 흐름, §5 규칙, §7.3 판정, §8.5 운영자 조작). 순수 모듈 — 시각은 인자로 받는다.
//   apply(state, command, now, ctx) → { state, out, error? }   명령(운영자·부심). ctx.connectedJudges 는 DO 가 넣는다.
//   tick(state, now) → { state, out }                          알람(시계 만료·판정 마감·집계 마감·휴식)
//   nextAlarm(state) → 다음에 tick 할 서버 시각 | null          view(state, now) → 화면에 보낼 값
// out: { type:'event', event } 기록에 더한 이벤트 · { type:'sound', sound } · { type:'notify', seat, reason, pressId }
// 점수는 이벤트의 합이다(tally.js). 이벤트 기록은 덧붙이기만 하고, 취소·되돌리기도 이벤트로 남긴다(F-71).
import { RULE, majority } from './preset.js';
import { createTimer, expiresAt, isRunning, remainingAt, setRemaining, startTimer, stopTimer } from './timer.js';
import { COLORS, activeEvents, canUsePassive, decideMatch, decideRound, tallyRound } from './tally.js';
import { acceptsAt, createJudging, hasOpen, nextDeadline, press as judgePress, tick as judgeTick } from './judging.js';

const TECHS = new Set(['head', 'body', 'punch']);
export const WIN_TYPES = new Set(['PTF', 'RSC', 'WDR', 'DSQ', 'DQB']);      // 한쪽 승리(16.10)
export const NO_WINNER_TYPES = new Set(['NONE', 'DDQ', 'DWR', 'DDB']);      // 승자 없음(R-44)
const SCORING_PHASES = new Set(['round', 'round-end', 'rest', 'match-end']);
const REST_WARNING_MS = 10_000;     // 휴식 끝나기 10초 전 알림(T-05)
const KYESHI_ADD_MAX_MS = 180_000;  // 계시 연장 한 번의 상한(임석의사 요청 최대 2분 — 19.1.2.1 — 에 여유)
const TEXT_MAX = 200;
const MIN_JUDGES = 2;
const MAX_JUDGES = 4;

const isColor = (c) => COLORS.includes(c);
const isText = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= TEXT_MAX;
const ok = (state, out = []) => ({ state, out });
const fail = (state, code, message) => ({ state, out: [], error: { code, message } });
const chain = (first, next) => {
  const r = next(first.state);
  return { state: r.state, out: [...first.out, ...r.out] };
};
const newJudging = (preset, s) => createJudging({
  quorum: s.quorum, windowMs: preset.windowMs, turnWindowMs: preset.turnWindowMs, repeatMs: preset.repeatMs,
});
/** 판정을 새로 만들되 묶음 번호는 이어 간다 — 같은 경기에서 묶음 id 가 겹치지 않게. */
const carryJudging = (state, s) => ({ ...newJudging(state.preset, s), counter: state.judging.counter });

/** @param {{id:string, preset:object, settings?:{solo?:boolean, judges?:number, quorum?:number}}} p */
export function createMatch({ id, preset, settings = {} }) {
  const s = { solo: false, judges: preset.judges, quorum: preset.quorum, ...settings };
  return {
    id, preset, settings: s, phase: 'ready', round: 1,
    clock: createTimer(preset.roundMs), runs: [], endedBy: null, settled: true, kyeshi: null,
    rest: null, restStartedAt: null, restWarned: false,
    judging: newJudging(preset, s), events: [], rounds: [], result: null, undo: [], counter: 0,
  };
}

// ── 기록 ──────────────────────────────────────────────────────────────

function append(state, fields, now) {
  const counter = state.counter + 1;
  const event = { id: `${state.id}:${counter}`, at: now, ...fields };
  return { state: { ...state, counter, events: [...state.events, event] }, out: [{ type: 'event', event }], event };
}

/**
 * 확정한 라운드를 경기 확정 전에 고치면 다시 확정해야 한다(C-112). 확정할 때의 점수 요약(basis)과
 * 지금 요약이 다르면 '다시 확정 필요'다 — 정정을 되돌리면 저절로 풀린다.
 */
const tallyKey = (state, round) => JSON.stringify(tallyOf(state, round));
const isStale = (state, r) => tallyKey(state, r.round) !== r.basis;
const hasStale = (state) => state.rounds.some((r) => isStale(state, r));
const STALE_CONFIRM_PHASES = new Set(['round-end', 'rest', 'match-end']);

/** 점수에 영향을 주는 이벤트들을 기록하고 조기 종료를 다시 본다. undoable 이면 한 번의 되돌리기로 함께 취소된다. */
function record(state, fieldsList, now, { undoable = false } = {}) {
  let s = state;
  const out = [];
  const ids = [];
  for (const make of fieldsList) {
    const fields = typeof make === 'function' ? make(ids) : make;
    const r = append(s, fields, now);
    s = r.state;
    out.push(...r.out);
    ids.push(r.event.id);
  }
  const withUndo = undoable ? { ...s, undo: [...s.undo, { op: 'events', ids }] } : s;
  return chain({ state: withUndo, out }, (x) => reconcile(x, now));
}

/** 득점 하나 — 회전이면 득점 + 회전 가산 한 쌍으로 남겨 회전만 취소할 수 있게 한다(F-54 ①). */
function scoreFields(base, turn) {
  const score = { kind: 'score', ...base, turn: false };
  if (!turn || base.tech === 'punch') return [score];
  return [score, (ids) => ({ kind: 'turn', round: base.round, color: base.color, scoreId: ids[0], source: base.source })];
}

const tallyOf = (state, round = state.round) => tallyRound(state.events, round, state.preset);
const closeRuns = (runs, at) => runs.map((r) => (r.end === null ? { ...r, end: at } : r));
const lastRunEnd = (state) => (state.runs.length === 0 ? 0 : state.runs[state.runs.length - 1].end ?? 0);
const settleAt = (state) => lastRunEnd(state) + (state.settings.solo ? 0 : state.preset.windowMs + RULE.LATE_MS);

function endRound(state, at, endedBy, sound) {
  const next = {
    ...state, clock: stopTimer(state.clock, at), runs: closeRuns(state.runs, at), phase: 'round-end', endedBy, settled: false,
    kyeshi: state.kyeshi && stopTimer(state.kyeshi, at),
  };
  const action = endedBy === 'time' ? 'expire' : 'early-stop';
  const r = append(next, { kind: 'clock', round: state.round, action, remainingMs: next.clock.remainingMs }, at);
  return { state: r.state, out: [...r.out, { type: 'sound', sound }] };
}

/** 점수가 바뀐 뒤: 조기 종료 조건이 생기면 멈추고(T-04, D16), 정정으로 사라지면 라운드로 돌아간다(C-07). */
function reconcile(state, now) {
  if (state.phase !== 'round' && state.phase !== 'round-end') return ok(state);
  if (state.phase === 'round-end' && remainingAt(state.clock, now) === 0) return ok(state); // 시간이 다 된 라운드
  const early = decideRound(tallyOf(state), state.preset, { timeUp: false });
  if (state.phase === 'round' && early) return endRound(state, now, 'early', 'alert');
  if (state.phase === 'round-end' && !early && remainingAt(state.clock, now) > 0) return ok({ ...state, phase: 'round', endedBy: null, settled: true });
  return ok(state);
}

// ── 시계 ──────────────────────────────────────────────────────────────

function beginRound(state, round, clock, now) {
  const next = {
    ...state, phase: 'round', round, clock: startTimer(clock, now), runs: [{ start: now, end: null }],
    endedBy: null, settled: true, kyeshi: null, rest: null, restStartedAt: null, restWarned: false,
    judging: carryJudging(state, state.settings), undo: [], // 새 라운드를 시작하면 앞 조작은 되돌리지 않는다
  };
  const r = append(next, { kind: 'clock', round, action: 'start', remainingMs: clock.remainingMs }, now);
  return chain(r, (s) => reconcile(s, now)); // 미리 넣은 감점으로 이미 조기 종료 조건이면 바로 멈춘다
}

function start(state, cmd, now, ctx) {
  if (state.phase === 'round' && state.kyeshi && isRunning(state.kyeshi)) return fail(state, 'kyeshi_running', '계시 중에는 시계를 시작할 수 없습니다.');
  if (!state.settings.solo && (ctx.connectedJudges ?? 0) < state.settings.quorum) {
    return fail(state, 'judges_missing', '연결된 부심이 득점 인정 인원보다 적습니다.');
  }
  if (state.phase === 'ready') return beginRound(state, 1, state.clock, now);
  if (state.phase === 'rest') return startNextRound(state, now);
  if (state.phase !== 'round') return fail(state, 'invalid_phase', '지금은 시계를 시작할 수 없습니다.');
  if (isRunning(state.clock)) return ok(state); // 이미 가는 중 — 겹친 조작은 한 번만(F-62)
  const next = { ...state, clock: startTimer(state.clock, now), runs: [...state.runs, { start: now, end: null }] };
  return append(next, { kind: 'clock', round: state.round, action: 'start', remainingMs: state.clock.remainingMs }, now);
}

function startNextRound(state, now) {
  if (hasStale(state)) return fail(state, 'round_unconfirmed', '고친 라운드를 다시 확정해야 합니다.');
  if (decideMatch(winners(state)).outcome !== 'next') return fail(state, 'invalid_phase', '다음 라운드가 없습니다.');
  return beginRound(state, state.round + 1, createTimer(state.preset.roundMs), now);
}

function stop(state, cmd, now) {
  if (state.phase !== 'round' || !isRunning(state.clock)) return ok(state);
  const next = { ...state, clock: stopTimer(state.clock, now), runs: closeRuns(state.runs, now) };
  return append(next, { kind: 'clock', round: state.round, action: 'stop', remainingMs: next.clock.remainingMs }, now);
}

function adjust(state, cmd, now) {
  const ms = cmd.remainingMs;
  if (!Number.isInteger(ms) || ms < 0 || ms > state.preset.roundMs) return fail(state, 'invalid', '남은 시간이 올바르지 않습니다.');
  if (!['ready', 'round', 'round-end'].includes(state.phase)) return fail(state, 'invalid_phase', '지금은 시간을 고칠 수 없습니다.');
  if (state.phase === 'ready' && ms === 0) return fail(state, 'invalid', '남은 시간이 올바르지 않습니다.');
  if (isRunning(state.clock)) return fail(state, 'clock_running', '시계를 멈춘 뒤에 고칠 수 있습니다.');
  const r = append({ ...state, clock: setRemaining(state.clock, ms) }, { kind: 'clock', round: state.round, action: 'adjust', remainingMs: ms }, now);
  return chain(r, (s) => reopenIfPossible(s, now));
}

/** 끝난 라운드에 남은 시간을 주면 다시 연다(T-09). 라운드 중 0으로 맞추면 시간 만료로 끝낸다. */
function reopenIfPossible(state, now) {
  const remaining = remainingAt(state.clock, now);
  if (state.phase === 'round' && remaining === 0) return endRound(state, now, 'time', 'buzzer');
  if (state.phase !== 'round-end' || remaining === 0) return ok(state);
  const early = decideRound(tallyOf(state), state.preset, { timeUp: false });
  return early ? ok({ ...state, endedBy: 'early' }) : ok({ ...state, phase: 'round', endedBy: null, settled: true });
}

function kyeshi(state, cmd, now) {
  if (state.phase !== 'round') return fail(state, 'invalid_phase', '라운드 중에만 계시를 쓸 수 있습니다.');
  if (isRunning(state.clock)) return fail(state, 'clock_running', '라운드 시계를 멈춘 뒤에 계시를 시작합니다.');
  const next = kyeshiTimer(state.kyeshi ?? createTimer(state.preset.kyeshiMs), cmd, now);
  if (next === undefined) return fail(state, 'invalid', '계시 조작이 올바르지 않습니다.');
  const remainingMs = next === null ? null : remainingAt(next, now);
  return append({ ...state, kyeshi: next }, { kind: 'clock', round: state.round, action: `kyeshi-${cmd.action}`, remainingMs }, now);
}

/** 계시 시계(T-06) — 따로 멈추고·다시 가고·늘린다. 0이 되어도 아무것도 판정하지 않는다. */
function kyeshiTimer(t, cmd, now) {
  if (cmd.action === 'start') return startTimer(t, now);
  if (cmd.action === 'stop') return stopTimer(t, now);
  if (cmd.action === 'end') return null;
  const validAdd = cmd.action === 'add' && Number.isInteger(cmd.ms) && cmd.ms > 0 && cmd.ms <= KYESHI_ADD_MAX_MS;
  if (!validAdd) return undefined;
  return { remainingMs: remainingAt(t, now) + cmd.ms, runningSince: isRunning(t) ? now : null };
}

function skipRest(state, cmd, now) {
  if (state.phase !== 'rest') return fail(state, 'invalid_phase', '휴식 중이 아닙니다.');
  return append({ ...state, rest: createTimer(0), restWarned: true }, { kind: 'clock', round: state.round, action: 'skip-rest', remainingMs: 0 }, now);
}

// ── 감점·정정 ─────────────────────────────────────────────────────────

/** 감점을 넣을 라운드. 휴식 중에는 5초 안이면 직전 라운드, 그 뒤면 다음 라운드가 기본이다(R-24, J-14). */
function penaltyRound(state, cmd, now) {
  const max = state.phase === 'rest' ? state.round + 1 : state.round;
  if (cmd.round !== undefined) return Number.isInteger(cmd.round) && cmd.round >= 1 && cmd.round <= max ? cmd.round : null;
  if (state.phase !== 'rest') return state.round;
  return now - state.restStartedAt <= RULE.REST_PENALTY_BOUNDARY_MS ? state.round : state.round + 1;
}

function penalty(state, cmd, now) {
  if (!isColor(cmd.color)) return fail(state, 'invalid', '색이 올바르지 않습니다.');
  if (state.phase !== 'ready' && !SCORING_PHASES.has(state.phase)) return fail(state, 'invalid_phase', '지금은 감점을 넣을 수 없습니다.');
  const round = penaltyRound(state, cmd, now);
  if (round === null) return fail(state, 'invalid', '라운드가 올바르지 않습니다.');
  const passive = cmd.passive === true;
  const inRound = round === state.round && (state.phase === 'round' || state.phase === 'round-end');
  if (passive && !(inRound && canUsePassive(state.preset, remainingAt(state.clock, now)))) {
    return fail(state, 'passive_not_allowed', '지금은 소극적 행위 2점 감점을 줄 수 없습니다.');
  }
  return record(state, [{ kind: 'penalty', round, color: cmd.color, passive }], now, { undoable: true });
}

function correctionRound(state, cmd) {
  if (cmd.round === undefined) return state.round;
  return Number.isInteger(cmd.round) && cmd.round >= 1 && cmd.round <= state.round ? cmd.round : null;
}

/** 빠른 가감(F-54 ②) — +는 그 득점을 추가하고, −는 그 색·그 기술의 가장 최근 득점을 취소한다(C-111). */
function quick(state, cmd, now) {
  if (!SCORING_PHASES.has(state.phase)) return fail(state, 'invalid_phase', '지금은 점수를 고칠 수 없습니다.');
  const round = correctionRound(state, cmd);
  const valid = isColor(cmd.color) && TECHS.has(cmd.tech) && (cmd.delta === 1 || cmd.delta === -1) && isText(cmd.reason);
  if (!valid || round === null) return fail(state, 'invalid', '정정 내용이 올바르지 않습니다.');
  const turn = cmd.turn === true && cmd.tech !== 'punch';
  if (cmd.delta === 1) {
    const base = { round, color: cmd.color, tech: cmd.tech, source: 'manual', reason: cmd.reason };
    return record(state, scoreFields(base, turn), now, { undoable: true });
  }
  const target = latestScore(state.events, round, cmd.color, cmd.tech, turn);
  if (!target) return fail(state, 'nothing_to_cancel', '취소할 득점이 없습니다.');
  return record(state, [{ kind: 'cancel', round, targetId: target.id, reason: cmd.reason }], now, { undoable: true });
}

/** 그 라운드·색·기술(회전 여부까지)의 가장 최근 유효 득점. 없으면 null — 운영자 콘솔도 이것으로 '−'를 켜고 끈다(C-111). */
export function latestScore(events, round, color, tech, turn) {
  const active = activeEvents(events);
  const turnedIds = new Set(active.filter((e) => e.kind === 'turn').map((e) => e.scoreId));
  const matches = active.filter((e) => e.kind === 'score' && e.round === round && e.color === color && e.tech === tech
    && (e.turn || turnedIds.has(e.id)) === turn);
  return matches.length === 0 ? null : matches[matches.length - 1];
}

/** 이벤트를 골라 취소(F-54 ①). part:'turn' 이면 회전 가산만. */
function cancel(state, cmd, now) {
  if (state.phase !== 'ready' && !SCORING_PHASES.has(state.phase)) return fail(state, 'invalid_phase', '지금은 점수를 고칠 수 없습니다.');
  if (!isText(cmd.reason)) return fail(state, 'invalid', '정정 사유를 골라야 합니다.');
  if (cmd.part !== undefined && cmd.part !== 'turn') return fail(state, 'invalid', '취소할 부분이 올바르지 않습니다.');
  const active = activeEvents(state.events);
  const target = active.find((e) => e.id === cmd.eventId && ['score', 'turn', 'penalty'].includes(e.kind));
  if (!target) return fail(state, 'nothing_to_cancel', '취소할 수 있는 기록이 아닙니다.');
  const victim = cmd.part === 'turn' ? active.find((e) => e.kind === 'turn' && e.scoreId === target.id) : target;
  if (!victim) return fail(state, 'nothing_to_cancel', '취소할 회전 추가 득점이 없습니다.');
  return record(state, [{ kind: 'cancel', round: victim.round, targetId: victim.id, reason: cmd.reason }], now, { undoable: true });
}

/** 미인정 입력을 득점으로 인정(F-54 ③ — 부심 소집 뒤 주심이 인정, C-113). */
function accept(state, cmd, now) {
  if (!SCORING_PHASES.has(state.phase)) return fail(state, 'invalid_phase', '지금은 점수를 고칠 수 없습니다.');
  if (!isText(cmd.reason)) return fail(state, 'invalid', '정정 사유를 골라야 합니다.');
  const target = state.events.find((e) => e.id === cmd.eventId && e.kind === 'unrecognized');
  if (!target) return fail(state, 'invalid', '미인정 입력이 아닙니다.');
  const active = activeEvents(state.events);
  if (active.some((e) => e.from === target.id)) return fail(state, 'conflict', '이미 인정한 입력입니다.');
  const base = { round: target.round, color: target.color, from: target.id, reason: cmd.reason };
  if (TECHS.has(target.button)) {
    const group = target.groupId ? { groupId: target.groupId } : {}; // 같은 묶음의 회전도 이어서 인정할 수 있게
    return record(state, [{ kind: 'score', ...base, ...group, tech: target.button, turn: false, source: 'accepted' }], now, { undoable: true });
  }
  const score = active.find((e) => e.kind === 'score' && e.groupId !== undefined && e.groupId === target.groupId
    && e.round === target.round && e.color === target.color);
  if (!score) return fail(state, 'invalid', '회전을 더할 득점이 없습니다.');
  return record(state, [{ kind: 'turn', ...base, scoreId: score.id, source: 'accepted' }], now, { undoable: true });
}

// ── 득점 입력 ─────────────────────────────────────────────────────────

function pressCommand(state, cmd, now) {
  if (state.settings.solo) return fail(state, 'solo_mode', '기록원 직접 입력 중에는 부심 누름을 받지 않습니다.');
  if (!Number.isInteger(cmd.seat) || cmd.seat < 1 || cmd.seat > state.settings.judges) {
    return fail(state, 'invalid_seat', '이 경기에 없는 자리입니다.');
  }
  if (!isColor(cmd.color) || !Number.isFinite(cmd.pressedAt)) return fail(state, 'invalid', '누름 정보가 올바르지 않습니다.');
  const notify = (reason) => ok(state, [{ type: 'notify', seat: cmd.seat, reason, pressId: cmd.id }]);
  // 받은 시각은 기기가 보낸 값을 믿지 않고 서버 시각(now)을 쓴다 — 꾸민 시각으로 늦은 입력 검사를 피하거나 묶음을 열어 두지 못하게.
  if (now - cmd.pressedAt > RULE.LATE_MS) return notify('late');
  const at = Math.min(cmd.pressedAt, now);
  const grace = state.preset.windowMs + (cmd.button === 'turn' ? state.preset.turnWindowMs : 0);
  const open = (state.phase === 'round' || state.phase === 'round-end') && acceptsAt(state.runs, at, grace);
  if (!open) return notify('closed');
  const j = judgePress(state.judging, { ...cmd, receivedAt: now });
  if (j.events.some((e) => e.type === 'rejected' && e.reason === 'invalid')) return fail(state, 'invalid', '모르는 버튼입니다.');
  return applyJudgingEvents({ ...state, judging: j.state }, j.events, now);
}

function applyJudgingEvents(state, events, now) {
  return events.reduce((acc, e) => chain(acc, (s) => judgingEvent(s, e, now)), ok(state));
}

function judgingEvent(state, e, now) {
  const round = state.round;
  if (e.type === 'recognized') {
    return record(state, [{ kind: 'score', round, color: e.color, tech: e.tech, turn: false, source: 'judges', seats: e.seats, groupId: e.groupId }], now);
  }
  if (e.type === 'turn') {
    const score = activeEvents(state.events).find((x) => x.kind === 'score' && x.groupId === e.groupId && x.round === round && x.color === e.color);
    return score ? record(state, [{ kind: 'turn', round, color: e.color, scoreId: score.id, source: 'judges', seats: e.seats, groupId: e.groupId }], now) : ok(state);
  }
  if (e.type === 'unrecognized') {
    const r = append(state, { kind: 'unrecognized', round, color: e.color, button: e.button, seats: e.seats, groupId: e.groupId, pressedAt: e.at }, now);
    return { state: r.state, out: r.out };
  }
  if (e.type === 'rejected') return ok(state, [{ type: 'notify', seat: e.seat, reason: e.reason, pressId: e.pressId }]);
  return ok(state); // merged — 같은 누름(J-10)
}

/** 간이 모드(F-59, J-11) — 운영자의 입력은 누르는 즉시 인정한다. */
function soloScore(state, cmd, now) {
  if (!state.settings.solo) return fail(state, 'not_solo', '기록원 직접 입력 상태가 아닙니다.');
  if (state.phase !== 'round' && state.phase !== 'round-end') return fail(state, 'invalid_phase', '라운드 중에만 득점을 넣을 수 있습니다.');
  if (!isColor(cmd.color) || !TECHS.has(cmd.tech)) return fail(state, 'invalid', '득점 내용이 올바르지 않습니다.');
  const base = { round: state.round, color: cmd.color, tech: cmd.tech, source: 'solo' };
  return record(state, scoreFields(base, cmd.turn === true), now, { undoable: true });
}

// ── 라운드·경기 확정 ──────────────────────────────────────────────────

const winners = (state) => [...state.rounds].sort((a, b) => a.round - b.round).map((r) => r.winner);

const roundSuggestion = (state, round, endedBy) =>
  decideRound(tallyOf(state, round), state.preset, { timeUp: endedBy === 'time' });

/** 승자 고르기 — 제시를 따르거나, 선언으로 고치거나(R-32), 양쪽 감점 한도면 승자 없음(R-22). */
function chooseWinner(cmd, suggestion) {
  if (Object.hasOwn(cmd, 'winner')) {
    if (cmd.winner === null) return suggestion?.reason === 'both-penalty' ? { winner: null } : { error: 'invalid' };
    return isColor(cmd.winner) ? { winner: cmd.winner } : { error: 'invalid' };
  }
  return suggestion?.outcome === 'winner' ? { winner: suggestion.winner } : { error: 'declaration_required' };
}

/**
 * 확정할 라운드 — 끝난 지금 라운드, 또는 고쳐서 다시 확정해야 하는 지난 라운드. 지난 라운드의 재확정은
 * 라운드 끝·휴식·경기 종료 단계에서만 받는다(라운드가 도는 중에는 받지 않는다).
 */
function confirmTarget(state, cmd) {
  const currentOpen = state.phase === 'round-end' && !state.rounds.some((r) => r.round === state.round);
  if (currentOpen && (cmd.round === undefined || cmd.round === state.round)) return { round: state.round, endedBy: state.endedBy };
  if (!STALE_CONFIRM_PHASES.has(state.phase)) return null;
  const stale = state.rounds.filter((r) => isStale(state, r) && (cmd.round === undefined || r.round === cmd.round));
  return stale.length === 0 ? null : { round: stale[0].round, endedBy: stale[0].endedBy };
}

function confirmRound(state, cmd, now) {
  const target = confirmTarget(state, cmd);
  if (!target) return fail(state, 'invalid_phase', '확정할 라운드가 없습니다.');
  if (target.round === state.round && state.phase === 'round-end' && !state.settled) {
    return fail(state, 'settling', '집계 중입니다. 잠시 뒤에 확정해 주십시오.');
  }
  const suggestion = roundSuggestion(state, target.round, target.endedBy);
  const chosen = chooseWinner(cmd, suggestion);
  if (chosen.error === 'declaration_required') return fail(state, 'declaration_required', '주심이 선언한 승자를 입력해야 합니다.');
  if (chosen.error) return fail(state, 'invalid', '승자 입력이 올바르지 않습니다.');
  const suggested = suggestion?.outcome === 'winner' ? suggestion.winner : null;
  const reason = suggested !== null && chosen.winner === suggested ? suggestion.reason : 'declared';
  const entry = { round: target.round, winner: chosen.winner, reason, endedBy: target.endedBy, basis: tallyKey(state, target.round) };
  const prev = { phase: state.phase, rounds: state.rounds, rest: state.rest, restStartedAt: state.restStartedAt, restWarned: state.restWarned };
  const rounds = [...state.rounds.filter((r) => r.round !== target.round), entry];
  const undo = [...state.undo, { op: 'confirm-round', round: target.round, prev }];
  const fields = { kind: 'round', round: target.round, winner: chosen.winner, reason, suggested, overridden: suggested !== null && chosen.winner !== suggested };
  const r = append({ ...state, rounds, undo }, fields, now);
  return { state: afterRounds(r.state, now), out: r.out };
}

/**
 * 확정 뒤의 단계 — 지금 라운드가 확정돼 있을 때만 정한다. 2선승·선언 요구면 경기 종료 단계, 아니면 휴식.
 * 다시 확정해야 하는 라운드가 남아 있으면 다음 라운드 시작과 최종점수승 확정이 막힌다(startNextRound, matchChoice).
 */
function afterRounds(state, now) {
  if (!state.rounds.some((r) => r.round === state.round)) return state;
  if (decideMatch(winners(state)).outcome !== 'next') return { ...state, phase: 'match-end', rest: null };
  return state.phase === 'rest' ? state : startRest(state, now);
}

/** 휴식 시계는 라운드가 끝난 시각부터 잰다(T-05) — R-24 의 5초 경계도 그 시각이 기준이다. */
function startRest(state, now) {
  const endedAt = lastRunEnd(state);
  const left = Math.max(0, state.preset.restMs - Math.max(0, now - endedAt));
  return { ...state, phase: 'rest', rest: startTimer(createTimer(left), now), restStartedAt: endedAt, restWarned: left === 0 };
}

/** 경기 결과 고르기(F-57). 최종점수승은 경기 종료 단계에서만, 제시된 승자와 같거나 선언 요구일 때. */
function matchChoice(state, cmd) {
  const suggestion = state.phase === 'match-end' ? decideMatch(winners(state)) : null;
  const wantsPtf = cmd.resultType === undefined || cmd.resultType === 'PTF';
  if (wantsPtf && hasStale(state)) return { error: 'round_unconfirmed' };
  if (cmd.resultType === undefined) {
    return suggestion?.outcome === 'winner' ? { resultType: 'PTF', winner: suggestion.winner } : { error: 'declaration_required' };
  }
  if (WIN_TYPES.has(cmd.resultType) && isColor(cmd.winner)) {
    const ptfOk = suggestion !== null && (suggestion.outcome !== 'winner' || suggestion.winner === cmd.winner);
    return cmd.resultType !== 'PTF' || ptfOk ? { resultType: cmd.resultType, winner: cmd.winner } : { error: 'invalid' };
  }
  if (NO_WINNER_TYPES.has(cmd.resultType) && cmd.winner === null) return { resultType: cmd.resultType, winner: null };
  return { error: 'invalid' };
}

function confirmMatch(state, cmd, now) {
  const choice = matchChoice(state, cmd);
  if (choice.error === 'declaration_required') return fail(state, 'declaration_required', '경기 결과 유형과 승자를 입력해야 합니다.');
  if (choice.error === 'round_unconfirmed') return fail(state, 'round_unconfirmed', '고친 라운드를 다시 확정해야 합니다.');
  const noteOk = cmd.note === undefined || cmd.note === null || isText(cmd.note);
  if (choice.error || !noteOk) return fail(state, 'invalid', '경기 결과 입력이 올바르지 않습니다.');
  const note = isText(cmd.note) ? cmd.note.trim() : null;
  const stopped = {
    ...state, clock: stopTimer(state.clock, now), runs: closeRuns(state.runs, now),
    kyeshi: state.kyeshi && stopTimer(state.kyeshi, now), rest: state.rest && stopTimer(state.rest, now),
  };
  const prev = { phase: state.phase, restRunning: Boolean(state.rest && isRunning(state.rest)) };
  const next = { ...stopped, phase: 'final', result: { ...choice, note, at: now }, undo: [...state.undo, { op: 'confirm-match', prev }] };
  const logged = isRunning(state.clock)
    ? append(next, { kind: 'clock', round: state.round, action: 'stop', remainingMs: stopped.clock.remainingMs }, now)
    : ok(next);
  return chain(logged, (s) => append(s, { kind: 'match', round: state.round, ...choice, note }, now));
}

// ── 되돌리기·설정 ─────────────────────────────────────────────────────

/** 직전 조작을 취소한다(F-58) — 감점·정정·간이 득점은 취소 이벤트로, 확정은 단계를 되돌려서. */
function undo(state, cmd, now) {
  const entry = state.undo[state.undo.length - 1];
  if (!entry) return fail(state, 'nothing_to_undo', '되돌릴 조작이 없습니다.');
  const popped = { ...state, undo: state.undo.slice(0, -1) };
  if (entry.op === 'confirm-match') {
    const rest = entry.prev.restRunning ? startTimer(popped.rest, now) : popped.rest; // 멈춰 둔 휴식 시계를 다시 돌린다
    return append({ ...popped, phase: entry.prev.phase, result: null, rest }, { kind: 'match', round: state.round, action: 'undo' }, now);
  }
  if (entry.op === 'confirm-round') {
    return append({ ...popped, ...entry.prev, settled: true }, { kind: 'round', round: entry.round, action: 'undo' }, now);
  }
  const fields = entry.ids.map((id) => {
    const target = state.events.find((e) => e.id === id);
    return { kind: 'cancel', round: target.round, targetId: id, reason: 'undo' };
  });
  return record(popped, fields, now);
}

/** 간이 모드·부심 수·정족수(F-59, F-60) — 시계가 멈추고 판정이 끝난 동안에만(C-31). */
function settings(state, cmd, now) {
  if (isRunning(state.clock)) return fail(state, 'clock_running', '시계를 멈춘 뒤에 바꿀 수 있습니다.');
  if (hasOpen(state.judging)) return fail(state, 'judging_open', '판정이 끝난 뒤에 바꿀 수 있습니다.');
  const judges = cmd.judges ?? state.settings.judges;
  const quorum = cmd.quorum ?? (cmd.judges === undefined ? state.settings.quorum : majority(judges));
  const solo = cmd.solo ?? state.settings.solo;
  const valid = Number.isInteger(judges) && judges >= MIN_JUDGES && judges <= MAX_JUDGES
    && Number.isInteger(quorum) && quorum >= majority(judges) && quorum <= judges && typeof solo === 'boolean';
  if (!valid) return fail(state, 'invalid', '부심 수와 득점 인정 인원이 올바르지 않습니다(인정 인원은 과반 이상).');
  const s = { solo, judges, quorum };
  return append({ ...state, settings: s, judging: carryJudging(state, s) }, { kind: 'settings', round: state.round, ...s }, now);
}

// ── 진입점 ────────────────────────────────────────────────────────────

const HANDLERS = Object.freeze({
  start, stop, adjust, kyeshi, penalty, quick, cancel, accept, undo, settings,
  press: pressCommand, 'solo-score': soloScore, 'confirm-round': confirmRound, 'confirm-match': confirmMatch, 'skip-rest': skipRest,
});

/** 명령 하나를 적용한다. 먼저 밀린 알람을 처리하고, 거부되면 상태를 바꾸지 않고 error 를 돌려준다. */
export function apply(state, command, now, ctx = {}) {
  const type = command && typeof command.type === 'string' ? command.type : null;
  if (!type || !Object.hasOwn(HANDLERS, type)) return fail(state, 'invalid', '알 수 없는 조작입니다.');
  if (state.phase === 'final' && type === 'press') return ok(state, [{ type: 'notify', seat: command.seat, reason: 'closed', pressId: command.id }]);
  if (state.phase === 'final' && type !== 'undo') return fail(state, 'match_final', '이미 끝난 경기입니다.');
  const caught = tick(state, now);
  const r = HANDLERS[type](caught.state, command, now, ctx);
  if (r.error) return fail(state, r.error.code, r.error.message);
  return { state: r.state, out: [...caught.out, ...r.out] };
}

/** 알람 처리: 시계 만료(T-03) → 판정 마감(J-04) → 집계 마감(J-08) → 휴식 알림(T-05). */
export function tick(state, now) {
  if (state.phase === 'final') return ok(state);
  let r = ok(state);
  if (state.phase === 'round' && isRunning(state.clock) && remainingAt(state.clock, now) === 0) {
    r = endRound(state, expiresAt(state.clock), 'time', 'buzzer');
  }
  r = chain(r, (s) => {
    const j = judgeTick(s.judging, now);
    return applyJudgingEvents({ ...s, judging: j.state }, j.events, now);
  });
  r = chain(r, (s) => {
    const done = s.phase === 'round-end' && !s.settled && now > settleAt(s) && !hasOpen(s.judging);
    return ok(done ? { ...s, settled: true } : s);
  });
  return chain(r, (s) => restTick(s, now));
}

function restTick(state, now) {
  if (state.phase !== 'rest' || !state.rest || !isRunning(state.rest)) return ok(state);
  const left = remainingAt(state.rest, now);
  if (left === 0) return ok({ ...state, rest: stopTimer(state.rest, now), restWarned: true }, [{ type: 'sound', sound: 'rest-end' }]);
  if (!state.restWarned && left <= REST_WARNING_MS) return ok({ ...state, restWarned: true }, [{ type: 'sound', sound: 'rest-warning' }]);
  return ok(state);
}

/** 다음 알람 시각. 없으면 null. */
export function nextAlarm(state) {
  if (state.phase === 'final') return null;
  const times = [];
  if (state.phase === 'round' && isRunning(state.clock)) times.push(expiresAt(state.clock));
  const deadline = nextDeadline(state.judging);
  if (deadline !== null) times.push(deadline);
  if (state.phase === 'round-end' && !state.settled && !hasOpen(state.judging)) times.push(settleAt(state) + 1);
  if (state.phase === 'rest' && state.rest && isRunning(state.rest)) {
    const end = expiresAt(state.rest);
    times.push(state.restWarned ? end : end - REST_WARNING_MS);
  }
  return times.length === 0 ? null : Math.min(...times);
}

function suggestionOf(state) {
  if (state.phase === 'round-end') return state.settled ? roundSuggestion(state, state.round, state.endedBy) : null;
  if (state.phase === 'match-end') return decideMatch(winners(state));
  return null;
}

/** 1라운드부터 지금 라운드까지의 점수·감점(라운드 표 C-116, 전광판 휴식·종료 화면 F-22·F-23). */
function roundTallies(state) {
  return Array.from({ length: state.round }, (_, i) => {
    const t = tallyOf(state, i + 1);
    return {
      round: i + 1,
      chung: { score: t.chung.score, penalties: t.chung.penalties }, hong: { score: t.hong.score, penalties: t.hong.penalties },
    };
  });
}

/** 화면에 보낼 값(점수는 여기서 계산해 보낸다 — 화면은 계산하지 않는다, D11). */
export function view(state, now) {
  const t = tallyOf(state);
  const wins = (color) => state.rounds.filter((r) => r.winner === color).length;
  const remainingMs = remainingAt(state.clock, now);
  return {
    id: state.id, phase: state.phase, round: state.round, settings: state.settings,
    remainingMs, running: isRunning(state.clock),
    kyeshiMs: state.kyeshi ? remainingAt(state.kyeshi, now) : null, kyeshiRunning: Boolean(state.kyeshi && isRunning(state.kyeshi)),
    restMs: state.phase === 'rest' && state.rest ? remainingAt(state.rest, now) : null,
    settling: state.phase === 'round-end' && !state.settled,
    suggestion: suggestionOf(state),
    passiveAllowed: (state.phase === 'round' || state.phase === 'round-end') && canUsePassive(state.preset, remainingMs),
    chung: { score: t.chung.score, penalties: t.chung.penalties, wins: wins('chung') },
    hong: { score: t.hong.score, penalties: t.hong.penalties, wins: wins('hong') },
    tallies: roundTallies(state),
    rounds: [...state.rounds].sort((a, b) => a.round - b.round).map((r) => {
      const { basis, ...shown } = r;
      return { ...shown, stale: isStale(state, r), suggestion: roundSuggestion(state, r.round, r.endedBy) };
    }),
    result: state.result,
  };
}
