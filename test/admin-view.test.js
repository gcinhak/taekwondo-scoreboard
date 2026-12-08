// 대회 관리 화면의 표시 규칙(public/shared/admin-view.js) — 계획 Task 19, PRD F-02, F-05, F-06, K19 ⑥.
import { describe, expect, it } from 'vitest';
import {
  PRESET_FIELDS, PRESET_GROUPS, changedPaths, checkRuleForm, courtLinks, courtSlips, deviceSummary, fieldValue, matchStatusLabel, moveItem,
  phaseLabel, ruleFacts, ruleStarts, rulesFromForm, rulesSummary, serverErrorPaths,
  NAME_SHOWN_MAX, playerLabel,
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

  it('C-178 전광판 링크를 모르면(보관하기 전에 발급) 전광판 조각은 켜진 전광판은 그대로 쓰고, 다시 열려면 링크도 바꾸는 재발급을 하라고 알린다', () => {
    const [, board] = courtSlips(ORIGIN, { ...COURT, boardKey: undefined });
    expect(board.qr).toBeNull();
    expect(board.facts).toEqual([]);
    expect(board.steps.join(' ')).toContain('이 안내지에 없습니다');
    expect(board.steps.join(' ')).toContain('전광판 링크도 바꾸기');
    expect(board.steps.join(' ')).not.toContain('이번 재발급');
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

  it('초 → ms 의 부동소수 오차만 바로잡고, 정수가 아닌 값은 반올림하지 않아 검사에서 걸린다', () => {
    const values = Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, fieldValue(WT_2026_06, f)]));
    expect(rulesFromForm(WT_2026_06, { ...values, turnWindowMs: '2.01', windowMs: '0.35' })).toMatchObject({ turnWindowMs: 2_010, windowMs: 350 });
    const fractional = rulesFromForm(WT_2026_06, { ...values, 'points.body': '2.5', repeatMs: '0.3333' });
    expect(fractional.points.body).toBe(2.5);
    expect(validatePreset(fractional).errors).toMatchObject({ points: expect.any(String), repeatMs: expect.any(String) });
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

  it('규칙 요약 한 줄 — 표와 고르는 창이 함께 쓴다', () => {
    expect(rulesSummary(WT_2026_06)).toBe('라운드 120초 · 휴식 60초 · 점수차승 15점 · 감점 한도 5 · 부심 3명·인정 2명 · 마지막 10초 소극 감점 2점 · 체급 WT 주니어(15~17세)');
    expect(rulesSummary({ ...WT_2026_06, weightClasses: { male: [41, 45], female: [] } })).toContain('체급 남 3개·여 없음');   // C-153 공식 표가 아니면 개수
    expect(rulesSummary({ ...WT_2026_06, weightClasses: { male: [], female: [] } })).toContain('체급표 없음');
    expect(rulesSummary({ ...KTA_2026, pointGap: null })).toContain('점수차승 없음');
    expect(rulesSummary(KTA_2026)).toBe(ruleFacts(KTA_2026).join(' · '));
  });

  it('고르는 창의 값 꼬리표 — 기본 공식 규칙과 다른 값만 강조한다', () => {
    const [wt, kta, blank] = ruleStarts(PRESETS);
    expect(wt.facts.map((f) => f.text)).toEqual(ruleFacts(WT_2026_06));
    expect(wt.facts.some((f) => f.differs)).toBe(false);
    expect(kta.diffFrom).toBe('WT 2026-06');
    expect(kta.facts.filter((f) => f.differs).map((f) => f.text)).toEqual(['점수차승 12점', '마지막 10초 소극 감점 2점 없음', '체급 KTA 고등부']);
    expect(blank.facts).toEqual([]);
  });
});

