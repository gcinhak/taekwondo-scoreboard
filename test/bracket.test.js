// 명단으로 대진 짜기(public/shared/bracket.js) — PRD F-09, C-136·C-137·C-140~C-142. 합성 이름만.
import { describe, expect, it } from 'vitest';
import { drawRows, makeDraw, moveClass, numberDraw, parseRoster, setTeamPreset, swapSeats } from '../public/shared/bracket.js';
import { MATCH_COLUMNS, checkMatchRows } from '../public/shared/match-list.js';

/** 고정 씨앗 난수 — 시험이 늘 같은 대진을 본다. */
function seeded(seed = 7) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const COURTS = [{ id: 'c1', name: '1코트' }, { id: 'c2', name: '2코트' }];
const people = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ name: `합성 선수${i + 1}${extra.sex ?? ''}${extra.grade ?? ''}`, grade: '9학년', sex: '남자', weight: 40 + i, team: `${(i % 3) + 1}반`, ...extra }));

describe('C-137 명단 읽기', () => {
  it('머리글로 칸을 찾고(성명·체중도), 학년 숫자는 "N학년", 성별이 비면 학번 끝자리(1 남·2 여)', () => {
    const { players, errors } = parseRoster([
      ['', '합성 명단'],
      ['학번', '성명', '학년', '성별', '체중', '소속'],
      ['224110011', '합성 갑', '9', '', '52.5kg', '9-1'],
      ['224110022', '합성 을', '9학년', '여', '48', ''],
      ['', '', '', '', '', ''],
      ['224110033', '합성 병', '10', 'M', '60', '10-2'],
    ]);
    expect(errors).toEqual([]);
    expect(players).toEqual([
      { line: 3, name: '합성 갑', grade: '9학년', sex: '남자', weight: 52.5, team: '9-1', squad: '' },
      { line: 4, name: '합성 을', grade: '9학년', sex: '여자', weight: 48, team: '', squad: '' },
      { line: 6, name: '합성 병', grade: '10학년', sex: '남자', weight: 60, team: '10-2', squad: '' },
    ]);
  });

  it('틀린 줄은 줄 번호와 함께 — 이름·학년·성별·몸무게', () => {
    const { players, errors } = parseRoster([
      ['이름', '학년', '성별', '몸무게'],
      ['', '9', '남', '50'], ['합성 갑', '', '남', '50'], ['합성 을', '9', '?', '50'], ['합성 병', '9', '여', '무거움'], ['합성 정', '9', '여', '51'],
    ]);
    expect(players.map((p) => p.name)).toEqual(['합성 정']);
    expect(errors).toEqual([
      { line: 2, message: '이름이 비었습니다.' }, { line: 3, message: '학년이 비었습니다.' },
      { line: 4, message: '성별을 알 수 없습니다(남·여, 또는 학번 끝자리 1·2).' }, { line: 5, message: '몸무게를 숫자(kg)로 적어 주십시오.' },
    ]);
    expect(parseRoster([['가', '나'], ['1', '2']]).errors).toEqual([{ line: null, message: '머리글 줄(이름·학년·성별·몸무게)을 찾지 못했습니다.' }]);
  });
});

/** 한 체급 대진을 따라가며 검사 — 칸마다 들어오는 것은 하나, 빈 칸은 반드시 어디선가 들어온다. */
function walk(draw, label) {
  const matches = draw.matches.filter((m) => m.division.startsWith(label));
  const incoming = new Map();
  for (const m of matches) {
    for (const link of [m.next, m.loserNext]) {
      if (!link) continue;
      const key = `${link.key}:${link.slot}`;
      expect(incoming.has(key)).toBe(false);
      incoming.set(key, m.key);
    }
  }
  for (const m of matches) for (const slot of ['chung', 'hong']) {
    const filled = Boolean(m[`${slot}Name`]);
    expect(filled !== incoming.has(`${m.key}:${slot}`)).toBe(true);
  }
  const named = matches.flatMap((m) => [m.chungName, m.hongName]).filter(Boolean);
  return { matches, named };
}

