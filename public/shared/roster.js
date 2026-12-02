// 선수 명단 읽기와 단체전 팀 묶기(PRD F-09, C-137·C-142 — 2026-12-02 사용자 요청). 순수 모듈 — bracket.js 가 대진을 짤 때 쓴다.
// 머리글로 칸을 찾고(이름·성명, 몸무게·체중), 성별이 비면 학번 끝자리(1 남·2 여). 선택 칸 '팀'에 같은 이름을 적은 선수끼리 단체전 한 팀
// (2~5명 — 단체 겨루기는 태그 방식으로 교대하며 겨룬다, WT 제22조). 팀이 있는 선수는 몸무게를 비워도 된다(단체전만 나가는 선수).

const COLUMN_NAMES = Object.freeze({
  name: ['이름', '성명'], grade: ['학년'], sex: ['성별'], weight: ['몸무게', '체중'], team: ['소속'], id: ['학번'], squad: ['팀', '단체전 팀', '단체전'],
});
const REQUIRED = Object.freeze(['name', 'grade', 'sex', 'weight']);
const TEXT_MAX = 40;
const WEIGHT_MAX = 300;
const TEAM_MIN = 2;
const TEAM_MAX = 5;
const SEX = Object.freeze({ 남: '남자', 남자: '남자', m: '남자', male: '남자', 1: '남자', 여: '여자', 여자: '여자', f: '여자', female: '여자', 2: '여자' });
export const MIXED_SEX = '혼성';
export const MIXED_GRADE = '여러 학년';
export const ROSTER_COLUMNS = Object.freeze(['이름', '학년', '성별', '몸무게', '소속', '학번', '팀']);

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

/** 한 줄 → 선수 또는 오류 문구. 몸무게는 팀이 있으면 비워도 된다(null). */
function readPlayer(row, at, line) {
  const name = cell(row, at.name);
  const grade = gradeOf(cell(row, at.grade));
  const sex = sexOf(cell(row, at.sex), cell(row, at.id));
  const weightText = cell(row, at.weight).replace(/\s*kg$/i, '');
  const weight = Number(weightText);
  const team = cell(row, at.team);
  const squad = cell(row, at.squad);
  if (!name) return { line, message: '이름이 비었습니다.' };
  if (!grade) return { line, message: '학년이 비었습니다.' };
  if (!sex) return { line, message: '성별을 알 수 없습니다(남·여, 또는 학번 끝자리 1·2).' };
  const noWeight = weightText === '' && squad !== '';
  if (!noWeight && (!weightText || !Number.isFinite(weight) || weight <= 0 || weight > WEIGHT_MAX)) return { line, message: '몸무게를 숫자(kg)로 적어 주십시오.' };
  if ([name, grade, team, squad].some((t) => t.length > TEXT_MAX)) return { line, message: `이름·학년·소속·팀은 ${TEXT_MAX}자까지입니다.` };
  return { player: { line, name, grade, sex, weight: noWeight ? null : weight, team, squad } };
}

/** 팀 이름 → 그 팀 선수들(명단 차례). */
function squadsOf(players) {
  const squads = new Map();
  for (const p of players) if (p.squad) squads.set(p.squad, [...(squads.get(p.squad) ?? []), p]);
  return squads;
}

/** 팀 인원 오류 — 2~5명이 아닌 팀을 그 팀의 첫 줄 번호로. */
const teamErrors = (players) => [...squadsOf(players)].filter(([, members]) => members.length < TEAM_MIN || members.length > TEAM_MAX)
  .map(([squad, members]) => ({ line: members[0].line, message: `팀 '${squad}'은 ${TEAM_MIN}~${TEAM_MAX}명이어야 합니다(지금 ${members.length}명 — 같은 팀 이름은 학년·성별이 달라도 한 팀으로 묶입니다).` }));

/**
 * 명단 행(엑셀·CSV) → 선수와 오류 줄. 빈 줄은 건너뛴다. 줄 번호는 1부터, 오류는 줄 차례로.
 * @param {string[][]} rows
 * @returns {{ players: {line:number, name:string, grade:string, sex:'남자'|'여자', weight:number|null, team:string, squad:string}[], errors: {line:number|null, message:string}[] }}
 */
export function parseRoster(rows) {
  const header = findHeader(rows);
  if (!header) return { players: [], errors: [{ line: null, message: '머리글 줄(이름·학년·성별·몸무게)을 찾지 못했습니다.' }] };
  const read = rows.slice(header.row + 1)
    .map((row, i) => ({ row, line: header.row + 2 + i }))
    .filter(({ row }) => row.some((c) => typeof c === 'string' && c.trim() !== ''))
    .map(({ row, line }) => readPlayer(row, header.at, line));
  const players = read.filter((r) => r.player).map((r) => r.player);
  const errors = [...read.filter((r) => r.message), ...teamErrors(players)].sort((a, b) => a.line - b.line);
  return { players, errors };
}

const common = (values, mixed) => (new Set(values).size === 1 ? values[0] : mixed);

/**
 * 단체전 참가 팀 — 대진에서는 선수 자리에 팀이 선다(name = 팀 이름, team = 모두 같은 소속이면 그 소속).
 * 부문을 정하는 학년·성별은 팀원이 모두 같으면 그 값, 섞이면 '여러 학년'·'혼성'.
 * @returns {{name:string, team:string, grade:string, sex:string, weight:number, members:string[]}[]}
 */
export function teamsOf(players) {
  return [...squadsOf(players)].map(([squad, members]) => ({
    name: squad, team: common(members.map((m) => m.team), ''), members: members.map((m) => m.name),
    grade: common(members.map((m) => m.grade), MIXED_GRADE), sex: common(members.map((m) => m.sex), MIXED_SEX), weight: 0,
  }));
}
