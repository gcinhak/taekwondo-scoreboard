// 대회 관리 화면의 표시 규칙(public/shared/admin-view.js) — 계획 Task 19, PRD F-02, F-05, F-06, K19 ⑥.
import { describe, expect, it } from 'vitest';
import {
  PRESET_FIELDS, courtLinks, courtSlips, deviceSummary, emptyFields, fieldValue, matchStatusLabel, moveItem, phaseLabel, ruleStarts, rulesFromForm,
  rulesSummary,
} from '../public/shared/admin-view.js';
import { KTA_2026, WT_2026_06, validatePreset } from '../public/shared/preset.js';

const ORIGIN = 'https://tkd.gvcs.site';

describe('K19 ⑥ 현황의 단계 이름 — 코트 DO 의 단계를 대기·진행·휴식·종료로', () => {
  it('단계마다 네 이름 중 하나, 닿지 않은 코트는 알 수 없음', () => {
    expect(['idle', 'ready', 'round', 'round-end', 'rest', 'match-end', 'final'].map(phaseLabel))
      .toEqual(['대기', '대기', '진행', '진행', '휴식', '종료', '종료']);
    expect(phaseLabel(null)).toBe('알 수 없음');
    expect(phaseLabel('뜻밖의 값')).toBe('알 수 없음');
  });

  it('경기 상태 이름(대기·진행·끝)', () => {
    expect(['pending', 'live', 'done'].map(matchStatusLabel)).toEqual(['대기', '진행', '끝']);
  });

  it('연결 기기 요약 — 닿지 않으면 알 수 없음', () => {
    expect(deviceSummary({ operator: 1, judge: 3, board: 2 })).toBe('기록원 1 · 부심 3 · 전광판 2');
    expect(deviceSummary(null)).toBe('알 수 없음');
  });
});

describe('F-05 코트 주소', () => {
  it('부심·운영자 주소는 코드로, 전광판 링크는 키로 만든다(키는 발급 응답에만 있다)', () => {
    const links = courtLinks(ORIGIN, { code: 'K7MP2Q', boardKey: 'k'.repeat(43) });
    expect(links).toEqual({ judge: `${ORIGIN}/c/K7MP2Q`, operator: `${ORIGIN}/op/K7MP2Q`, board: `${ORIGIN}/b/${'k'.repeat(43)}` });
  });

  it('키가 없으면(전광판 키를 바꾸지 않은 재발급) 전광판 링크도 없다', () => {
    expect(courtLinks(ORIGIN, { code: 'K7MP2Q' }).board).toBeNull();
  });

  it('주소에 쓸 수 없는 글자는 인코딩한다', () => {
    expect(courtLinks(ORIGIN, { code: 'A B' }).judge).toBe(`${ORIGIN}/c/A%20B`);
  });
});

describe('F-05 발급 인쇄물 — 잘라서 나눠 주는 세 조각', () => {
  const COURT = { code: 'K7MP2Q', judgePin: '271749', operatorPin: '279179', boardKey: 'k'.repeat(43) };
  const factOf = (slip, kind) => slip.facts.find((f) => f.kind === kind)?.value;

  it('부심·전광판·기록원 순서다 — 기록원(운영자) 조각은 맨 아래(부심이 보지 않게 잘라 낸다)', () => {
    expect(courtSlips(ORIGIN, COURT).map((s) => s.role)).toEqual(['judge', 'board', 'operator']);
  });

  it('부심 조각: 부심 주소 QR, 부심 PIN, QR 이 안 될 때 첫 화면에 넣을 코트 코드', () => {
    const [judge] = courtSlips(ORIGIN, COURT);
    expect(judge.qr).toBe(`${ORIGIN}/c/K7MP2Q`);
    expect(factOf(judge, 'pin')).toBe('271749');
    expect(factOf(judge, 'code')).toBe('K7MP2Q');
    expect(judge.steps.join(' ')).toContain('tkd.gvcs.site');
  });

  it('전광판 조각: 전광판 링크의 QR 과 주소, PIN 은 없다', () => {
    const [, board] = courtSlips(ORIGIN, COURT);
    expect(board.qr).toBe(`${ORIGIN}/b/${'k'.repeat(43)}`);
    expect(factOf(board, 'url')).toBe(board.qr);
    expect(factOf(board, 'pin')).toBeUndefined();
  });

  it('전광판 키를 바꾸지 않은 재발급이면 전광판 조각은 이전 링크를 그대로 쓰라는 안내만', () => {
    const [, board] = courtSlips(ORIGIN, { ...COURT, boardKey: undefined });
    expect(board.qr).toBeNull();
    expect(board.facts).toEqual([]);
    expect(board.steps.join(' ')).toContain('이전');
  });

  it('기록원 조각: 기록원 주소·코트 코드·기록원 PIN, 기록원에게만 준다고 적는다', () => {
    const operator = courtSlips(ORIGIN, COURT)[2];
    expect(operator.qr).toBe(`${ORIGIN}/op/K7MP2Q`);
    expect(factOf(operator, 'url')).toBe(`${ORIGIN}/op/K7MP2Q`);
    expect(factOf(operator, 'code')).toBe('K7MP2Q');
    expect(factOf(operator, 'pin')).toBe('279179');
    expect(operator.audience).toContain('기록원에게만');
  });

  it('기록원 PIN 은 기록원 조각에만 있다 — 부심·전광판 조각에 새지 않는다', () => {
    const [judge, board] = courtSlips(ORIGIN, COURT);
    expect(JSON.stringify([judge, board])).not.toContain(COURT.operatorPin);
  });
});

