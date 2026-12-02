// 이름 옆 ⇄ 로 선수 바꾸기의 후보(public/shared/swap-candidates.js) — PRD F-09, C-147. 합성 이름만.
import { describe, expect, it } from 'vitest';
import { makeDraw } from '../public/shared/bracket.js';
import { sectionOf, seatKey, swapCandidates, swappableSeats } from '../public/shared/swap-candidates.js';

const COURTS = [{ id: 'c1', name: '1코트', position: 1 }];
const people = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ name: `합성 선수${i + 1}${extra.sex ?? ''}`, grade: '9학년', sex: '남자', weight: 40 + i, team: `${(i % 2) + 1}반`, ...extra }));
const steady = () => 0.37;

/** makeDraw 경기 → 관리 API 의 경기 목록 모양. */
function listed(draw) {
  return draw.matches.map((m, i) => ({
    id: m.key, number: String(101 + i), courtId: m.courtId, division: m.division, status: 'pending', result: null,
    chungName: m.chungName, chungTeam: m.chungTeam, hongName: m.hongName, hongTeam: m.hongTeam,
    next: m.next ? { id: m.next.key, slot: m.next.slot } : null, loserNext: m.loserNext ? { id: m.loserNext.key, slot: m.loserNext.slot } : null,
  }));
}
/** 남자 8명·여자 8명, 부문마다 체급 2(4명씩). 체급마다 준결승 둘·결승·3·4위전. */
const sample = () => listed(makeDraw([...people(8), ...people(8, { sex: '여자' })], { classes: 2, courts: COURTS, rand: steady }));
const semis = (matches, prefix) => matches.filter((m) => m.division.startsWith(prefix) && m.division.endsWith('준결승'));
const keysOf = (group) => group.seats.map((s) => seatKey(s.matchId, s.slot));

describe('C-147 바꿀 수 있는 칸', () => {
  it('시작 전 경기의, 앞 경기에서 오지 않는 칸만 — 결승·3·4위전 칸은 승자·패자가 들어와서 빠진다', () => {
    const matches = sample();

    const seats = swappableSeats(matches);

    const expected = matches.filter((m) => m.division.endsWith('준결승')).flatMap((m) => [seatKey(m.id, 'chung'), seatKey(m.id, 'hong')]);
    expect([...seats].sort()).toEqual(expected.sort());
    expect(expected).toHaveLength(16);   // 체급 4개 × 준결승 2 × 칸 2
  });

  it('진행 중·끝난 경기의 칸은 빠지고, 선수 없는 칸은 바꿀 수 있다(⇄ 로 선수를 데려온다)', () => {
    const [s1, s2] = semis(sample(), '9학년 여자');
    const matches = sample().map((m) => (m.id === s1.id ? { ...m, status: 'done' } : m.id === s2.id ? { ...m, hongName: '', hongTeam: '' } : m));

    const seats = swappableSeats(matches);

    expect(seats.has(seatKey(s1.id, 'chung'))).toBe(false);
    expect(seats.has(seatKey(s2.id, 'hong'))).toBe(true);
  });
});

describe('C-147 후보 묶음', () => {
  it('같은 대진(같은 경기의 반대 칸 포함) → 같은 부문의 다른 대진 → 다른 부문, 자기 칸은 빠진다', () => {
    const matches = sample();
    const light = semis(matches, '9학년 남자 -');
    const heavy = semis(matches, '9학년 남자 +');
    const women = semis(matches, '9학년 여자');   // 다른 부문(두 체급)

    const groups = swapCandidates(matches, { matchId: light[0].id, slot: 'chung' });

    expect(groups.map((g) => [g.key, g.title])).toEqual([
      ['bracket', light[0].division.replace(/ 준결승$/, '')],
      ['section', '9학년 남자'],
      ['other', ''],
    ]);
    expect(keysOf(groups[0])).toEqual([seatKey(light[0].id, 'hong'), seatKey(light[1].id, 'chung'), seatKey(light[1].id, 'hong')]);
    expect(keysOf(groups[1])).toEqual(heavy.flatMap((m) => [seatKey(m.id, 'chung'), seatKey(m.id, 'hong')]));
    expect(keysOf(groups[2])).toEqual(women.flatMap((m) => [seatKey(m.id, 'chung'), seatKey(m.id, 'hong')]));
  });

  it('후보 줄에는 경기 번호·회전·칸·이름·소속이 있고, 선수 없는 칸·바꿀 수 없는 칸은 후보가 아니다', () => {
    const base = sample();
    const [w1, w2] = semis(base, '9학년 여자');
    const matches = base.map((m) => (m.id === w2.id ? { ...m, status: 'live' } : m.id === w1.id ? { ...m, hongName: '' } : m));

    const groups = swapCandidates(matches, { matchId: w1.id, slot: 'chung' });

    expect(groups.find((g) => g.key === 'bracket')).toBeUndefined();   // 같은 대진에 남은 후보가 없으면 묶음도 없다
    const [first] = groups[0].seats;
    expect(first).toMatchObject({ number: expect.stringMatching(/^1\d\d$/), round: '준결승', slot: 'chung', name: expect.stringContaining('합성 선수'), team: expect.stringMatching(/반$/) });
  });

  it('대진이 아닌 경기는 부문 이름(회전 뺀)으로 묶는다', () => {
    const loose = (id, division, chungName, hongName) => ({ id, number: id, division, status: 'pending', chungName, chungTeam: '', hongName, hongTeam: '', next: null, loserNext: null });
    const matches = [
      loose('1', '합성 남자 -50kg 준결승', '합성 가', '합성 나'),
      loose('2', '합성 남자 -50kg 결승', '합성 다', '합성 라'),
      loose('3', '합성 남자 -60kg', '합성 마', '합성 바'),
      loose('4', '합성 여자', '합성 사', '합성 아'),
    ];

    const groups = swapCandidates(matches, { matchId: '1', slot: 'chung' });

    expect(groups.map((g) => [g.key, keysOf(g)])).toEqual([
      ['bracket', ['1:hong', '2:chung', '2:hong']],
      ['section', ['3:chung', '3:hong']],
      ['other', ['4:chung', '4:hong']],
    ]);
  });

  it('부문은 대진 이름에서 체급·조를 뗀 것 — 단체전은 따로', () => {
    expect(sectionOf('9학년 남자 -45kg')).toBe('9학년 남자');
    expect(sectionOf('9학년 남자 +52.5kg')).toBe('9학년 남자');
    expect(sectionOf('9학년 여자 3조')).toBe('9학년 여자');
    expect(sectionOf('9학년 남자 단체전')).toBe('9학년 남자 단체전');
    expect(sectionOf('합성 번외')).toBe('합성 번외');
    expect(sectionOf('9학년 남자 -45kg 1조')).toBe('9학년 남자');   // C-154 체급 안 4명 조 — 체급과 조를 함께 뗀다
  });

  it('바꿀 수 없는 칸이면 후보가 없다', () => {
    const matches = sample();
    const final = matches.find((m) => m.division === `${semis(matches, '9학년 여자')[0].division.replace(/ 준결승$/, '')} 결승`);

    expect(swapCandidates(matches, { matchId: final.id, slot: 'chung' })).toEqual([]);
  });
});