describe('F-02 규칙 편집 창 — 묶음, 칸 단위 검사, 바뀐 칸', () => {
  const fill = (rules) => Object.fromEntries(PRESET_FIELDS.map((f) => [f.path, fieldValue(rules, f)]));

  it('칸은 이름 다음에 경기 시간 · 승패와 감점 · 기술별 점수 · 부심 판정 묶음으로, 칸 순서 그대로 나뉜다', () => {
    expect(PRESET_GROUPS.map((g) => g.label)).toEqual(['경기 시간', '승패와 감점', '기술별 점수', '부심 판정']);
    expect(PRESET_GROUPS.map((g) => g.fields.map((f) => f.path))).toEqual([
      ['roundMs', 'restMs', 'kyeshiMs'], ['pointGap', 'penaltyLimit', 'passiveTwoPoints'],
      ['points.punch', 'points.body', 'points.head', 'points.turnMultiplier'], ['judges', 'quorum', 'windowMs', 'turnWindowMs', 'repeatMs'],
    ]);
    expect(['name', ...PRESET_GROUPS.flatMap((g) => g.fields.map((f) => f.path))]).toEqual(PRESET_FIELDS.map((f) => f.path));
  });

  it('빈 칸이 있으면 범위보다 먼저 빈 칸만 칸 순서대로 알린다(점수차승·체크칸은 비어도 된다)', () => {
    const result = checkRuleForm(WT_2026_06, { ...fill(WT_2026_06), roundMs: '', 'points.head': ' ', pointGap: '', quorum: '1' });
    expect(result).toEqual({ ok: false, paths: ['roundMs', 'points.head'], message: '빈 칸을 채우십시오: 라운드 시간, 머리' });
  });

  it('범위를 벗어난 칸을 칸 단위로 — 기술별 점수도 어느 기술인지까지', () => {
    expect(checkRuleForm(WT_2026_06, { ...fill(WT_2026_06), restMs: '15', quorum: '1' }))
      .toEqual({ ok: false, paths: ['restMs', 'quorum'], message: '빨갛게 표시한 칸을 고치십시오: 휴식 시간, 득점 인정 인원' });
    expect(checkRuleForm(WT_2026_06, { ...fill(WT_2026_06), 'points.head': '11', 'points.turnMultiplier': '4' }))
      .toMatchObject({ ok: false, paths: ['points.head', 'points.turnMultiplier'] });
    expect(checkRuleForm(WT_2026_06, { ...fill(WT_2026_06), 'points.turnMultiplier': '1.5', 'points.body': '2.5' }))
      .toMatchObject({ ok: false, paths: ['points.body', 'points.turnMultiplier'] });   // 몰래 반올림해 저장하지 않는다
    expect(checkRuleForm(WT_2026_06, { ...fill(WT_2026_06), name: ' ' })).toMatchObject({ ok: false, paths: ['name'] });
  });

  it('칸에 없는 값(식별 정보 등)의 오류는 칸 표시 없이 문구만', () => {
    expect(checkRuleForm({ ...WT_2026_06, id: 'BAD ID' }, fill(WT_2026_06)))
      .toEqual({ ok: false, paths: [], message: '규칙 식별 정보가 올바르지 않습니다.' });
  });

  it('서버가 거절하면 — 같은 이름(409)은 이름 칸, 칸별 오류는 그 칸(기술별 점수는 네 칸 모두), 그 밖은 칸 없음', () => {
    expect(serverErrorPaths({ code: 'conflict', message: '같은 이름의 규칙이 이미 있습니다.' })).toEqual(['name']);
    expect(serverErrorPaths({ code: 'invalid', fields: { points: '…', roundMs: '…' } }))
      .toEqual(['roundMs', 'points.punch', 'points.body', 'points.head', 'points.turnMultiplier']);
    expect(serverErrorPaths({ code: 'network', message: '연결할 수 없습니다.' })).toEqual([]);
    expect(serverErrorPaths(undefined)).toEqual([]);
  });

  it('정수만 받는 배수 칸은 범위 글에 정수라고 적는다(반올림하지 않으므로)', () => {
    expect(PRESET_FIELDS.find((f) => f.path === 'points.turnMultiplier').hint).toContain('정수');
  });

  it('통과하면 검사한 규칙 값을 돌려준다', () => {
    expect(checkRuleForm(KTA_2026, { ...fill(KTA_2026), name: '중등부 1분 30초', roundMs: '90' }))
      .toMatchObject({ ok: true, value: { name: '중등부 1분 30초', roundMs: 90_000, pointGap: 12, passiveTwoPoints: false } });
  });

  it('바뀐 칸 — 원래 값과 다른 칸만(같은 수를 다르게 적은 것과 이름은 뺀다)', () => {
    const values = fill(WT_2026_06);
    expect(changedPaths(WT_2026_06, values)).toEqual([]);
    expect(changedPaths(WT_2026_06, { ...values, name: '새 이름', roundMs: '90', restMs: '60.0', pointGap: '', passiveTwoPoints: false }))
      .toEqual(['roundMs', 'pointGap', 'passiveTwoPoints']);
  });
});

describe('경기 칸의 선수 표시 — 이름(소속), 길면 이름만 .. 으로(2026-12-02 사용자 요청)', () => {
  it('이름(소속) — 소속이 없으면 이름만, 이름이 없으면 빈 글', () => {
    expect(playerLabel('합성 갑', '9-1')).toEqual({ full: '합성 갑(9-1)', shown: '합성 갑(9-1)' });
    expect(playerLabel('합성 갑', '')).toEqual({ full: '합성 갑', shown: '합성 갑' });
    expect(playerLabel('', '9-1')).toEqual({ full: '', shown: '' });
  });

  it("소속이 'N학년 M반'이면 'N-M'으로 줄여 보인다", () => {
    expect(playerLabel('합성 을', '10학년 1반').full).toBe('합성 을(10-1)');
    expect(playerLabel('합성 을', '9학년1반').full).toBe('합성 을(9-1)');
    expect(playerLabel('합성 을', '가상고').full).toBe('합성 을(가상고)');
  });

  it(`${NAME_SHOWN_MAX}자를 넘으면 괄호 안 소속은 두고 이름만 줄여 '이름..(소속)' — 전체는 full`, () => {
    expect(playerLabel('합성 아주긴이름선수', '10학년 1반')).toEqual({ full: '합성 아주긴이름선수(10-1)', shown: '합성 아주긴..(10-1)' });
    expect(playerLabel('합성 아주긴이름선수', '')).toEqual({ full: '합성 아주긴이름선수', shown: '합성 아주긴이름선수' });
    expect(playerLabel('가'.repeat(NAME_SHOWN_MAX + 1), '').shown).toBe(`${'가'.repeat(NAME_SHOWN_MAX)}..`);
    expect(playerLabel('합성 아주긴이름선수', '가상고등학교체육관').shown).toBe('합성..(가상고등학교체육관)');   // 소속이 길어도 이름은 2자는 보인다
  });
});