describe('F-04 순서 바꾸기', () => {
  it('한 칸 옮긴 새 배열을 돌려주고 원본은 그대로', () => {
    const list = Object.freeze(['a', 'b', 'c']);
    expect(moveItem(list, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(list).toEqual(['a', 'b', 'c']);
  });

  it('끝을 넘어가면 그대로', () => {
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
});

describe('F-02 프리셋 편집 칸', () => {
  it('시간은 초, 판정 창은 초(소수), 점수차가 없으면 빈칸으로 보인다', () => {
    const byPath = Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, f]));
    expect(fieldValue(WT_2026_06, byPath.roundMs)).toBe('120');
    expect(fieldValue(WT_2026_06, byPath.windowMs)).toBe('1');
    expect(fieldValue(WT_2026_06, byPath['points.head'])).toBe('3');
    expect(fieldValue(WT_2026_06, byPath.passiveTwoPoints)).toBe(true);
    expect(fieldValue({ ...WT_2026_06, pointGap: null }, byPath.pointGap)).toBe('');
  });

  it('입력을 규칙 값으로 되돌리면 원본과 같고, 바꾼 칸만 바뀐 새 객체다', () => {
    const values = Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, fieldValue(KTA_2026, f)]));
    expect(rulesFromForm(KTA_2026, values)).toEqual(KTA_2026);

    const next = rulesFromForm(KTA_2026, { ...values, name: '중등부 1분 30초', roundMs: '90', pointGap: '', 'points.body': '3', windowMs: '1.2' });
    expect(next).toMatchObject({ name: '중등부 1분 30초', roundMs: 90_000, pointGap: null, windowMs: 1_200, points: { ...KTA_2026.points, body: 3 } });
    expect(KTA_2026.roundMs).toBe(120_000);
    expect(validatePreset(next).ok).toBe(true);
  });

  it('숫자가 아닌 입력은 검사(validatePreset)에서 걸린다', () => {
    const values = Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, fieldValue(WT_2026_06, f)]));
    const bad = rulesFromForm(WT_2026_06, { ...values, roundMs: '두 분' });
    expect(validatePreset(bad).ok).toBe(false);
  });
});

describe('F-02 규칙 만들기 — 공식 규칙을 가져오거나 처음부터', () => {
  const PRESETS = [
    { id: 't-kta', name: 'KTA 2026', builtin: 'kta-2026', isDefault: false, rules: KTA_2026 },
    { id: 't-wt', name: 'WT 2026-06', builtin: 'wt-2026-06', isDefault: true, rules: WT_2026_06 },
    { id: 't-mid', name: '중등부 1분 30초', builtin: null, isDefault: false, rules: { ...KTA_2026, name: '중등부 1분 30초', roundMs: 90_000 } },
  ];
  const fill = (rules) => Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, fieldValue(rules, f)]));

  it('고를 것은 공식 규칙(기본 규칙이 먼저)과 처음부터 만들기 — 직접 만든 규칙은 고르는 창에 없다', () => {
    const starts = ruleStarts(PRESETS);
    expect(starts.map((s) => s.key)).toEqual(['t-wt', 't-kta', 'blank']);
    expect(starts.map((s) => s.label)).toEqual(['WT 2026-06 가져오기', 'KTA 2026 가져오기', '처음부터 만들기']);
  });

  it('공식 규칙을 고르면 그 값이 채워지고 이름만 새로(복사본)', () => {
    const [wt] = ruleStarts(PRESETS);
    expect(wt.from).toBe('WT 2026-06');
    expect(wt.base).toMatchObject({ ...WT_2026_06, name: 'WT 2026-06 복사본' });
    expect(wt.summary).toBe(rulesSummary(WT_2026_06));
  });

  it('처음부터 만들기는 모든 칸이 비어 있다(체크칸은 꺼짐)', () => {
    const blank = ruleStarts(PRESETS).at(-1);
    for (const f of PRESET_FIELDS) expect(fieldValue(blank.base, f)).toBe(f.kind === 'bool' ? false : '');
  });

  it('처음부터 모든 칸을 채우면 검사를 통과하고, 한 칸이라도 비면 그 칸이 걸린다', () => {
    const blank = ruleStarts(PRESETS).at(-1).base;
    const values = { ...fill(KTA_2026), name: '초등부 1분' , roundMs: '60' };
    expect(validatePreset(rulesFromForm(blank, values))).toMatchObject({ ok: true, value: { name: '초등부 1분', roundMs: 60_000, points: KTA_2026.points } });
    const missing = validatePreset(rulesFromForm(blank, { ...values, restMs: '' }));
    expect(missing.ok).toBe(false);
    expect(Object.keys(missing.errors)).toEqual(['restMs']);
  });

  it('빈 칸 이름을 칸 순서대로 — 점수차승(비우면 사용 안 함)과 체크칸은 비어도 된다', () => {
    const values = { ...fill(KTA_2026), roundMs: ' ', 'points.head': '', pointGap: '' };
    expect(emptyFields(values)).toEqual(['라운드 시간', '머리']);
    expect(emptyFields(fill(KTA_2026))).toEqual([]);
  });

  it('규칙 요약 한 줄 — 표와 고르는 창이 함께 쓴다', () => {
    expect(rulesSummary(WT_2026_06)).toBe('라운드 120초 · 휴식 60초 · 점수차승 15점 · 감점 한도 5 · 부심 3명·인정 2명 · 마지막 10초 소극 감점 2점');
    expect(rulesSummary({ ...KTA_2026, pointGap: null })).toContain('점수차승 없음');
  });
});
