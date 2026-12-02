// 선수 명단 읽기와 단체전 팀 묶기(PRD F-09, C-137·C-142 — 2026-12-02 사용자 요청). 순수 모듈 — bracket.js 가 대진을 짤 때 쓴다.
// 머리글로 칸을 찾고(이름·성명, 몸무게·체중), 성별이 비면 학번 끝자리(1 남·2 여). 선택 칸 '팀'에 같은 이름을 적은 선수끼리 단체전 한 팀
// (2~5명 — 단체 겨루기는 태그 방식으로 교대하며 겨룬다, WT 제22조). 팀이 있는 선수는 체급·몸무게를 비워도 된다(단체전만 나가는 선수).
// 체급 칸(C-154, 2026-12-02 사용자 결정 — 체급 필수, 몸무게는 선택): 규칙 체급표의 이름('-45kg', '+78kg'). 체급이 비고 몸무게만 있으면
// 대진을 짤 때 규칙 체급표로 체급을 정한다(옛 몸무게 명단).

const COLUMN_NAMES = Object.freeze({
  name: ['이름', '성명'], grade: ['학년'], sex: ['성별'], weightClass: ['체급'], weight: ['몸무게', '체중'], team: ['소속'], id: ['학번'], squad: ['팀', '단체전 팀', '단체전'],
});
const REQUIRED = Object.freeze(['name', 'grade', 'sex']);
const CLASS_TEXT = /^([+-])\s*(\d+(?:\.\d)?)\s*(?:kg)?$/i;
import { classLabels } from './weight-classes.js';

const TEXT_MAX = 40;
const WEIGHT_MAX = 300;
const TEAM_MIN = 2;
const TEAM_MAX = 5;
const SEX = Object.freeze({ 남: '남자', 남자: '남자', m: '남자', male: '남자', 1: '남자', 여: '여자', 여자: '여자', f: '여자', female: '여자', 2: '여자' });
export const MIXED_SEX = '혼성';
export const MIXED_GRADE = '여러 학년';
export const ROSTER_COLUMNS = Object.freeze(['이름', '학년', '성별', '체급', '몸무게', '소속', '학번', '팀']);
const OPTIONAL = '(선택)';
/** 명단 양식의 머리글 — 비워도 되는 칸에 '(선택)'(2026-12-02 사용자 요청). 읽을 때는 '(선택)'을 떼고 칸을 찾는다. */
export const ROSTER_TEMPLATE_COLUMNS = Object.freeze(ROSTER_COLUMNS.map((c) => (['몸무게', '소속', '학번', '팀'].includes(c) ? `${c}${OPTIONAL}` : c)));
const headerName = (text) => text.replace(/\s*\(선택\)$/, '');

const cell = (row, i) => (i >= 0 && typeof row[i] === 'string' ? row[i].trim() : '');

/** 머리글 줄과 칸 자리 — 이름·학년·성별과 체급 또는 몸무게 칸이 있는 첫 줄. */
function findHeader(rows) {
  for (let r = 0; r < rows.length; r += 1) {
    const cells = rows[r].map((c) => (typeof c === 'string' ? headerName(c.trim()) : ''));
    const at = Object.fromEntries(Object.entries(COLUMN_NAMES).map(([key, names]) => [key, cells.findIndex((c) => names.includes(c))]));
    if (REQUIRED.every((key) => at[key] >= 0) && (at.weightClass >= 0 || at.weight >= 0)) return { row: r, at };
  }
  return null;
}

const gradeOf = (text) => (/^\d+$/.test(text) ? `${text}학년` : text);
function sexOf(text, id) {
  const key = text.toLowerCase();
  if (Object.hasOwn(SEX, key)) return SEX[key];   // 'constructor' 같은 객체 속성 이름은 성별이 아니다
  return text === '' && /\d$/.test(id) && Object.hasOwn(SEX, id.at(-1)) ? SEX[id.at(-1)] : null;
}

/** '-45', '+78 KG' → '-45kg'·'+78kg'. 형식이 아니면 null. */
function classOf(text) {
  const m = CLASS_TEXT.exec(text);
  return m ? `${m[1]}${Number(m[2])}kg` : null;
}

