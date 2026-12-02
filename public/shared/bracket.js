// 명단으로 대진 짜기(PRD F-09, C-136·C-137 — 2026-12-02 사용자 요청). 순수 모듈 — 관리 화면이 미리보기를 만들고, 서버는 넣을 때 다시 검사한다.
// 부문 = 학년 × 성별, 체급 = 부문마다 몸무게 순 인원 균등 N개(2명이 안 되면 줄인다), 체급마다 토너먼트(부전승은 2회전에 미리, 같은 소속은
// 1회전에서 되도록 피함, 두 준결승이 모두 경기면 3·4위전), 코트는 체급 단위로 경기 수가 고르게. 경기는 key 와 다음 경기 연결(next·loserNext)을 갖는다.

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
  const known = SEX[text.toLowerCase()];
  if (known) return known;
  return text === '' && /\d$/.test(id) ? SEX[id.at(-1)] ?? null : null;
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

/** 한 체급의 토너먼트 경기들 — key 는 `${prefix}-r회전-i`, 3·4위전은 `${prefix}-3rd`. */
function tournament(klass, prefix, rand) {
  const size = 2 ** Math.ceil(Math.log2(klass.players.length));
  const slots = seat(klass.players, size, rand);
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
  slots.forEach((pair, i) => {
    if (pair.length !== 1) return;
    const target = rows.find(([, m]) => m.key === key(2, Math.floor(i / 2)));
    Object.assign(target[1], fill(i % 2 === 0 ? 'chung' : 'hong', pair[0]));
  });
  const semis = rows.filter(([r]) => r === rounds - 1).map(([, m]) => m);
  if (rounds >= 2 && semis.length === 2) {
    const third = { key: `${prefix}-3rd`, round: THIRD_PLACE, division: klass.label, next: null, loserNext: null, ...blank };
    semis.forEach((m, i) => { m.loserNext = { key: third.key, slot: i === 0 ? 'chung' : 'hong' }; });
    rows.push([rounds - 0.5, third]);
  }
  return rows.map(([r, m]) => ({ ...m, division: `${m.division} ${m.round}`, order: r }));
}

/** 체급을 코트에 — 경기 수가 많은 체급부터 가장 덜 찬 코트로. */
function assignCourts(classes, courts) {
  const load = new Map(courts.map((c) => [c.id, 0]));
  for (const k of [...classes].sort((a, b) => b.matches.length - a.matches.length)) {
    const [courtId] = [...load.entries()].sort((a, b) => a[1] - b[1] || courts.findIndex((c) => c.id === a[0]) - courts.findIndex((c) => c.id === b[0]))[0];
    k.courtId = courtId;
    load.set(courtId, load.get(courtId) + k.matches.length);
  }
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
      const index = all.length;
      all.push({ ...klass, matches: tournament(klass, `k${index}`, rand) });
    }
  }
  assignCourts(all, courts);
  const matches = courts.flatMap((court) => {
    const here = all.filter((k) => k.courtId === court.id);
    const orders = [...new Set(here.flatMap((k) => k.matches.map((m) => m.order)))].sort((a, b) => a - b);
    return orders.flatMap((o) => here.flatMap((k) => k.matches.filter((m) => m.order === o)))
      .map(({ order, ...m }) => ({ ...m, courtId: court.id }));
  });
  return { classes: all.map(({ matches: _, ...k }) => k), matches, warnings };
}