describe('C-136 대진 짜기', () => {
  it('체급마다 n명이면 n−1경기, 두 준결승이 모두 경기면 3·4위전 하나 더. 선수는 한 번씩만 칸에 들어간다', () => {
    for (let n = 2; n <= 17; n += 1) {
      const draw = makeDraw(people(n), { classes: 1, courts: COURTS, rand: seeded(n) });
      const { matches, named } = walk(draw, draw.classes[0].label);
      const third = matches.filter((m) => m.round === '3·4위전').length;
      expect(matches.length - third).toBe(n - 1);
      expect(third).toBe(n >= 4 ? 1 : 0);
      expect(new Set(named).size).toBe(named.length);
      expect(named.length).toBe(n);
    }
  });

  it('부전승은 2회전 칸에 미리 들어가고 대진 양쪽 절반에 고르게 나뉜다', () => {
    const draw = makeDraw(people(5), { classes: 1, courts: COURTS, rand: seeded(1) });   // 8강 자리 8, 부전승 3
    expect(draw.matches.filter((m) => m.round === '8강')).toHaveLength(1);
    const semis = draw.matches.filter((m) => m.round === '준결승');
    expect(semis.map((m) => [m.chungName, m.hongName].filter(Boolean).length).sort()).toEqual([1, 2]);
  });

  it('같은 소속은 1회전에서 피할 수 있으면 피한다', () => {
    const four = [['갑', 'A'], ['을', 'A'], ['병', 'B'], ['정', 'B']].map(([n, team], i) => ({ name: `합성 ${n}`, grade: '9학년', sex: '여자', weight: 45 + i, team }));
    const teamOf = (name) => four.find((p) => p.name === name).team;
    for (let seed = 1; seed <= 20; seed += 1) {
      const first = makeDraw(four, { classes: 1, courts: COURTS, rand: seeded(seed) }).matches.filter((m) => m.round === '준결승');
      for (const m of first) expect(teamOf(m.chungName)).not.toBe(teamOf(m.hongName));
    }
  });

  it('부문은 학년 × 성별, 체급은 몸무게 순 인원 균등(가벼운 쪽이 한 명 더) — 2명이 안 되면 체급 수를 줄이고, 1명뿐인 부문은 알린다', () => {
    const roster = [...people(9), ...people(3, { sex: '여자' }), ...people(1, { grade: '10학년' })];
    const draw = makeDraw(roster, { classes: 4, courts: COURTS, rand: seeded(3) });
    expect(draw.classes.map((c) => [c.label, c.players.length])).toEqual([
      ['9학년 남자 -42kg', 3], ['9학년 남자 -44kg', 2], ['9학년 남자 -46kg', 2], ['9학년 남자 +46kg', 2], ['9학년 여자', 3],
    ]);
    expect(draw.warnings).toEqual(['10학년 남자: 선수가 1명뿐이라 경기가 없습니다.']);
  });

  it('코트는 체급 단위로 경기 수가 고르게, 코트 안은 회전마다 체급을 돌아가며(3·4위전은 결승 앞)', () => {
    const roster = [...people(8), ...people(8, { sex: '여자' }), ...people(4, { grade: '10학년' })];
    const draw = makeDraw(roster, { classes: 1, courts: COURTS, rand: seeded(5) });
    const count = (id) => draw.matches.filter((m) => m.courtId === id).length;
    expect(Math.abs(count('c1') - count('c2'))).toBeLessThanOrEqual(5);
    for (const c of draw.classes) expect(new Set(draw.matches.filter((m) => m.division.startsWith(c.label)).map((m) => m.courtId))).toEqual(new Set([c.courtId]));
    const order = draw.matches.filter((m) => m.courtId === draw.classes[0].courtId).map((m) => m.round);
    expect(order.indexOf('3·4위전')).toBeLessThan(order.lastIndexOf('결승'));
    expect(order.indexOf('결승')).toBeGreaterThan(order.lastIndexOf('8강'));
  });
});

