// 명단으로 대진 짜기(PRD F-09, C-136·C-137 — 2026-12-02 사용자 요청). 순수 모듈 — 관리 화면이 미리보기를 만들고, 서버는 넣을 때 다시 검사한다.
// 부문 = 학년 × 성별, 체급 = 부문마다 몸무게 순 인원 균등 N개(2명이 안 되면 줄인다), 체급마다 토너먼트(부전승은 2회전에 미리, 같은 소속은
// 1회전에서 되도록 피함, 두 준결승이 모두 경기면 3·4위전), 코트는 체급 단위로 경기 수가 고르게. 경기는 key 와 다음 경기 연결(next·loserNext)을 갖는다.
// 체급은 1회전 자리(slots)를 들고, 경기 목록은 늘 자리에서 다시 만든다(arrange) — 미리보기의 자리 바꾸기·코트 바꾸기(C-140)도 같은 길.
// 3·4위전은 대진 전체에서 넣거나 뺀다(thirdPlace, C-141). 개인전은 체급별 토너먼트 대신 몸무게 순 4명 조 토너먼트로도 짠다(format, C-143). 단체전(C-142)은 팀(roster.js teamsOf)이 선수 자리에 서는 체급 없는 부문 토너먼트다.

import { MATCH_COLUMNS, TEXT_MAX as DIVISION_MAX, nextNumber } from './match-list.js';
import { MIXED_SEX, teamsOf } from './roster.js';
import { classLabels, classOfWeight, tableOf } from './weight-classes.js';

const SHUFFLE_TRIES = 200;
const SEX_ORDER = Object.freeze({ 남자: 0, 여자: 1, [MIXED_SEX]: 2 });
export const THIRD_PLACE = '3·4위전';
export const TEAM_EVENT = '단체전';
export { ROSTER_COLUMNS, parseRoster, rosterBook } from './roster.js';

