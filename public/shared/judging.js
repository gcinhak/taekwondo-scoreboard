// 다중 심판 득점 인정(PRD §7.3 J-01~J-14). 순수 모듈 — 시각은 모두 서버 시각 밀리초이고 인자로 받는다.
// 누름 { id, seat, color, button, pressedAt, receivedAt } 하나를 넣으면 새 상태와 이벤트를 돌려준다.
//   recognized — 묶음이 정족수에 닿아 기본 점수 인정(J-02)       turn — 회전 표시가 정족수에 닿아 두 배(J-03)
//   unrecognized — 정족수에 못 미친 입력(J-04)                    rejected — 늦게 도착(J-13)·형식 오류
//   merged — 재입력 최소 간격 안의 같은 누름(J-10)
// 묶음은 누른 시각의 폭(가장 이른 ~ 가장 늦은)이 인정 창 이하인 같은 색·같은 부위 입력이다(구현 결정 K2).
// 경계값은 포함한다(J-14) — 마감 시각에 정확히 도착한 입력도 받으므로 마감은 그 시각이 '지난 뒤'에 한다.
import { RULE } from './preset.js';

const PARTS = new Set(['head', 'body', 'punch']);
const KICKS = new Set(['head', 'body']);
const RECENT_HORIZON_MS = 5_000; // 재입력 비교에 쓰는 최근 누름 보관 기간

/** @param {{quorum:number, windowMs:number, turnWindowMs:number, repeatMs:number}} config */
export function createJudging({ quorum, windowMs, turnWindowMs, repeatMs }) {
  return { config: { quorum, windowMs, turnWindowMs, repeatMs }, groups: [], marks: [], pendingTurns: [], recent: [], counter: 0 };
}

const baseDeadline = (g, c) => g.minAt + c.windowMs + RULE.LATE_MS;
const turnDeadline = (minAt, c) => minAt + c.turnWindowMs + RULE.LATE_MS;
const pendingDeadline = (t) => t.at + RULE.TURN_PREPRESS_MS + RULE.LATE_MS;
const wantsTurn = (g) => g.recognizedAt !== null && KICKS.has(g.part) && !g.turnAwarded;
const closeAt = (g, c) => (wantsTurn(g) ? Math.max(baseDeadline(g, c), turnDeadline(g.minAt, c)) : baseDeadline(g, c));
const passed = (deadline, now) => now > deadline;
const seatsOf = (votes) => votes.map((v) => v.seat).sort();
const turnVotes = (g, c) => g.votes.filter((v) => v.turnAt !== null && v.turnAt - g.minAt <= c.turnWindowMs);
const replaceGroup = (groups, next) =>
  (groups.some((g) => g.id === next.id) ? groups.map((g) => (g.id === next.id ? next : g)) : [...groups, next]);
const pick = (items, better) => items.reduce((best, x) => (best === null || better(x, best) ? x : best), null);

/** 누름 하나를 처리한다. 입력 상태는 바꾸지 않는다. */
export function press(state, input) {
  const { id, seat, color, button, pressedAt, receivedAt } = input;
  const base = { pressId: id, seat, color, button, at: receivedAt };
  const wellFormed = (PARTS.has(button) || button === 'turn') && Number.isFinite(pressedAt) && Number.isFinite(receivedAt);
  if (!wellFormed) return { state, events: [{ type: 'rejected', reason: 'invalid', ...base }] };
  if (receivedAt - pressedAt > RULE.LATE_MS) return { state, events: [{ type: 'rejected', reason: 'late', ...base }] };
  const at = Math.min(pressedAt, receivedAt); // 누른 시각이 받은 시각보다 뒤면 받은 시각(J-12)
  if (isRepeat(state, seat, color, button, at)) return { state, events: [{ type: 'merged', ...base, at }] };
  const next = { ...state, recent: [...state.recent, { seat, color, button, at }] };
  const p = { pressId: id, seat, color, at, now: receivedAt };
  return button === 'turn' ? pressTurn(next, p) : pressPart(next, { ...p, part: button });
}

function isRepeat(state, seat, color, button, at) {
  return state.recent.some((r) => r.seat === seat && r.color === color && r.button === button
    && Math.abs(r.at - at) <= state.config.repeatMs);
}

/** 그 부심이 아직 들지 않은 묶음 가운데 가장 먼저 열린 것(J-01). */
function findGroup(groups, p, windowMs) {
  const candidates = groups.filter((g) => g.color === p.color && g.part === p.part
    && !g.votes.some((v) => v.seat === p.seat)
    && Math.max(g.maxAt, p.at) - Math.min(g.minAt, p.at) <= windowMs);
  return pick(candidates, (g, best) => g.minAt < best.minAt);
}