describe('C-140 대진 고치기와 경기 목록 양식으로 내려받기', () => {
  const PLACED = [{ id: 'c1', name: '1코트', position: 1 }, { id: 'c2', name: '2코트', position: 2 }];
  const links = (draw) => draw.matches.map((m) => [m.key, m.next, m.loserNext]);

  it('두 선수의 자리를 바꾸면 1회전 경기가 바뀌고 연결은 그대로다(원래 대진은 바뀌지 않는다)', () => {
    const draw = makeDraw(people(4), { classes: 1, courts: COURTS, rand: seeded(2) });
    const [a, b] = [draw.classes[0].slots[0][0], draw.classes[0].slots[1][0]];

    const swapped = swapSeats(draw, 0, { pair: 0, side: 0 }, { pair: 1, side: 0 }, COURTS);

    expect([swapped.classes[0].slots[0][0], swapped.classes[0].slots[1][0]]).toEqual([b, a]);
    expect(swapped.matches.filter((m) => m.round === '준결승').map((m) => m.chungName)).toEqual([b.name, a.name]);
    expect(links(swapped)).toEqual(links(draw));
    expect(draw.classes[0].slots[0][0]).toBe(a);
  });

  it('부전승 자리의 선수와 바꾸면 2회전에 미리 들어가는 선수가 바뀐다', () => {
    const draw = makeDraw(people(5), { classes: 1, courts: COURTS, rand: seeded(1) });
    const { slots } = draw.classes[0];
    const bye = slots.findIndex((p) => p.length === 1);
    const full = slots.findIndex((p) => p.length === 2);

    const swapped = swapSeats(draw, 0, { pair: bye, side: 0 }, { pair: full, side: 1 }, COURTS);
    const named = swapped.matches.filter((m) => m.round !== '8강').flatMap((m) => [m.chungName, m.hongName]).filter(Boolean);

    expect(named).toContain(slots[full][1].name);
    expect(named).not.toContain(slots[bye][0].name);
  });

  it('체급의 코트를 바꾸면 그 체급의 경기가 모두 그 코트로 가고, 코트 안 차례는 회전 순서를 지킨다', () => {
    const draw = makeDraw([...people(8), ...people(4, { sex: '여자' })], { classes: 1, courts: COURTS, rand: seeded(4) });
    const from = draw.classes[0].courtId;
    const to = from === 'c1' ? 'c2' : 'c1';

    const moved = moveClass(draw, 0, to, COURTS);

    expect(moved.matches.filter((m) => m.courtId === from)).toEqual([]);
    const rounds = moved.matches.filter((m) => m.courtId === to && m.klass === 0).map((m) => m.round);
    expect(rounds.lastIndexOf('8강')).toBeLessThan(rounds.indexOf('준결승'));
    expect(rounds.lastIndexOf('준결승')).toBeLessThan(rounds.indexOf('3·4위전'));
    expect(draw.classes[0].courtId).toBe(from);
  });

  it('번호는 코트 번호 + 일련번호, 이미 쓰인 번호는 건너뛴다(서버의 대진 넣기와 같은 차례)', () => {
    const draw = moveClass(makeDraw(people(4), { classes: 1, courts: COURTS, rand: seeded(2) }), 0, 'c1', COURTS);

    expect([...numberDraw(draw.matches, PLACED, ['101']).values()]).toEqual(['102', '103', '104', '105']);
  });

  it('경기 목록 양식 행 — 다음 경기 칸은 부문 끝에 "청 = 101 승자" 안내를 붙이고, 가져오기 검사를 오류 없이 통과한다', () => {
    const draw = makeDraw([...people(5), ...people(4, { sex: '여자' })], { classes: 1, courts: COURTS, rand: seeded(6) });

    const rows = drawRows(draw, PLACED, []);

    expect(rows[0]).toEqual(MATCH_COLUMNS);
    const final = rows.find((r) => / 결승 /.test(r[2]) && r[1] === '1코트') ?? rows.find((r) => / 결승 /.test(r[2]));
    expect(final[2]).toMatch(/\(청 = \d+ 승자, 홍 = \d+ 승자\)$/);
    expect(rows.find((r) => r[2].includes('3·4위전'))[2]).toMatch(/\(청 = \d+ 패자, 홍 = \d+ 패자\)$/);
    const { matches, errors } = checkMatchRows(rows, { courts: PLACED, presets: [{ id: 'p', name: 'WT 2026-06', isDefault: true }], usedNumbers: [] });
    expect(errors).toEqual([]);
    expect(matches).toHaveLength(draw.matches.length);
  });

  it('안내를 붙이면 부문이 40자를 넘을 때는 짧은 안내로 줄인다', () => {
    const long = people(4, { grade: '가나다라마바사아자차카타파하 학년' });
    const rows = drawRows(makeDraw(long, { classes: 1, courts: COURTS, rand: seeded(2) }), PLACED, []);

    expect(rows.slice(1).every((r) => r[2].length <= 40)).toBe(true);
    expect(rows.find((r) => r[2].includes('3·4위전'))[2]).toMatch(/\(청 \d+패·홍 \d+패\)$/);
  });
});

