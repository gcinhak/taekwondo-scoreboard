// 명단으로 대진 짜기(PRD F-09, C-136·C-137 — 2026-12-02 사용자 요청). 순수 모듈 — 관리 화면이 미리보기를 만들고, 서버는 넣을 때 다시 검사한다.
// 부문 = 학년 × 성별, 체급 = 부문마다 몸무게 순 인원 균등 N개(2명이 안 되면 줄인다), 체급마다 토너먼트(부전승은 2회전에 미리, 같은 소속은
// 1회전에서 되도록 피함, 두 준결승이 모두 경기면 3·4위전), 코트는 체급 단위로 경기 수가 고르게. 경기는 key 와 다음 경기 연결(next·loserNext)을 갖는다.
// 체급은 1회전 자리(slots)를 들고, 경기 목록은 늘 자리에서 다시 만든다(arrange) — 미리보기의 자리 바꾸기·코트 바꾸기(C-140)도 같은 길.

import { MATCH_COLUMNS, TEXT_MAX as DIVISION_MAX, nextNumber } from './match-list.js';

const COLUMN_NAMES = Object.freeze({
  name: ['이름', '성명'], grade: ['학년'], sex: ['성별'], weight: ['몸무게', '체중'], team: ['소속'], id: ['학번'],
});
const REQUIRED = Object.freeze(['name', 'grade', 'sex', 'weight']);
const TEXT_MAX = 40;
const WEIGHT_MAX = 300;
const SHUFFLE_TRIES = 200;
const SEX = Object.freeze({ 남: '남자', 남자: '남자', m: '남자', male: '남자', 1: '남자', 여: '여자', 여자: '여자', f: '여자', female: '여자', 2: '여자' });
export const ROSTER_COLUMNS = Object.freeze(['이름', '학년', '성별', '몸무게', '소속', '학번']);
export const THIRD_PLACE = '3·4위전';

const cell = (row, i) => (i >= 0 && typeof row[i] === 'string' ? row[i].trim() : '');

/** 머리글 줄과 칸 자리 — 이름·학년·성별·몸무게 칸이 모두 있는 첫 줄. */
function findHeader(rows) {
  for (let r = 0; r < rows.length; r += 1) {
    const cells = rows[r].map((c) => (typeof c === 'string' ? c.trim() : ''));
    const at = Object.fromEntries(Object.entries(COLUMN_NAMES).map(([key, names]) => [key, cells.findIndex((c) => names.includes(c))]));
    if (REQUIRED.every((key) => at[key] >= 0)) return { row: r, at };
  }
  return null;
}

const gradeOf = (text) => (/^\d+$/.test(text) ? `${text}학년` : text);
function sexOf(text, id) {
  const key = text.toLowerCase();
  if (Object.hasOwn(SEX, key)) return SEX[key];   // 'constructor' 같은 객체 속성 이름은 성별이 아니다
  return text === '' && /\d$/.test(id) && Object.hasOwn(SEX, id.at(-1)) ? SEX[id.at(-1)] : null;
}

/** 한 줄 → 선수 또는 오류 문구. */
function readPlayer(row, at, line) {
  const name = cell(row, at.name);
  const grade = gradeOf(cell(row, at.grade));
  const sex = sexOf(cell(row, at.sex), cell(row, at.id));
  const weightText = cell(row, at.weight).replace(/\s*kg$/i, '');
  const weight = Number(weightText);
  const team = cell(row, at.team);
  if (!name) return { line, message: '이름이 비었습니다.' };
  if (!grade) return { line, message: '학년이 비었습니다.' };
  if (!sex) return { line, message: '성별을 알 수 없습니다(남·여, 또는 학번 끝자리 1·2).' };
  if (!weightText || !Number.isFinite(weight) || weight <= 0 || weight > WEIGHT_MAX) return { line, message: '몸무게를 숫자(kg)로 적어 주십시오.' };
  if ([name, grade, team].some((t) => t.length > TEXT_MAX)) return { line, message: `이름·학년·소속은 ${TEXT_MAX}자까지입니다.` };
  return { player: { line, name, grade, sex, weight, team } };
}

/**
 * 명단 행(엑셀·CSV) → 선수와 오류 줄. 머리글 줄로 칸을 찾고(이름·성명, 몸무게·체중), 빈 줄은 건너뛴다. 줄 번호는 1부터.
 * @param {string[][]} rows
 * @returns {{ players: {line:number, name:string, grade:string, sex:'남자'|'여자', weight:number, team:string}[], errors: {line:number|null, message:string}[] }}
 */
export function parseRoster(rows) {
  const header = findHeader(rows);
  if (!header) return { players: [], errors: [{ line: null, message: '머리글 줄(이름·학년·성별·몸무게)을 찾지 못했습니다.' }] };
  const read = rows.slice(header.row + 1)
    .map((row, i) => ({ row, line: header.row + 2 + i }))
    .filter(({ row }) => row.some((c) => typeof c === 'string' && c.trim() !== ''))
    .map(({ row, line }) => readPlayer(row, header.at, line));
  return { players: read.filter((r) => r.player).map((r) => r.player), errors: read.filter((r) => r.message) };
}