function pressPart(state, p) {
  const { config } = state;
  const found = findGroup(state.groups, p, config.windowMs);
  const counter = found ? state.counter : state.counter + 1;
  const start = found ?? {
    id: `g${counter}`, color: p.color, part: p.part, minAt: p.at, maxAt: p.at, votes: [], recognizedAt: null, turnAwarded: false,
  };
  const minAt = Math.min(start.minAt, p.at);
  const pending = KICKS.has(p.part) ? findPendingTurn(state.pendingTurns, p, minAt, config) : null;
  const vote = { seat: p.seat, pressId: p.pressId, at: p.at, turnAt: pending ? pending.at : null };
  const group = { ...start, minAt, maxAt: Math.max(start.maxAt, p.at), votes: [...start.votes, vote] };
  const { group: evaluated, events } = evaluate(group, config, p.now);
  const pendingTurns = pending ? state.pendingTurns.filter((t) => t !== pending) : state.pendingTurns;
  return { state: { ...state, counter, pendingTurns, groups: replaceGroup(state.groups, evaluated) }, events };
}

/** 이 발차기에 붙을, 먼저(0.3초 안쪽) 또는 뒤이어 눌렸지만 먼저 도착한 회전 표시(J-03, K3). */
function findPendingTurn(pendingTurns, p, minAt, config) {
  const matches = pendingTurns.filter((t) => t.seat === p.seat && t.color === p.color
    && t.at >= p.at - RULE.TURN_PREPRESS_MS && t.at - minAt <= config.turnWindowMs);
  return pick(matches, (t, best) => t.at < best.at);
}

/** 정족수에 닿은 순간 인정한다 — 창이 끝나기를 기다리지 않는다(J-02). */
function evaluate(group, config, now) {
  const events = [];
  let g = group;
  if (g.recognizedAt === null && g.votes.length >= config.quorum) {
    g = { ...g, recognizedAt: now };
    events.push({ type: 'recognized', groupId: g.id, color: g.color, tech: g.part, seats: seatsOf(g.votes), at: now });
  }
  const turned = turnVotes(g, config);
  if (wantsTurn(g) && turned.length >= config.quorum) {
    g = { ...g, turnAwarded: true };
    events.push({ type: 'turn', groupId: g.id, color: g.color, tech: g.part, seats: seatsOf(turned), at: now });
  }
  return { group: g, events };
}

function pressTurn(state, p) {
  const target = findTurnTarget(state, p);
  if (!target) {
    const pending = { pressId: p.pressId, seat: p.seat, color: p.color, at: p.at };
    return { state: { ...state, pendingTurns: [...state.pendingTurns, pending] }, events: [] };
  }
  if (target.mark) return attachToMark(state, target.mark, p);
  const votes = target.group.votes.map((v) => (v.seat === p.seat ? { ...v, turnAt: p.at } : v));
  const { group, events } = evaluate({ ...target.group, votes }, state.config, p.now);
  return { state: { ...state, groups: replaceGroup(state.groups, group) }, events };
}

/**
 * 이미 닫힌 묶음의 발차기에 붙는 회전 표시. 인정·가산까지 끝난 묶음이면 흡수되고,
 * 미인정 묶음이면 미인정 회전으로 남긴다.
 */
function attachToMark(state, mark, p) {
  const marks = state.marks.map((m) => (m === mark ? { ...m, turnAt: p.at } : m));
  const events = mark.recognized ? [] : [{
    type: 'unrecognized', groupId: mark.groupId, color: mark.color, button: 'turn', seats: [p.seat], at: mark.closedAt,
  }];
  return { state: { ...state, marks }, events };
}

/**
 * 회전 표시가 붙을 발차기(J-03, 구현 결정 K3) — 누른 시각만으로 정한다.
 * ① 그 부심·그 색이 이 회전보다 앞서(같은 때 포함) 누른 가장 최근 발차기. 회전 인정 창 안이고 아직 회전이 없어야 한다.
 * ② 없으면 0.3초 안에 뒤이어 눌렸고 이미 도착한 발차기. ③ 둘 다 없으면 null(기다린다).
 * 닫힌 묶음의 발차기도 회전 인정 창이 끝날 때까지 후보로 남긴다(marks) — 도착 지연에 따라 결과가 바뀌지 않게.
 */