describe('C-141 3·4위전 넣기를 고른다', () => {
  it('끄면 어느 체급에도 3·4위전이 없고 준결승 패자 연결도 없다(체급마다 n−1경기)', () => {
    for (let n = 4; n <= 9; n += 1) {
      const draw = makeDraw(people(n), { classes: 1, courts: COURTS, rand: seeded(n), thirdPlace: false });
      expect(draw.matches.filter((m) => m.round === '3·4위전')).toEqual([]);
      expect(draw.matches.every((m) => m.loserNext === null)).toBe(true);
      expect(draw.matches).toHaveLength(n - 1);
    }
  });

  it('끈 대진은 자리·코트를 바꿔도 3·4위전이 다시 생기지 않는다', () => {
    const draw = makeDraw(people(4), { classes: 1, courts: COURTS, rand: seeded(2), thirdPlace: false });
    const swapped = moveClass(swapSeats(draw, 0, { pair: 0, side: 0 }, { pair: 1, side: 1 }, COURTS), 0, 'c2', COURTS);
    expect(swapped.matches).toHaveLength(3);
  });
});

describe('C-142 단체전 — 명단의 팀 칸', () => {
  const roster = (rows) => parseRoster([['이름', '학년', '성별', '몸무게', '소속', '팀'], ...rows]);
  const member = (name, team, { grade = '9', sex = '남', weight = '50', club = '1반' } = {}) => [name, grade, sex, weight, club, team];

  it('팀 칸을 읽고, 팀이 있는 선수는 몸무게를 비워도 된다', () => {
    const { players, errors } = roster([member('합성 갑', '청룡', { weight: '' }), member('합성 을', '청룡'), member('합성 병', '')]);
    expect(errors).toEqual([]);
    expect(players.map((p) => [p.name, p.squad, p.weight])).toEqual([['합성 갑', '청룡', null], ['합성 을', '청룡', 50], ['합성 병', '', 50]]);
    expect(roster([member('합성 정', '', { weight: '' })]).errors).toEqual([{ line: 2, message: '몸무게를 숫자(kg)로 적어 주십시오.' }]);
  });

  it('한 팀은 2~5명 — 아니면 그 팀의 첫 줄 번호로 알린다', () => {
    const { errors } = roster([
      member('합성 갑', '홀로'),
      ...['을', '병', '정', '무', '기', '경'].map((n) => member(`합성 ${n}`, '많은팀')),
      member('합성 신', '두명'), member('합성 임', '두명'),
    ]);
    expect(errors).toEqual([
      { line: 2, message: "팀 '홀로'은 2~5명이어야 합니다(지금 1명 — 같은 팀 이름은 학년·성별이 달라도 한 팀으로 묶입니다)." },
      { line: 3, message: "팀 '많은팀'은 2~5명이어야 합니다(지금 6명 — 같은 팀 이름은 학년·성별이 달라도 한 팀으로 묶입니다)." },
    ]);
  });

  const teamRoster = () => roster([
    ...['갑', '을', '병'].map((n) => member(`합성 A${n}`, '1반 A', { club: '1반' })),
    ...['갑', '을'].map((n) => member(`합성 B${n}`, '2반 A', { club: '2반', weight: '' })),
    ...['갑', '을'].map((n) => member(`합성 C${n}`, '3반 A', { club: '3반' })),
    ...['갑', '을'].map((n) => member(`합성 D${n}`, '1반 B', { club: '1반' })),
    member('합성 E갑', '혼성팀', { sex: '여' }), member('합성 E을', '혼성팀'),
    member('합성 F갑', '여자팀', { sex: '여' }), member('합성 F을', '여자팀', { sex: '여' }),
  ]).players;

  it('단체전은 학년 × 성별 부문(섞이면 혼성)마다 팀 토너먼트 하나 — 청·홍에 팀 이름, 같은 소속 팀은 1회전에서 피한다', () => {
    const draw = makeDraw(teamRoster(), { courts: COURTS, rand: seeded(3), events: { individual: false, team: true } });

    expect(draw.classes.map((k) => [k.label, k.kind, k.players.map((t) => t.name).sort()])).toEqual([
      ['9학년 남자 단체전', 'team', ['1반 A', '1반 B', '2반 A', '3반 A']],
    ]);
    expect(draw.classes[0].players.find((t) => t.name === '1반 A')).toMatchObject({ team: '1반', members: ['합성 A갑', '합성 A을', '합성 A병'] });
    expect(draw.warnings).toEqual(['9학년 여자 단체전: 팀이 1개뿐이라 경기가 없습니다.', '9학년 혼성 단체전: 팀이 1개뿐이라 경기가 없습니다.']);
    const semis = draw.matches.filter((m) => m.round === '준결승');
    expect(semis.map((m) => m.division)).toEqual(['9학년 남자 단체전 준결승', '9학년 남자 단체전 준결승']);
    for (const m of semis) expect([m.chungTeam, m.hongTeam].filter((t) => t === '1반')).toHaveLength(1);
  });

  it('개인전·단체전을 함께 짜면 몸무게가 없는 선수는 개인전에서 빼고 알린다. 단체전 경기에는 고른 규칙이 붙는다', () => {
    const draw = makeDraw(teamRoster(), { classes: 1, courts: COURTS, rand: seeded(4), events: { individual: true, team: true }, teamPresetId: 'p-team' });

    expect(draw.classes.map((k) => k.kind)).toEqual(['individual', 'individual', 'team']);
    expect(draw.warnings).toContain('몸무게가 없는 2명은 개인전에서 뺐습니다.');
    expect(draw.matches.filter((m) => m.division.includes('단체전')).every((m) => m.presetId === 'p-team')).toBe(true);
    expect(draw.matches.filter((m) => !m.division.includes('단체전')).every((m) => !m.presetId)).toBe(true);

    const changed = setTeamPreset(draw, 'p-other', COURTS);
    expect(changed.matches.filter((m) => m.division.includes('단체전')).every((m) => m.presetId === 'p-other')).toBe(true);
  });

  it('양식 행의 규칙 칸에는 단체전 규칙 이름이 들어가고, 가져오기 검사를 통과한다', () => {
    const PLACED = [{ id: 'c1', name: '1코트', position: 1 }, { id: 'c2', name: '2코트', position: 2 }];
    const presets = [{ id: 'p', name: 'WT 2026-06', isDefault: true }, { id: 'p-team', name: '합성 단체전', isDefault: false }];
    const draw = makeDraw(teamRoster(), { courts: COURTS, rand: seeded(5), events: { individual: false, team: true }, teamPresetId: 'p-team' });

    const rows = drawRows(draw, PLACED, [], presets);

    expect(rows.slice(1).every((r) => r[7] === '합성 단체전')).toBe(true);
    const { errors, matches } = checkMatchRows(rows, { courts: PLACED, presets, usedNumbers: [] });
    expect(errors).toEqual([]);
    expect(matches.every((m) => m.presetId === 'p-team')).toBe(true);
  });
});