/** 한 줄 → 선수 또는 오류 문구. 체급이나 몸무게 하나는 있어야 한다(팀이 있으면 둘 다 비워도 된다 — 단체전만). */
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
  const classText = cell(row, at.weightClass);
  const weightClass = classText ? classOf(classText) : '';
  if (weightClass === null) return { line, message: '체급은 -45kg·+78kg 처럼 적습니다(명단 양식의 목록에서 고르십시오).' };
  if (weightText && (!Number.isFinite(weight) || weight <= 0 || weight > WEIGHT_MAX)) return { line, message: '몸무게를 숫자(kg)로 적어 주십시오.' };
  if (!weightClass && !weightText && squad === '') return { line, message: at.weightClass >= 0 ? '체급을 고르거나 몸무게(kg)를 적어 주십시오.' : '몸무게를 숫자(kg)로 적어 주십시오.' };
  if ([name, grade, team, squad].some((t) => t.length > TEXT_MAX)) return { line, message: `이름·학년·소속·팀은 ${TEXT_MAX}자까지입니다.` };
  return { player: { line, name, grade, sex, weightClass, weight: weightText ? weight : null, team, squad } };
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
 * @returns {{ players: {line:number, name:string, grade:string, sex:'남자'|'여자', weightClass:string, weight:number|null, team:string, squad:string}[], errors: {line:number|null, message:string}[] }}
 */
export function parseRoster(rows) {
  const header = findHeader(rows);
  if (!header) return { players: [], errors: [{ line: null, message: '머리글 줄(이름·학년·성별·체급 또는 몸무게)을 찾지 못했습니다.' }] };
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

const ROSTER_ROWS_MAX = 1_000;
const ROSTER_WIDTHS = Object.freeze([14, 8, 8, 10, 14, 14, 14, 14]);
const classValue = (label) => [label.startsWith('+') ? 1 : 0, Number.parseFloat(label.slice(1))];

/**
 * 명단 엑셀 양식(C-155 — 2026-12-02 사용자 요청: 몸무게 대신 규칙에서 설정한 체급 가운데 하나를 드롭다운으로). 첫 시트 '명단'은 머리글만,
 * 성별 칸(남·여)과 체급 칸(2~1001행)에 드롭다운. 체급 목록은 고른 규칙의 남·여 체급을 가벼운 것부터 한 번씩(남녀 표가 달라 둘째 시트
 * '목록'에 남자·여자 칸을 따로 보인다 — 성별에 맞지 않는 체급은 대진을 짤 때 알린다). 체급표가 없는 규칙이면 체급 드롭다운 없이 몸무게.
 * @param {{ name: string, rules: { weightClasses?: { male: number[], female: number[] } } }} preset
 * @returns {object[]} xlsx-write.js 의 writeBook 입력
 */
export function rosterBook({ name, rules }) {
  const male = classLabels(rules?.weightClasses?.male ?? []);
  const female = classLabels(rules?.weightClasses?.female ?? []);
  const all = [...new Set([...male, ...female])].sort((a, b) => {
    const [sa, na] = classValue(a);
    const [sb, nb] = classValue(b);
    return sa - sb || na - nb;
  });
  const notes = [
    '안내',
    `규칙 '${name}'의 체급표로 만든 양식입니다.`,
    ...(all.length
      ? ['체급은 칸을 누르면 나오는 목록에서 고릅니다 — 성별에 맞는 체급(남자·여자 칸)을 고르십시오.', '몸무게는 적지 않아도 됩니다(적으면 4명 조를 몸무게 순으로 묶습니다).']
      : ['이 규칙에는 체급표가 없어 몸무게를 적습니다(대진 생성이 몸무게 순으로 체급을 나눕니다).']),
    '성별이 비면 학번 끝자리(1 남·2 여)로 정합니다.',
    "단체전: '팀' 칸에 같은 팀 이름(2~5명). 단체전만 나가면 체급을 비워도 됩니다.",
  ];
  const height = Math.max(all.length, notes.length - 1) + 1;
  const lists = Array.from({ length: height }, (_, r) => (r === 0
    ? ['체급', '남자 체급', '여자 체급', notes[0]]
    : [all[r - 1] ?? '', male[r - 1] ?? '', female[r - 1] ?? '', notes[r] ?? '']));
  const last = ROSTER_ROWS_MAX + 1;
  return [
    {
      name: '명단', rows: [[...ROSTER_TEMPLATE_COLUMNS]], widths: [...ROSTER_WIDTHS],
      validations: [
        { sqref: `C2:C${last}`, source: '"남,여"', error: '남 또는 여를 고르십시오(비우면 학번 끝자리로 정합니다).' },
        ...(all.length ? [{ sqref: `D2:D${last}`, source: `'목록'!$A$2:$A$${all.length + 1}`, error: `규칙 '${name}'의 체급표에 있는 체급만 고를 수 있습니다.` }] : []),
      ],
    },
    { name: '목록', rows: lists },
  ];
}
