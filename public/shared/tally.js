// 규칙 계산(PRD §5.2~§5.5). 점수는 이벤트의 합이다(F-54) — 점수 숫자를 따로 저장하지 않는다.
// 이벤트: score {id, round, color, tech, turn} · turn {id, round, color, scoreId} · penalty {id, round, color, passive}
//        · cancel {id, targetId}(취소의 취소 = 되돌리기). color 는 'chung'|'hong', 감점의 color 는 받은 쪽이다.
import { RULE } from './preset.js';

export const COLORS = Object.freeze(['chung', 'hong']);
export const opponent = (color) => (color === 'chung' ? 'hong' : 'chung');

const ROUNDS = 3;
const WINS_NEEDED = 2;
// 동점 2단계에서 비교하는 순서(R-31 — 가치가 높은 기술 → 감점으로 얻은 점수)
const TECHNIQUE_ORDER = Object.freeze(['head', 'body', 'punch', 'penaltyPoints']);

/** 취소되지 않은 이벤트(취소 이벤트 자체는 빼고, 입력 순서 유지). 취소가 취소되면 원래 이벤트가 살아난다. */
export function activeEvents(events) {
  const cancelsByTarget = new Map();
  for (const e of events) {
    if (e.kind === 'cancel') cancelsByTarget.set(e.targetId, [...(cancelsByTarget.get(e.targetId) ?? []), e]);
  }
  const memo = new Map();
  const isCancelled = (id) => {
    if (!memo.has(id)) {
      memo.set(id, false); // 순환 방지
      memo.set(id, (cancelsByTarget.get(id) ?? []).some((c) => !isCancelled(c.id)));
    }
    return memo.get(id);
  };
  return events.filter((e) => e.kind !== 'cancel' && !isCancelled(e.id)
    && !(e.kind === 'turn' && isCancelled(e.scoreId)));
}

const emptySide = () => ({ score: 0, penalties: 0, turnPoints: 0, head: 0, body: 0, punch: 0, penaltyPoints: 0 });

export const penaltyValue = (penalty, preset) => (penalty.passive && preset.passiveTwoPoints ? 2 : 1);

/** 주먹에는 회전이 붙지 않는다. */
export const scoreValue = (tech, turned, preset) =>
  preset.points[tech] * (turned && tech !== 'punch' ? preset.points.turnMultiplier : 1);

/**
 * 한 라운드의 점수·감점·동점 자료(라운드마다 0에서 시작 — R-01). 입력 이벤트는 바꾸지 않는다.
 * @returns {{chung: object, hong: object}} 각 {score, penalties, turnPoints, head, body, punch, penaltyPoints}
 */
export function tallyRound(events, round, preset) {
  const active = activeEvents(events).filter((e) => e.round === round);
  const turnedIds = new Set(active.filter((e) => e.kind === 'turn').map((e) => e.scoreId));
  const sides = { chung: emptySide(), hong: emptySide() }; // 이 함수 안에서 새로 만든 누적값
  for (const e of active) {
    if (e.kind === 'score') addScore(sides[e.color], e, turnedIds.has(e.id) || e.turn, preset);
    if (e.kind === 'penalty') addPenalty(sides[e.color], sides[opponent(e.color)], penaltyValue(e, preset));
  }
  return sides;
}

function addScore(side, e, turned, preset) {
  const value = scoreValue(e.tech, turned, preset);
  side.score += value;
  if (turned && e.tech !== 'punch') side.turnPoints += value;
  else side[e.tech] += 1;
}

function addPenalty(penalized, other, value) {
  penalized.penalties += 1;
  other.score += value;
  other.penaltyPoints += value;
}

const win = (winner, reason) => ({ outcome: 'winner', winner, reason });
const leaderOf = (a, b) => (a > b ? 'chung' : 'hong');

/**
 * 라운드 승자 제시(§5.4, 구현 결정 K1). 시간이 남았는데 조기 종료 조건이 없으면 null.
 * reason: penalty | gap | points | tiebreak-turn | tiebreak-technique, 선언 요구: both-penalty | superiority
 */
export function decideRound(tally, preset, { timeUp }) {
  const { chung, hong } = tally;
  const chungOver = chung.penalties >= preset.penaltyLimit;
  const hongOver = hong.penalties >= preset.penaltyLimit;
  if (chungOver && hongOver) return { outcome: 'declare', reason: 'both-penalty' };
  if (chungOver) return win('hong', 'penalty');
  if (hongOver) return win('chung', 'penalty');
  const diff = chung.score - hong.score;
  if (preset.pointGap !== null && Math.abs(diff) >= preset.pointGap) return win(leaderOf(chung.score, hong.score), 'gap');
  if (!timeUp) return null;
  if (diff !== 0) return win(leaderOf(chung.score, hong.score), 'points');
  if (chung.turnPoints !== hong.turnPoints) return win(leaderOf(chung.turnPoints, hong.turnPoints), 'tiebreak-turn');
  const key = TECHNIQUE_ORDER.find((k) => chung[k] !== hong[k]);
  if (key) return win(leaderOf(chung[key], hong[key]), 'tiebreak-technique');
  return { outcome: 'declare', reason: 'superiority' };
}

/**
 * 확정한 라운드 승자 목록('chung'|'hong'|null — 승자 없음 R-44)으로 경기 결과를 제시한다(3전다승제, R-01·R-02).
 */
export function decideMatch(roundWinners) {
  for (const color of COLORS) {
    if (roundWinners.filter((w) => w === color).length >= WINS_NEEDED) return { outcome: 'winner', winner: color, type: 'PTF' };
  }
  if (roundWinners.length < ROUNDS) return { outcome: 'next', round: roundWinners.length + 1 };
  return { outcome: 'declare' };
}

/** 소극적 행위 2점 감점 선택지(R-21) — 남은 10초 이하(만료 뒤 포함)이고 프리셋이 켜 둔 때. */
export const canUsePassive = (preset, remainingMs) =>
  preset.passiveTwoPoints && remainingMs <= RULE.LAST_SECONDS_MS;