describe('C-143 4명 조 토너먼트', () => {
  const sizes = (draw) => draw.classes.map((k) => k.players.length);

  it('부문마다 몸무게 순으로 4명씩 — 남으면 3명 조, 2명·5명 부문은 2명·3+2명', () => {
    const expected = { 2: [2], 3: [3], 4: [4], 5: [3, 2], 6: [3, 3], 7: [4, 3], 8: [4, 4], 9: [3, 3, 3], 10: [4, 3, 3], 13: [4, 3, 3, 3], 16: [4, 4, 4, 4], 18: [4, 4, 4, 3, 3] };
    for (const [n, want] of Object.entries(expected)) {
      expect(sizes(makeDraw(people(Number(n)), { courts: COURTS, rand: seeded(1), format: 'group4' }))).toEqual(want);
    }
  });

  it('16명이면 4개 조, 조마다 준결승 둘·3·4위전·결승 — 16경기. 조는 가벼운 쪽부터 1조이고 몸무게가 이어진다', () => {
    const draw = makeDraw(people(16), { courts: COURTS, rand: seeded(2), format: 'group4' });

    expect(draw.classes.map((k) => k.label)).toEqual(['9학년 남자 1조', '9학년 남자 2조', '9학년 남자 3조', '9학년 남자 4조']);
    expect(draw.classes.map((k) => k.players.map((p) => p.weight).sort((a, b) => a - b))).toEqual([[40, 41, 42, 43], [44, 45, 46, 47], [48, 49, 50, 51], [52, 53, 54, 55]]);
    expect(draw.matches).toHaveLength(16);
    for (let i = 0; i < 4; i += 1) {
      expect(draw.matches.filter((m) => m.klass === i).map((m) => m.round).sort()).toEqual(['3·4위전', '결승', '준결승', '준결승']);
    }
    expect(draw.matches.filter((m) => m.round === '결승').map((m) => m.division)).toContain('9학년 남자 1조 결승');
  });

  it('3·4위전을 빼면 조마다 3경기, 3명 조는 부전승 하나로 2경기', () => {
    expect(makeDraw(people(16), { courts: COURTS, rand: seeded(2), format: 'group4', thirdPlace: false }).matches).toHaveLength(12);
    const draw = makeDraw(people(7), { courts: COURTS, rand: seeded(3), format: 'group4' });
    expect(draw.matches.filter((m) => m.klass === 1)).toHaveLength(2);
  });

  it('조 방식은 개인전에만 — 단체전은 그대로 부문 토너먼트, 체급 수는 쓰지 않는다', () => {
    const players = [...people(8), ...['A', 'B', 'C', 'D', 'E', 'F'].flatMap((t) => [`${t}1`, `${t}2`].map((n) => ({ name: `합성 ${n}`, grade: '9학년', sex: '남자', weight: null, team: '', squad: `${t}팀` })))];
    const draw = makeDraw(players, { classes: 1, courts: COURTS, rand: seeded(4), format: 'group4', events: { individual: true, team: true } });

    expect(draw.classes.map((k) => k.label)).toEqual(['9학년 남자 1조', '9학년 남자 2조', '9학년 남자 단체전']);
  });
});