const gradeNumber = (g) => Number(/\d+/.exec(g)?.[0] ?? Number.MAX_SAFE_INTEGER);
const shuffled = (list, rand) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** 부문(학년 × 성별) — 학년 숫자 순, 남자 먼저. */
function divisionsOf(players) {
  const groups = new Map();
  for (const p of players) {
    const key = `${p.grade} ${p.sex}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => gradeNumber(a[0].grade) - gradeNumber(b[0].grade) || a[0].grade.localeCompare(b[0].grade, 'ko') || (a[0].sex === '남자' ? -1 : 1))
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
function tournament(klass, prefix) {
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
  const third = rounds >= 2 && semis.length === 2
    ? [[rounds - 0.5, { key: `${prefix}-3rd`, round: THIRD_PLACE, division: klass.label, next: null, loserNext: null, ...blank }]]
    : [];
  return [...withByes, ...third].map(([r, m]) => {
    const at = third.length ? semis.indexOf(m.key) : -1;
    const loserNext = at >= 0 ? { key: `${prefix}-3rd`, slot: at === 0 ? 'chung' : 'hong' } : m.loserNext;
    return { ...m, loserNext, division: `${m.division} ${m.round}`, order: r };
  });
}

const matchCount = (klass) => klass.players.length - 1 + (klass.players.length >= 4 ? 1 : 0);

/** 체급을 코트에 — 경기 수가 많은 체급부터 가장 덜 찬 코트로. 체급마다 courtId 를 붙인 새 목록. */
function assignCourts(classes, courts) {
  const load = new Map(courts.map((c) => [c.id, 0]));
  const courtOf = new Map();
  [...classes.keys()].sort((a, b) => matchCount(classes[b]) - matchCount(classes[a])).forEach((i) => {
    const [courtId] = [...load.entries()].sort((a, b) => a[1] - b[1] || courts.findIndex((c) => c.id === a[0]) - courts.findIndex((c) => c.id === b[0]))[0];
    courtOf.set(i, courtId);
    load.set(courtId, load.get(courtId) + matchCount(classes[i]));
  });
  return classes.map((k, i) => ({ ...k, courtId: courtOf.get(i) }));
}

/**
 * 체급(1회전 자리·코트)에서 경기 목록을 다시 만든다. 코트마다 회전 순서로, 같은 회전은 체급을 돌아가며. 경기의 klass 는 체급 순번.
 * @param {{ classes: object[], warnings: string[] }} draw
 * @param {{id:string}[]} courts
 */
export function arrange(draw, courts) {
  const built = draw.classes.map((k, i) => ({ courtId: k.courtId, matches: tournament(k, `k${i}`).map((m) => ({ ...m, klass: i })) }));
  const matches = courts.flatMap((court) => {
    const here = built.filter((k) => k.courtId === court.id);
    const orders = [...new Set(here.flatMap((k) => k.matches.map((m) => m.order)))].sort((a, b) => a - b);
    return orders.flatMap((o) => here.flatMap((k) => k.matches.filter((m) => m.order === o)))
      .map(({ order, ...m }) => ({ ...m, courtId: court.id }));
  });
  return { classes: draw.classes, warnings: draw.warnings, matches };
}

/**
 * 명단 → 체급·대진·코트. rand 는 [다시 섞기]마다 새로(시험은 고정 씨앗).
 * @param {{name:string, grade:string, sex:string, weight:number, team:string}[]} players
 * @param {{ classes?: number, courts: {id:string, name:string}[], rand?: () => number }} options
 */
export function makeDraw(players, { classes = 4, courts, rand = Math.random }) {
  const warnings = [];
  const all = [];
  for (const group of divisionsOf(players)) {
    if (group.members.length < 2) { warnings.push(`${group.division}: 선수가 1명뿐이라 경기가 없습니다.`); continue; }
    for (const klass of classesOf(group, Math.max(1, Math.floor(classes)))) {
      const size = 2 ** Math.ceil(Math.log2(klass.players.length));
      all.push({ ...klass, slots: seat(klass.players, size, rand) });
    }
  }
  return arrange({ classes: assignCourts(all, courts), warnings }, courts);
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
 * 자동 진출이 되지 않으므로, 빈 칸에는 어느 경기의 승자·패자가 오는지 부문 끝에 적는다. 규칙 칸은 비운다(기본 규칙).
 */
export function drawRows(draw, courts, usedNumbers) {
  const numbers = numberDraw(draw.matches, courts, usedNumbers);
  const courtName = new Map(courts.map((c) => [c.id, c.name]));
  const feeds = feedsOf(draw.matches, numbers);
  const rows = draw.matches.map((m) => [
    numbers.get(m.key), courtName.get(m.courtId) ?? '', noted(m, feeds.get(m.key) ?? []), m.chungName, m.chungTeam, m.hongName, m.hongTeam, '',
  ]);
  return [[...MATCH_COLUMNS], ...rows];
}