const gradeNumber = (g) => Number(/\d+/.exec(g)?.[0] ?? Number.MAX_SAFE_INTEGER);
const shuffled = (list, rand) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** 부문(학년 × 성별) — 학년 숫자 순, 남자 → 여자 → 혼성. */
function divisionsOf(players) {
  const groups = new Map();
  for (const p of players) {
    const key = `${p.grade} ${p.sex}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => gradeNumber(a[0].grade) - gradeNumber(b[0].grade) || a[0].grade.localeCompare(b[0].grade, 'ko') || SEX_ORDER[a[0].sex] - SEX_ORDER[b[0].sex])
    .map(([division, members]) => ({ division, members: [...members].sort((x, y) => x.weight - y.weight) }));
}

/** 몸무게 순 인원 균등 체급 — 가벼운 체급이 한 명 더. 이름은 경계 몸무게(-52kg, 마지막은 +), 하나뿐이면 부문 이름. */
function classesOf({ division, members }, wanted) {
  const count = Math.min(wanted, Math.floor(members.length / 2));
  const base = Math.floor(members.length / count);
  const extra = members.length % count;
  const groups = [];
  for (let i = 0, at = 0; i < count; i += 1) {
    const size = base + (i < extra ? 1 : 0);
    groups.push(members.slice(at, at + size));
    at += size;
  }
  const uppers = groups.map((g) => Math.ceil(g.at(-1).weight));
  return groups.map((players, i) => {
    if (count === 1) return { division, label: division, players };
    return { division, label: `${division} ${i < count - 1 ? `-${uppers[i]}kg` : `+${uppers[i - 1]}kg`}`, players };
  });
}

const GROUP_SIZE = 4;
export const FORMATS = Object.freeze({ weight: 'weight', group4: 'group4' });

/** 4명 조의 크기들 — 4명씩, 남으면 3명 조로 채운다(2명·5명은 2명·3+2명). 큰 조가 가벼운 쪽. */
function groupSizes(n) {
  if (n === 2) return [2];
  if (n === 5) return [3, 2];
  const threes = (GROUP_SIZE - (n % GROUP_SIZE)) % GROUP_SIZE;
  return [...Array((n - threes * 3) / GROUP_SIZE).fill(GROUP_SIZE), ...Array(threes).fill(3)];
}

/** 4명 조 토너먼트(C-143) — 부문을 몸무게 순으로 4명씩 나눈 조. 이름은 '9학년 남자 1조'(가벼운 쪽부터). */
function groupsOf({ division, members }) {
  let at = 0;
  return groupSizes(members.length).map((size, i) => {
    const players = members.slice(at, at + size);
    at += size;
    return { division, label: `${division} ${i + 1}조`, players };
  });
}

/** 0..n-1 을 비트 뒤집은 순서로 — 부전승 자리를 대진 양쪽에 고르게 흩는다. */
function spreadOrder(n) {
  const bits = Math.max(1, Math.log2(n));
  return Array.from({ length: n }, (_, i) => i)
    .map((i) => [i, parseInt(i.toString(2).padStart(bits, '0').split('').reverse().join(''), 2)])
    .sort((a, b) => a[1] - b[1]).map(([i]) => i);
}

const roundName = (players) => ({ 2: '결승', 4: '준결승' }[players] ?? `${players}강`);
const sameTeam = (a, b) => Boolean(a.team) && a.team === b.team;

/** 1회전 자리 — 부전승 짝(선수 하나)과 경기 짝. 같은 소속끼리의 경기가 가장 적은 섞음을 고른다. */
function seat(players, size, rand) {
  const pairs = size / 2;
  const byePairs = new Set(spreadOrder(pairs).slice(0, size - players.length));
  let best = null;
  for (let t = 0; t < SHUFFLE_TRIES && best?.clash !== 0; t += 1) {
    const order = shuffled(players, rand);
    let at = 0;
    const slots = Array.from({ length: pairs }, (_, i) => {
      const pair = byePairs.has(i) ? [order[at]] : [order[at], order[at + 1]];
      at += pair.length;
      return pair;
    });
    const clash = slots.filter((p) => p.length === 2 && sameTeam(p[0], p[1])).length;
    if (!best || clash < best.clash) best = { slots, clash };
  }
  return best.slots;
}

/** 한 체급의 토너먼트 경기들 — 1회전 자리(klass.slots)에서 만든다. key 는 `${prefix}-r회전-i`, 3·4위전은 `${prefix}-3rd`. */
function tournament(klass, prefix, thirdPlace) {
  const { slots } = klass;
  const size = slots.length * 2;
  const rounds = Math.log2(size);
  const key = (r, i) => `${prefix}-r${r}-${i}`;
  const blank = { chungName: '', chungTeam: '', hongName: '', hongTeam: '' };
  const fill = (slot, p) => ({ [`${slot}Name`]: p.name, [`${slot}Team`]: p.team });
  const rows = [];   // [회전 번호(1부터), 경기]
  for (let r = 1; r <= rounds; r += 1) {
    const inRound = size / 2 ** r;
    for (let i = 0; i < inRound; i += 1) {
      const next = r < rounds ? { key: key(r + 1, Math.floor(i / 2)), slot: i % 2 === 0 ? 'chung' : 'hong' } : null;
      const base = { key: key(r, i), round: roundName(size / 2 ** (r - 1)), division: klass.label, next, loserNext: null, ...blank };
      if (r > 1) { rows.push([r, base]); continue; }
      const pair = slots[i];
      if (pair.length === 2) rows.push([r, { ...base, ...fill('chung', pair[0]), ...fill('hong', pair[1]) }]);
    }
  }
  // 부전승 선수는 2회전 칸에 미리
  const withByes = rows.map(([r, m]) => {
    if (r !== 2) return [r, m];
    const i = Number(m.key.split('-').at(-1));
    const byes = [[2 * i, 'chung'], [2 * i + 1, 'hong']].filter(([at]) => slots[at]?.length === 1);
    return [r, byes.reduce((acc, [at, slot]) => ({ ...acc, ...fill(slot, slots[at][0]) }), m)];
  });
  const semis = withByes.filter(([r]) => r === rounds - 1).map(([, m]) => m.key);
  const third = thirdPlace && rounds >= 2 && semis.length === 2
    ? [[rounds - 0.5, { key: `${prefix}-3rd`, round: THIRD_PLACE, division: klass.label, next: null, loserNext: null, ...blank }]]
    : [];
  return [...withByes, ...third].map(([r, m]) => {
    const at = third.length ? semis.indexOf(m.key) : -1;
    const loserNext = at >= 0 ? { key: `${prefix}-3rd`, slot: at === 0 ? 'chung' : 'hong' } : m.loserNext;
    return { ...m, loserNext, division: `${m.division} ${m.round}`, order: r, presetId: klass.presetId ?? null };
  });
}

const matchCount = (klass, thirdPlace) => klass.players.length - 1 + (thirdPlace && klass.players.length >= 4 ? 1 : 0);

/** 체급을 코트에 — 경기 수가 많은 체급부터 가장 덜 찬 코트로. 체급마다 courtId 를 붙인 새 목록. */
function assignCourts(classes, courts, thirdPlace, courtLoad = {}) {
  const load = new Map(courts.map((c) => [c.id, courtLoad[c.id] ?? 0]));   // 이미 있는 경기 수(C-157)부터
  const courtOf = new Map();
  [...classes.keys()].sort((a, b) => matchCount(classes[b], thirdPlace) - matchCount(classes[a], thirdPlace)).forEach((i) => {
    const [courtId] = [...load.entries()].sort((a, b) => a[1] - b[1] || courts.findIndex((c) => c.id === a[0]) - courts.findIndex((c) => c.id === b[0]))[0];
    courtOf.set(i, courtId);
    load.set(courtId, load.get(courtId) + matchCount(classes[i], thirdPlace));
  });
  return classes.map((k, i) => ({ ...k, courtId: courtOf.get(i) }));
}

/**
 * 체급(1회전 자리·코트)에서 경기 목록을 다시 만든다. 코트마다 회전 순서로, 같은 회전은 체급을 돌아가며. 경기의 klass 는 체급 순번.
 * @param {{ classes: object[], warnings: string[], thirdPlace?: boolean }} draw
 * @param {{id:string}[]} courts
 */
export function arrange(draw, courts) {
  const built = draw.classes.map((k, i) => ({ courtId: k.courtId, matches: tournament(k, `k${i}`, draw.thirdPlace !== false).map((m) => ({ ...m, klass: i })) }));
  const matches = courts.flatMap((court) => {
    const here = built.filter((k) => k.courtId === court.id);
    const orders = [...new Set(here.flatMap((k) => k.matches.map((m) => m.order)))].sort((a, b) => a - b);
    return orders.flatMap((o) => here.flatMap((k) => k.matches.filter((m) => m.order === o)))
      .map(({ order, ...m }) => ({ ...m, courtId: court.id }));
  });
  return { ...draw, matches };
}

const seated = (klass, rand) => ({ ...klass, slots: seat(klass.players, 2 ** Math.ceil(Math.log2(klass.players.length)), rand) });

const hasWeight = (p) => p.weight !== null && p.weight !== undefined;

/** 체급표가 없는 규칙 — 예전처럼 몸무게 순 인원 균등 체급(또는 4명 조). 몸무게가 없는 선수는 뺀다. */
function evenClasses(group, { wanted, format, warnings }) {
  const members = group.members.filter(hasWeight);
  if (members.length < group.members.length) warnings.push(`${group.division}: 규칙에 체급표가 없어 몸무게가 없는 ${group.members.length - members.length}명을 뺐습니다.`);
  if (members.length < 2) { warnings.push(`${group.division}: 선수가 1명뿐이라 경기가 없습니다.`); return []; }
  const sorted = { ...group, members };
  return format === FORMATS.group4 ? groupsOf(sorted) : classesOf(sorted, wanted);
}

/** 체급 안 4명 조(C-143·C-154) — 몸무게가 모두 있으면 몸무게 순, 아니면 섞어서. 조가 하나면 조 번호 없이. */
function groupsInClass(division, label, members, rand) {
  const ordered = members.every(hasWeight) ? [...members].sort((a, b) => a.weight - b.weight) : shuffled(members, rand);
  const sizes = groupSizes(ordered.length);
  let at = 0;
  return sizes.map((size, i) => {
    const players = ordered.slice(at, at + size);
    at += size;
    return { division, label: sizes.length > 1 ? `${division} ${label} ${i + 1}조` : `${division} ${label}`, players };
  });
}

/**
 * 규칙 체급표로 나누기(C-154) — 체급 칸(없으면 몸무게로 정한 체급)마다, 체급표 차례로. 체급별 토너먼트는 체급마다 대진 하나, 4명 조는 체급 안에서 4명씩.
 * 표에 없는 체급(invalid)·한 명뿐인 체급(single)의 선수는 빠진 선수(excluded)로 — 미리보기에서 체급을 고쳐 넣으면(overrides: 줄 번호 → 체급)
 * 그 체급에서 함께 겨룬다(통합체급 — WT 6.1.1, KTA 제6조. C-156).
 */
function tableClasses(group, table, { format, rand, overrides, excluded }) {
  const labels = classLabels(table);
  const sex = group.members[0].sex;
  const out = (p, label, reason) => excluded.push({ line: p.line, name: p.name, division: group.division, sex, label, reason, choices: labels });
  const byLabel = new Map(labels.map((l) => [l, []]));
  for (const p of group.members) {
    const label = overrides?.[p.line] ?? (p.weightClass || classOfWeight(table, p.weight));
    if (byLabel.has(label)) byLabel.get(label).push(p);
    else out(p, label, 'invalid');
  }
  return [...byLabel].filter(([, members]) => members.length > 0).flatMap(([label, members]) => {
    if (members.length < 2) { out(members[0], label, 'single'); return []; }
    if (format === FORMATS.group4) return groupsInClass(group.division, label, members, rand);
    return [{ division: group.division, label: `${group.division} ${label}`, players: members }];
  });
}

/** 개인전 체급들 — 체급이나 몸무게가 있는 선수만(단체전만 나가는 선수는 둘 다 없다). 경기에는 고른 개인전 규칙(presetId). */
function individualClasses(players, { wanted, format, rand, warnings, rules, presetId, overrides, excluded }) {
  const entrants = players.filter((p) => p.weightClass || hasWeight(p));
  if (entrants.length < players.length) warnings.push(`체급·몸무게가 없는 ${players.length - entrants.length}명은 개인전에서 뺐습니다.`);
  return divisionsOf(entrants).flatMap((group) => {
    const table = tableOf(rules, group.members[0].sex);
    const split = table.length ? tableClasses(group, table, { format, rand, overrides, excluded }) : evenClasses(group, { wanted, format, warnings });
    return split.map((k) => seated({ ...k, kind: 'individual', presetId: presetId ?? null }, rand));
  });
}

/** 단체전 — 부문(학년 × 성별, 섞이면 혼성)마다 팀 토너먼트 하나. 경기에는 고른 단체전 규칙(presetId). */
function teamClasses(players, presetId, rand, warnings) {
  return divisionsOf(teamsOf(players)).flatMap(({ division, members }) => {
    const label = `${division} ${TEAM_EVENT}`;
    if (members.length < 2) { warnings.push(`${label}: 팀이 1개뿐이라 경기가 없습니다.`); return []; }
    return [seated({ division, label, players: members, kind: 'team', presetId }, rand)];
  });
}

/**
 * 명단 → 체급·대진·코트. rand 는 [다시 섞기]마다 새로(시험은 고정 씨앗). events 로 개인전·단체전을 켜고 끄고, thirdPlace 로 3·4위전.
 * format 은 개인전 대진 방식 — 'weight'(체급별 토너먼트, classes 개 체급) 또는 'group4'(4명 조 토너먼트, C-143).
 * @param {{name:string, grade:string, sex:string, weight:number|null, team:string, squad?:string}[]} players
 * rules·presetId 는 개인전 규칙(C-154) — 규칙의 체급표(rules.weightClasses)로 체급을 나누고 경기에 presetId 를 붙인다. 표가 없으면 classes 개로 고르게.
 * @param {{ classes?: number, courts: {id:string, name:string}[], rand?: () => number, thirdPlace?: boolean,
 *   events?: { individual?: boolean, team?: boolean }, teamPresetId?: string|null, format?: 'weight'|'group4',
 *   rules?: { weightClasses?: { male: number[], female: number[] } } | null, presetId?: string|null,
 *   overrides?: Record<number, string>|null, courtLoad?: Record<string, number> }} options
 * overrides — 빠진 선수의 체급 고쳐 넣기(줄 번호 → 체급, C-156). courtLoad — 코트마다 이미 있는 경기 수(C-157): 새 체급은 덜 찬 코트부터.
 */
export function makeDraw(players, {
  classes = 4, courts, rand = Math.random, thirdPlace = true, events = {}, teamPresetId = null, format = FORMATS.weight, rules = null, presetId = null, overrides = null, courtLoad = {},
}) {
  const { individual = true, team = false } = events;
  const warnings = [];
  const excluded = [];   // 개인전에서 빠진 선수(C-156)
  const all = [
    ...(individual ? individualClasses(players, { wanted: Math.max(1, Math.floor(classes)), format, rand, warnings, rules, presetId, overrides, excluded }) : []),
    ...(team ? teamClasses(players, teamPresetId, rand, warnings) : []),
  ];
  return arrange({ classes: assignCourts(all, courts, thirdPlace, courtLoad), warnings, thirdPlace, excluded }, courts);
}

/** 단체전 체급들의 규칙을 바꾼다(대진 미리보기의 '단체전 규칙'). */
export function setTeamPreset(draw, presetId, courts) {
  return arrange({ ...draw, classes: draw.classes.map((k) => (k.kind === 'team' ? { ...k, presetId } : k)) }, courts);
}

/** 한 체급 안에서 두 자리(1회전 짝 pair 의 side 번째)의 선수를 맞바꾼다. 부전승 자리와도 바꿀 수 있다. */
export function swapSeats(draw, classIndex, a, b, courts) {
  const klass = draw.classes[classIndex];
  const who = (p) => klass.slots[p.pair]?.[p.side];
  if (!who(a) || !who(b)) return draw;
  const slots = klass.slots.map((pair, i) => pair.map((player, side) => {
    if (i === a.pair && side === a.side) return who(b);
    if (i === b.pair && side === b.side) return who(a);
    return player;
  }));
  return arrange({ ...draw, classes: draw.classes.map((k, i) => (i === classIndex ? { ...k, slots } : k)) }, courts);
}

/** 체급을 다른 코트로 옮긴다(그 코트의 경기 수는 화면이 보여 준다). */
export function moveClass(draw, classIndex, courtId, courts) {
  if (!courts.some((c) => c.id === courtId)) return draw;
  return arrange({ ...draw, classes: draw.classes.map((k, i) => (i === classIndex ? { ...k, courtId } : k)) }, courts);
}

/**
 * 경기 번호 — 코트 번호 × 100 + 일련번호에서 쓰이지 않은 것부터, 목록 차례대로(서버의 대진 넣기 insertDraw 와 같다). key → 번호.
 * @param {{key:string, courtId:string}[]} matches
 * @param {{id:string, position:number}[]} courts
 * @param {string[]} usedNumbers
 */
export function numberDraw(matches, courts, usedNumbers) {
  const used = new Set(usedNumbers);
  const position = new Map(courts.map((c) => [c.id, c.position]));
  return new Map(matches.map((m) => {
    const number = nextNumber(position.get(m.courtId), used);
    used.add(number);
    return [m.key, number];
  }));
}

/** 부문 끝의 다음 경기 안내 — '(청 = 101 승자, 홍 = 102 승자)', 40자를 넘으면 '(청 101승·홍 102승)', 그래도 넘으면 체급 이름을 줄인다(회전은 남김). */
function noted(m, feeds) {
  if (feeds.length === 0) return m.division;
  const long = ` (${feeds.map((f) => `${f.side} = ${f.number} ${f.who}`).join(', ')})`;
  if (m.division.length + long.length <= DIVISION_MAX) return m.division + long;
  const short = ` (${feeds.map((f) => `${f.side} ${f.number}${f.who.slice(0, 1)}`).join('·')})`;
  if (m.division.length + short.length <= DIVISION_MAX) return m.division + short;
  const label = m.division.slice(0, m.division.length - m.round.length - 1);
  return `${label.slice(0, Math.max(0, DIVISION_MAX - short.length - m.round.length - 1))} ${m.round}${short}`;
}

/**
 * 빈 칸마다 어느 경기의 승자·패자가 오는지 — 경기 key → [{ slot, side: '청'|'홍', number, who: '승자'|'패자' }](청 먼저).
 * @param {{key:string, next:object|null, loserNext:object|null}[]} matches
 * @param {Map<string, string>} numbers numberDraw 의 결과
 */
export function feedsOf(matches, numbers) {
  const feeds = new Map();
  for (const m of matches) {
    for (const [link, who] of [[m.next, '승자'], [m.loserNext, '패자']]) {
      if (!link) continue;
      const feed = { slot: link.slot, side: link.slot === 'chung' ? '청' : '홍', number: numbers.get(m.key), who };
      feeds.set(link.key, [...(feeds.get(link.key) ?? []), feed].sort((a, b) => (a.slot === 'chung' ? -1 : 1) - (b.slot === 'chung' ? -1 : 1)));
    }
  }
  return feeds;
}

/**
 * 대진 → 경기 목록 양식 행(머리글 + 경기, '엑셀·CSV 로 한꺼번에 넣기'로 그대로 올릴 수 있다). 파일로 넣은 경기는 다음 경기 연결이 없어
 * 자동 진출이 되지 않으므로, 빈 칸에는 어느 경기의 승자·패자가 오는지 부문 끝에 적는다. 규칙 칸은 체급의 규칙 이름(개인전 규칙·단체전 규칙 — C-154), 규칙이 없으면 비운다(기본 규칙).
 */
export function drawRows(draw, courts, usedNumbers, presets = []) {
  const numbers = numberDraw(draw.matches, courts, usedNumbers);
  const courtName = new Map(courts.map((c) => [c.id, c.name]));
  const feeds = feedsOf(draw.matches, numbers);
  const ruleName = new Map(presets.map((p) => [p.id, p.name]));
  const rows = draw.matches.map((m) => [
    numbers.get(m.key), courtName.get(m.courtId) ?? '', noted(m, feeds.get(m.key) ?? []), m.chungName, m.chungTeam, m.hongName, m.hongTeam, ruleName.get(m.presetId) ?? '',
  ]);
  return [[...MATCH_COLUMNS], ...rows];
}