function findTurnTarget(state, p) {
  const { config } = state;
  const fromGroups = state.groups
    .filter((g) => g.color === p.color && KICKS.has(g.part))
    .flatMap((g) => g.votes.filter((v) => v.seat === p.seat).map((v) => ({ group: g, at: v.at, turnAt: v.turnAt, minAt: g.minAt })));
  const fromMarks = state.marks
    .filter((m) => m.color === p.color && m.seat === p.seat)
    .map((m) => ({ mark: m, at: m.at, turnAt: m.turnAt, minAt: m.minAt }));
  const kicks = [...fromGroups, ...fromMarks];
  const usable = (k) => k.turnAt === null && p.at - k.minAt <= config.turnWindowMs;
  const latest = pick(kicks.filter((k) => k.at <= p.at), (k, best) => k.at > best.at);
  if (latest && usable(latest)) return latest;
  const following = kicks.filter((k) => k.at > p.at && k.at - p.at <= RULE.TURN_PREPRESS_MS && usable(k));
  return pick(following, (k, best) => k.at < best.at);
}

/** 시간을 흘려 마감이 지난 묶음과 기다리던 회전 표시를 정리한다. */
export function tick(state, now) {
  const { config } = state;
  const closing = state.groups.filter((g) => passed(closeAt(g, config), now));
  const expired = state.pendingTurns.filter((t) => passed(pendingDeadline(t), now));
  const events = [
    ...closing.flatMap((g) => closingEvents(g, config)),
    ...expired.map((t) => ({
      type: 'unrecognized', groupId: null, color: t.color, button: 'turn', seats: [t.seat], at: t.at + RULE.TURN_PREPRESS_MS,
    })),
  ];
  const marks = [...state.marks, ...closing.flatMap((g) => marksOf(g, config))]
    .filter((m) => !passed(turnDeadline(m.minAt, config), now));
  const next = {
    ...state,
    groups: state.groups.filter((g) => !closing.includes(g)),
    marks,
    pendingTurns: state.pendingTurns.filter((t) => !expired.includes(t)),
    recent: state.recent.filter((r) => r.at > now - RECENT_HORIZON_MS),
  };
  return { state: next, events };
}

/** 닫힌 발차기 묶음의 표 — 늦게 도착하는 회전 표시가 붙을 곳을 누른 시각으로 정하는 데 쓴다. */
function marksOf(g, config) {
  if (!KICKS.has(g.part)) return [];
  const recognized = g.recognizedAt !== null;
  const closedAt = g.minAt + (recognized ? config.turnWindowMs : config.windowMs);
  return g.votes.map((v) => ({
    groupId: g.id, color: g.color, seat: v.seat, at: v.at, turnAt: v.turnAt, minAt: g.minAt, recognized, closedAt,
  }));
}

function closingEvents(g, config) {
  const turned = turnVotes(g, config);
  const turnEvent = (at) => ({ type: 'unrecognized', groupId: g.id, color: g.color, button: 'turn', seats: seatsOf(turned), at });
  if (g.recognizedAt === null) {
    const kick = { type: 'unrecognized', groupId: g.id, color: g.color, button: g.part, seats: seatsOf(g.votes), at: g.minAt + config.windowMs };
    return turned.length === 0 ? [kick] : [kick, turnEvent(kick.at)];
  }
  if (!wantsTurn(g) || turned.length === 0) return [];
  return [turnEvent(g.minAt + config.turnWindowMs)];
}

/** 열린 묶음이나 기다리는 회전 표시가 있는지 — 라운드 승자 계산은 이것이 끝난 뒤에 한다(J-08). */
export const hasOpen = (state) => state.groups.length > 0 || state.pendingTurns.length > 0;

/** 다음에 tick 해야 할 서버 시각(알람용 — 마감이 지난 첫 밀리초). 없으면 null. */
export function nextDeadline(state) {
  const times = [...state.groups.map((g) => closeAt(g, state.config)), ...state.pendingTurns.map(pendingDeadline)];
  return times.length === 0 ? null : Math.min(...times) + 1;
}

/**
 * 받는 시간(J-07): 라운드 시계가 가던 동안과 멈춘 직후 유예 안에 누른 입력만 받는다.
 * @param {{start:number, end:number|null}[]} runs 이번 라운드에서 시계가 간 구간들(end=null 은 지금도 가는 중)
 */
export function acceptsAt(runs, pressedAt, graceMs) {
  return runs.some((r) => pressedAt >= r.start && (r.end === null || pressedAt <= r.end + graceMs));
}
