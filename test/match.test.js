import { describe, expect, it } from 'vitest';
import { KTA_2026, WT_2026_06 } from '../public/shared/preset.js';
import { apply, createMatch, nextAlarm, tick, view } from '../public/shared/match.js';

const T0 = 1_780_000_000_000;
const FULL = { connectedJudges: 4 };

/**
 * 경기 한 판을 시간과 함께 몰아 주는 도우미. 시간을 흘릴 때는 그 사이의 알람을 차례로 울린다.
 * do()는 명령이 거부되면 실패하고, try()·press()의 결과는 d.last 에 남는다.
 */
const deepFreeze = (o) => {
  Object.values(o).forEach((v) => v && typeof v === 'object' && !Object.isFrozen(v) && deepFreeze(v));
  return Object.freeze(o);
};

function bout({ preset = WT_2026_06, settings, freeze = false } = {}) {
  const keep = (s) => (freeze ? deepFreeze(s) : s);
  let state = keep(createMatch({ id: 'm1', preset, settings }));
  let now = T0;
  let pressNo = 0;
  const out = [];
  const d = {
    get state() { return state; },
    get now() { return now; },
    last: null,
    out,
    view: () => view(state, now),
    to(sec) {
      const target = T0 + Math.round(sec * 1_000);
      for (let alarm = nextAlarm(state); alarm !== null && alarm <= target; alarm = nextAlarm(state)) {
        const r = tick(state, alarm);
        state = keep(r.state);
        out.push(...r.out);
        if (alarm === nextAlarm(state)) break;
      }
      now = target;
      return d;
    },
    try(command, ctx = FULL) {
      const r = apply(state, command, now, ctx);
      if (!r.error) { state = keep(r.state); out.push(...r.out); }
      d.last = r;
      return r;
    },
    do(command, ctx = FULL) {
      const r = d.try(command, ctx);
      if (r.error) throw new Error(`${command.type}: ${r.error.code} ${r.error.message}`);
      return d;
    },
    press(seat, color, button, { pressedAgo = 0 } = {}) {
      pressNo += 1;
      d.try({ type: 'press', id: `p${pressNo}`, seat, color, button, pressedAt: now - pressedAgo, receivedAt: now });
      return d;
    },
    add(color, tech, { turn = false, times = 1 } = {}) {
      for (let i = 0; i < times; i += 1) d.do({ type: 'quick', color, tech, turn, delta: 1, reason: 'referee' });
      return d;
    },
    penalty(color, extra = {}) { return d.do({ type: 'penalty', color, ...extra }); },
  };
  return d;
}

const sounds = (out) => out.filter((o) => o.type === 'sound').map((o) => o.sound);
const lastEvent = (state, kind) => [...state.events].reverse().find((e) => e.kind === kind);
const after = (d, sec) => d.to((d.now - T0) / 1_000 + sec);

describe('시작과 시계 (§6)', () => {
  it('처음에는 1라운드 대기이고 시계는 라운드 시간이다', () => {
    expect(bout().view()).toMatchObject({ phase: 'ready', round: 1, remainingMs: 120_000, running: false });
  });

  it('TC-23 라운드 시간 1:30 프리셋은 1:30에서 시작한다', () => {
    const d = bout({ preset: { ...WT_2026_06, roundMs: 90_000 } });

    d.do({ type: 'start' }).to(10);

    expect(d.view()).toMatchObject({ phase: 'round', remainingMs: 80_000, running: true });
  });

  it('S-26 C-54 연결된 부심이 정족수보다 적으면 시계를 시작할 수 없고, 간이 모드면 된다', () => {
    const d = bout();

    expect(d.try({ type: 'start' }, { connectedJudges: 1 }).error.code).toBe('judges_missing');
    d.do({ type: 'settings', solo: true }, { connectedJudges: 1 });
    expect(d.try({ type: 'start' }, { connectedJudges: 1 }).error).toBeUndefined();
  });

  it('T-02 C-40 정지·재개를 되풀이해도 남은 시간이 정확하다', () => {
    const d = bout().do({ type: 'start' });

    d.to(30.25).do({ type: 'stop' }).to(45).do({ type: 'start' }).to(50.5);

    expect(d.view().remainingMs).toBe(120_000 - 30_250 - 5_500);
  });

  it('C-44 보정은 정지 중에만 되고 이력에 남는다', () => {
    const d = bout().do({ type: 'start' }).to(10);

    expect(d.try({ type: 'adjust', remainingMs: 60_000 }).error.code).toBe('clock_running');
    d.do({ type: 'stop' }).do({ type: 'adjust', remainingMs: 60_000 });

    expect(d.view().remainingMs).toBe(60_000);
    expect(lastEvent(d.state, 'clock')).toMatchObject({ action: 'adjust', remainingMs: 60_000 });
  });

  it('C-41 0:00에 서버가 라운드를 끝내고 버저는 한 번만 울린다', () => {
    const d = bout().do({ type: 'start' });

    d.to(120).to(121).to(130);

    expect(d.view()).toMatchObject({ phase: 'round-end', remainingMs: 0, running: false });
    expect(sounds(d.out).filter((s) => s === 'buzzer')).toHaveLength(1);
  });

  it('C-43 계시 동안 라운드 시계는 멈춘 채 계시 시간을 세고, 0이 되어도 아무것도 판정하지 않는다', () => {
    const d = bout().do({ type: 'start' }).to(20).do({ type: 'stop' }).do({ type: 'kyeshi', action: 'start' });

    d.to(50);
    expect(d.view()).toMatchObject({ remainingMs: 100_000, kyeshiMs: 30_000, phase: 'round' });
    d.do({ type: 'kyeshi', action: 'stop' }).to(60).do({ type: 'kyeshi', action: 'add', ms: 30_000 }).do({ type: 'kyeshi', action: 'start' });
    d.to(200);
    expect(d.view()).toMatchObject({ remainingMs: 100_000, kyeshiMs: 0, phase: 'round' });
    d.do({ type: 'kyeshi', action: 'end' });
    expect(d.view().kyeshiMs).toBeNull();
  });

  it('계시 중에는 라운드 시계를 시작할 수 없다', () => {
    const d = bout().do({ type: 'start' }).to(5).do({ type: 'stop' }).do({ type: 'kyeshi', action: 'start' });

    expect(d.try({ type: 'start' }).error.code).toBe('kyeshi_running');
  });
});

describe('부심 입력과 받는 시간 (J-07, J-08)', () => {
  it('정족수가 일치하면 점수가 오른다', () => {
    const d = bout().do({ type: 'start' }).to(3);

    d.press(1, 'chung', 'body');
    d.to(3.3).press(2, 'chung', 'body');

    expect(d.view().chung.score).toBe(2);
    expect(lastEvent(d.state, 'score')).toMatchObject({ source: 'judges', seats: [1, 2], tech: 'body' });
  });

  it('C-26 정지 뒤 유예 안의 입력은 받고, 유예 뒤·대기 중의 입력은 버리고 그 부심에게 알린다', () => {
    const d = bout();
    expect(d.press(1, 'chung', 'body').last.out).toEqual([expect.objectContaining({ type: 'notify', seat: 1, reason: 'closed' })]);

    d.do({ type: 'start' }).to(10).do({ type: 'stop' });
    d.to(10.5).press(1, 'chung', 'body');
    d.to(10.9).press(2, 'chung', 'body');
    expect(d.view().chung.score).toBe(2);

    d.to(11.2);
    expect(d.press(3, 'chung', 'body').last.out[0]).toMatchObject({ type: 'notify', reason: 'closed' });
  });

  it('C-28 늦게 도착한 입력은 버리고 그 부심에게 알린다', () => {
    const d = bout().do({ type: 'start' }).to(5);

    expect(d.press(1, 'chung', 'body', { pressedAgo: 1_400 }).last.out)
      .toEqual([expect.objectContaining({ type: 'notify', seat: 1, reason: 'late' })]);
  });

  it('C-30 미인정 입력이 누른 자리와 함께 기록에 남는다', () => {
    const d = bout().do({ type: 'start' }).to(5);

    d.press(3, 'hong', 'head');
    d.to(8);

    expect(lastEvent(d.state, 'unrecognized')).toMatchObject({ color: 'hong', button: 'head', seats: [3], round: 1 });
  });

  it('정한 부심 수보다 큰 자리 번호의 입력은 받지 않는다', () => {
    const d = bout().do({ type: 'start' }).to(5);

    expect(d.press(4, 'chung', 'body').last.error.code).toBe('invalid_seat');
  });

  it('TC-37 C-27 만료 직전 타격의 늦은 입력이 반영된 뒤에 라운드 승자를 계산한다', () => {
    // 2:2 동점에서 만료 0.2초 전 A 몸통, 만료 뒤 0.3초 B 몸통
    const d = bout().do({ type: 'start' }).add('chung', 'body').add('hong', 'body');

    d.to(119.8).press(1, 'chung', 'body');
    d.to(120.0);
    expect(d.view()).toMatchObject({ phase: 'round-end', settling: true, suggestion: null });
    d.to(120.3).press(2, 'chung', 'body');
    d.to(125);

    expect(d.view()).toMatchObject({ settling: false, chung: { score: 4 } });
    expect(d.view().suggestion).toEqual({ outcome: 'winner', winner: 'chung', reason: 'points' });
  });

  it('J-08 집계는 시계가 멈춘 뒤 길어도 4초 안에 끝난다', () => {
    // 유예가 끝나는 순간(멈춘 뒤 1.0초) 두 부심이 몸통 — 회전 인정 창 2.0초와 늦은 도착 1.0초를 기다린다
    const d = bout().do({ type: 'start' }).to(121);
    d.press(1, 'chung', 'body').press(2, 'chung', 'body');

    d.to(124);
    expect(d.view().settling).toBe(true);
    d.to(124.001);
    expect(d.view().settling).toBe(false);
  });
});

describe('조기 종료 (§5.4, D16)', () => {
  it('TC-02 C-07 청 12:0에서 머리 3 → 즉시 시계 정지, 집계 뒤 청 라운드 승(점수차) 제시', () => {
    const d = bout().do({ type: 'start' }).to(30).add('chung', 'head', { times: 4 });
    expect(d.view().running).toBe(true);

    d.add('chung', 'head');

    expect(d.view()).toMatchObject({ phase: 'round-end', running: false, remainingMs: 90_000 });
    expect(sounds(d.out)).toContain('alert');
    after(d, 3);
    expect(d.view().suggestion).toEqual({ outcome: 'winner', winner: 'chung', reason: 'gap' });
  });

  it('TC-04 청 14:0은 멈추지 않고 홍 감점으로 15:0이 되면 정지', () => {
    const d = bout().do({ type: 'start' }).to(30).add('chung', 'head', { times: 4 }).add('chung', 'body');
    expect(d.view().phase).toBe('round');

    d.penalty('hong');

    expect(d.view()).toMatchObject({ phase: 'round-end', running: false, chung: { score: 15 } });
  });

  it('TC-05 감점 4회는 그대로, 5회째에 청 라운드 승(감점) 제시', () => {
    const d = bout().do({ type: 'start' }).to(30);
    for (let i = 0; i < 4; i += 1) d.penalty('hong');
    expect(d.view().phase).toBe('round');

    after(d.penalty('hong'), 3);

    expect(d.view().suggestion).toEqual({ outcome: 'winner', winner: 'chung', reason: 'penalty' });
  });

  it('TC-19 C-07 15:0으로 멈춘 뒤 머리 3을 취소하면 제시가 사라지고 재개할 수 있다', () => {
    const d = bout().do({ type: 'start' }).to(30).add('chung', 'head', { times: 5 });
    const last = lastEvent(d.state, 'score');

    d.do({ type: 'cancel', eventId: last.id, reason: 'referee' });

    expect(d.view()).toMatchObject({ phase: 'round', running: false, suggestion: null, chung: { score: 12 } });
    d.do({ type: 'start' }).to(40);
    expect(d.view().remainingMs).toBe(80_000);
  });

  it('TC-26 양 선수에게 함께 준 감점을 청, 홍 차례로 넣으면 첫 입력에 홍 승 제시, 둘째에 선언 요구', () => {
    const d = bout().do({ type: 'start' }).to(30);
    for (let i = 0; i < 4; i += 1) d.penalty('chung').penalty('hong');

    after(d.penalty('chung'), 3);
    expect(d.view().suggestion).toEqual({ outcome: 'winner', winner: 'hong', reason: 'penalty' });
    d.penalty('hong');
    expect(d.view().suggestion).toEqual({ outcome: 'declare', reason: 'both-penalty' });
  });
});

describe('감점 (§5.3)', () => {
  it('TC-13 TC-14 C-03 남은 0:11에는 2점 감점이 거부되고, 0:08에는 감점 수 +1·상대 +2', () => {
    const d = bout().do({ type: 'start' }).to(109);
    expect(d.try({ type: 'penalty', color: 'hong', passive: true }).error.code).toBe('passive_not_allowed');

    d.to(112).penalty('hong', { passive: true });

    expect(d.view()).toMatchObject({ chung: { score: 2 }, hong: { penalties: 1 } });
  });

  it('TC-23 1:30 프리셋에서도 2점 감점은 남은 0:10부터', () => {
    const d = bout({ preset: { ...WT_2026_06, roundMs: 90_000 } }).do({ type: 'start' }).to(79.9);

    expect(d.try({ type: 'penalty', color: 'hong', passive: true }).error).toBeDefined();
    d.to(80).penalty('hong', { passive: true });
    expect(d.view().chung.score).toBe(2);
  });

  it('KTA 2026에서는 2점 감점 선택지가 없다', () => {
    const d = bout({ preset: KTA_2026 }).do({ type: 'start' }).to(115);

    expect(d.try({ type: 'penalty', color: 'hong', passive: true }).error.code).toBe('passive_not_allowed');
  });

  it('TC-15 C-05 시간 만료 3:3이면 심판 판정 요구, 확정 전에 홍 감점 → 청 4:3 승(점수)으로 다시 제시', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'head').add('hong', 'head').to(125);
    expect(d.view().suggestion).toEqual({ outcome: 'declare', reason: 'superiority' });

    d.penalty('hong');

    expect(d.view().suggestion).toEqual({ outcome: 'winner', winner: 'chung', reason: 'points' });
  });

  it('TC-24 시계 만료 뒤 청과 홍이 차례로 감점 5회에 닿으면 선언을 요구하고, 승자 없음으로 확정할 수 있다', () => {
    const d = bout().do({ type: 'start' }).to(125);
    for (let i = 0; i < 5; i += 1) d.penalty('chung');
    for (let i = 0; i < 5; i += 1) d.penalty('hong');

    expect(d.view().suggestion).toEqual({ outcome: 'declare', reason: 'both-penalty' });
    expect(d.try({ type: 'confirm-round' }).error.code).toBe('declaration_required');
    d.do({ type: 'confirm-round', winner: null });
    expect(d.view().rounds[0]).toMatchObject({ round: 1, winner: null });
  });

  it('승자 없음은 양쪽 감점 한도일 때만 고를 수 있다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'head').to(125);

    expect(d.try({ type: 'confirm-round', winner: null }).error.code).toBe('invalid');
  });
});

describe('라운드 확정과 휴식 (§5.4, T-05)', () => {
  const finishRound = (d, winner, endSec) => {
    d.add(winner, 'body').to(endSec);
    return d.do({ type: 'confirm-round' });
  };

  it('C-42 T-05 휴식 시계는 라운드가 끝난 때부터 자동으로 가고, 끝나도 다음 라운드가 저절로 시작되지 않는다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125); // 0:00은 120초, 확정은 125초

    d.to(135);
    expect(d.view()).toMatchObject({ phase: 'rest', restMs: 45_000, round: 1 });
    d.to(200);
    expect(d.view()).toMatchObject({ phase: 'rest', restMs: 0, round: 1 });
    expect(sounds(d.out)).toEqual(expect.arrayContaining(['rest-warning', 'rest-end']));
  });

  it('휴식 중 시작을 누르면 다음 라운드가 0:0에서 시작한다 (R-01)', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125).to(150).do({ type: 'start' });

    expect(d.view()).toMatchObject({ phase: 'round', round: 2, remainingMs: 120_000, chung: { score: 0 } });
  });

  it('T-05 휴식을 건너뛸 수 있다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125).do({ type: 'skip-rest' });

    expect(d.view()).toMatchObject({ phase: 'rest', restMs: 0 });
  });

  it('R-32 C-128 제시와 다른 승자를 확정하면 이력에 남는다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(125);

    d.do({ type: 'confirm-round', winner: 'hong' });

    expect(lastEvent(d.state, 'round')).toMatchObject({ winner: 'hong', suggested: 'chung', overridden: true });
  });

  it('심판 판정(동점 4단계)은 승자를 입력해야 확정된다', () => {
    const d = bout().do({ type: 'start' }).to(125);

    expect(d.try({ type: 'confirm-round' }).error.code).toBe('declaration_required');
    d.do({ type: 'confirm-round', winner: 'hong' });
    expect(d.view().rounds[0].winner).toBe('hong');
  });

  it('집계 중에는 확정할 수 없다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(120.5);

    expect(d.try({ type: 'confirm-round' }).error.code).toBe('settling');
  });

  it('TC-16 C-06 휴식 3초의 감점은 직전 라운드가 기본이고, 다시 확정해야 다음 라운드를 시작한다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 122.5).to(123); // 라운드 끝(120초)부터 3초

    d.penalty('hong');

    expect(lastEvent(d.state, 'penalty').round).toBe(1);
    expect(d.view().rounds[0]).toMatchObject({ stale: true });
    expect(d.try({ type: 'start' }).error.code).toBe('round_unconfirmed');
    d.do({ type: 'confirm-round', round: 1 }).do({ type: 'start' });
    expect(d.view().round).toBe(2);
  });

  it('TC-16 C-06 휴식 20초의 감점은 다음 라운드가 기본이고, 다음 라운드가 청 1:0 홍 감점 1에서 시작한다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125).to(145);

    d.penalty('hong').do({ type: 'start' });

    expect(d.view()).toMatchObject({ round: 2, chung: { score: 1 }, hong: { penalties: 1 } });
  });

  it('R-24 J-14 라운드 끝에서 정확히 5초의 감점은 직전 라운드, 5초가 지나면 다음 라운드, 고른 라운드가 기본보다 앞선다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 122.5);

    d.to(125).penalty('hong');
    expect(lastEvent(d.state, 'penalty').round).toBe(1);
    d.do({ type: 'undo' }).to(125.001).penalty('hong');
    expect(lastEvent(d.state, 'penalty').round).toBe(2);
    d.do({ type: 'undo' });
    d.to(150).penalty('hong', { round: 1 });
    expect(lastEvent(d.state, 'penalty').round).toBe(1);
  });

  it('TC-17 C-10 1·2라운드 모두 청 승 → 3라운드 없이 경기 종료와 청 최종점수승 제시', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125).to(190).do({ type: 'start' });
    finishRound(d, 'chung', 315);

    expect(d.view()).toMatchObject({ phase: 'match-end', suggestion: { outcome: 'winner', winner: 'chung', type: 'PTF' } });
  });

  it('C-10 1:1이면 3라운드로 간다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125).to(190).do({ type: 'start' });
    finishRound(d, 'hong', 315);

    expect(d.view()).toMatchObject({ phase: 'rest', round: 2 });
    d.to(380).do({ type: 'start' });
    expect(d.view().round).toBe(3);
  });

  it('TC-27 C-17 승자 없는 1라운드, 청 승 2라운드 → 3라운드, 홍 승이면 결과를 제시하지 않고 선언을 받는다', () => {
    const d = bout().do({ type: 'start' }).to(125);
    for (let i = 0; i < 5; i += 1) d.penalty('chung').penalty('hong');
    d.do({ type: 'confirm-round', winner: null }).to(190).do({ type: 'start' });
    finishRound(d, 'chung', 315);
    expect(d.view().phase).toBe('rest');

    d.to(380).do({ type: 'start' });
    finishRound(d, 'hong', 505);

    expect(d.view()).toMatchObject({ phase: 'match-end', suggestion: { outcome: 'declare' } });
    expect(d.try({ type: 'confirm-match' }).error.code).toBe('declaration_required');
    d.do({ type: 'confirm-match', resultType: 'NONE', winner: null, note: '합성 메모' });
    expect(d.view()).toMatchObject({ phase: 'final', result: { winner: null, resultType: 'NONE', note: '합성 메모' } });
  });

  it('최종점수승 제시를 그대로 확정하면 경기가 끝난다', () => {
    const d = bout().do({ type: 'start' });
    finishRound(d, 'chung', 125).to(190).do({ type: 'start' });
    finishRound(d, 'chung', 315);

    d.do({ type: 'confirm-match' });

    expect(d.view()).toMatchObject({ phase: 'final', result: { winner: 'chung', resultType: 'PTF' } });
  });
});

describe('경기 결과 (§5.5)', () => {
  it('TC-18 C-11 1라운드 청 승, 2라운드 도중 홍의 주심직권승 → 즉시 경기 종료', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(125).do({ type: 'confirm-round' })
      .to(190).do({ type: 'start' }).to(200);

    d.do({ type: 'confirm-match', resultType: 'RSC', winner: 'hong' });

    expect(d.view()).toMatchObject({ phase: 'final', running: false, result: { resultType: 'RSC', winner: 'hong' } });
  });

  it('C-11 경기 전에도 실격승을 넣을 수 있다 (F-61)', () => {
    expect(bout().do({ type: 'confirm-match', resultType: 'DSQ', winner: 'chung' }).view().phase).toBe('final');
  });

  it('최종점수승은 2선승이 제시된 때만 고를 수 있다', () => {
    expect(bout().do({ type: 'start' }).try({ type: 'confirm-match', resultType: 'PTF', winner: 'chung' }).error.code).toBe('invalid');
  });

  it('R-44 양측 실격 등 승자 없는 결과는 승자를 비워야 하고, 한쪽 승리 유형은 승자가 있어야 한다', () => {
    const d = bout();

    expect(d.try({ type: 'confirm-match', resultType: 'RSC', winner: null }).error.code).toBe('invalid');
    expect(d.try({ type: 'confirm-match', resultType: 'DDQ', winner: 'chung' }).error.code).toBe('invalid');
    d.do({ type: 'confirm-match', resultType: 'DDQ', winner: null });
    expect(d.view().result).toMatchObject({ resultType: 'DDQ', winner: null });
  });

  it('끝난 경기에는 더 이상 입력을 받지 않는다', () => {
    const d = bout().do({ type: 'confirm-match', resultType: 'WDR', winner: 'chung' });

    expect(d.try({ type: 'penalty', color: 'hong' }).error.code).toBe('match_final');
  });
});

describe('정정 (F-54)', () => {
  it('C-111 빠른 가감 +는 득점을 추가하고, −는 그 색·그 기술의 가장 최근 득점을 취소한다', () => {
    const d = bout().do({ type: 'start' }).to(10).add('chung', 'head').add('chung', 'head', { turn: true }).add('chung', 'head');
    const lastPlain = lastEvent(d.state, 'score');

    d.do({ type: 'quick', color: 'chung', tech: 'head', turn: false, delta: -1, reason: 'referee' });

    expect(d.view().chung.score).toBe(9);
    expect(lastEvent(d.state, 'cancel').targetId).toBe(lastPlain.id);
  });

  it('C-111 취소할 득점이 없으면 −가 거부된다', () => {
    const d = bout().do({ type: 'start' });

    expect(d.try({ type: 'quick', color: 'hong', tech: 'body', turn: false, delta: -1, reason: 'referee' }).error.code)
      .toBe('nothing_to_cancel');
  });

  it('F-54 회전 가산만 취소할 수 있다', () => {
    const d = bout().do({ type: 'start' }).to(3);
    d.press(1, 'chung', 'head').press(1, 'chung', 'turn');
    d.to(3.2).press(2, 'chung', 'head').press(2, 'chung', 'turn');
    expect(d.view().chung.score).toBe(6);
    const score = lastEvent(d.state, 'score');

    d.do({ type: 'cancel', eventId: score.id, part: 'turn', reason: 'referee' });

    expect(d.view().chung.score).toBe(3);
  });

  it('C-113 미인정 입력을 골라 득점으로 인정하면 사유와 함께 남고 점수에 반영된다', () => {
    const d = bout().do({ type: 'start' }).to(5);
    d.press(1, 'chung', 'body');
    d.to(9);
    const unrecognized = lastEvent(d.state, 'unrecognized');

    d.do({ type: 'accept', eventId: unrecognized.id, reason: 'referee' });

    expect(d.view().chung.score).toBe(2);
    expect(lastEvent(d.state, 'score')).toMatchObject({ source: 'accepted', from: unrecognized.id, reason: 'referee' });
    expect(d.try({ type: 'accept', eventId: unrecognized.id, reason: 'referee' }).error.code).toBe('conflict');
  });

  it('C-113 회전 표시가 1명뿐이라 미인정된 회전을 인정하면 그 득점이 두 배가 된다', () => {
    const d = bout().do({ type: 'start' }).to(3);
    d.press(1, 'chung', 'body').press(1, 'chung', 'turn');
    d.to(3.2).press(2, 'chung', 'body');
    d.to(7);
    const turnMark = lastEvent(d.state, 'unrecognized');
    expect(turnMark).toMatchObject({ button: 'turn', seats: [1] });

    d.do({ type: 'accept', eventId: turnMark.id, reason: 'referee' });

    expect(d.view().chung.score).toBe(4);
  });

  it('붙을 득점이 없는 미인정 회전은 인정할 수 없다', () => {
    const d = bout().do({ type: 'start' }).to(3);
    d.press(1, 'chung', 'turn');
    d.to(6);

    expect(d.try({ type: 'accept', eventId: lastEvent(d.state, 'unrecognized').id, reason: 'referee' }).error.code).toBe('invalid');
  });

  it('형식이 틀린 부심 입력과 같은 누름의 되풀이는 점수를 바꾸지 않는다', () => {
    const d = bout().do({ type: 'start' }).to(3);

    expect(d.try({ type: 'press', id: 'x', seat: 1, color: 'green', button: 'body', pressedAt: d.now, receivedAt: d.now }).error.code).toBe('invalid');
    expect(d.try({ type: 'press', id: 'y', seat: 1, color: 'chung', button: 'kick', pressedAt: d.now, receivedAt: d.now }).error.code).toBe('invalid');
    d.press(1, 'chung', 'body').press(1, 'chung', 'body');
    expect(d.last.out).toEqual([]);
    expect(d.view().chung.score).toBe(0);
  });

  it('끝난 경기에 들어온 부심 입력은 받지 않고 그 부심에게 알린다', () => {
    const d = bout().do({ type: 'confirm-match', resultType: 'WDR', winner: 'chung' });

    expect(d.press(1, 'chung', 'body').last.out[0]).toMatchObject({ type: 'notify', reason: 'closed' });
  });

  it('잘못된 보정·계시·감점 라운드는 거부한다', () => {
    const d = bout().do({ type: 'start' }).to(5).do({ type: 'stop' });

    expect(d.try({ type: 'adjust', remainingMs: 130_000 }).error.code).toBe('invalid');
    expect(d.try({ type: 'kyeshi', action: 'add', ms: -1 }).error.code).toBe('invalid');
    expect(d.try({ type: 'kyeshi', action: 'jump' }).error.code).toBe('invalid');
    expect(d.try({ type: 'penalty', color: 'hong', round: 3 }).error.code).toBe('invalid');
    expect(d.try({ type: 'skip-rest' }).error.code).toBe('invalid_phase');
  });

  it('C-112 확정한 지난 라운드를 고치면 승자를 다시 계산하고 다시 확정해야 넘어간다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(125).do({ type: 'confirm-round' }).to(140);

    d.do({ type: 'quick', color: 'hong', tech: 'head', turn: false, delta: 1, round: 1, reason: 'referee' });

    expect(d.view().rounds[0]).toMatchObject({ stale: true, suggestion: { winner: 'hong' } });
    expect(d.try({ type: 'start' }).error.code).toBe('round_unconfirmed');
  });

  it('정정에는 사유가 있어야 한다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body');

    expect(d.try({ type: 'quick', color: 'chung', tech: 'body', turn: false, delta: 1 }).error.code).toBe('invalid');
  });
});

describe('되돌리기 (F-58)', () => {
  it('C-78 감점을 되돌린다', () => {
    const d = bout().do({ type: 'start' }).penalty('hong');

    d.do({ type: 'undo' });

    expect(d.view()).toMatchObject({ chung: { score: 0 }, hong: { penalties: 0 } });
  });

  it('C-78 정정(취소)을 되돌리면 원래 득점이 살아난다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'head');
    d.do({ type: 'quick', color: 'chung', tech: 'head', turn: false, delta: -1, reason: 'referee' });

    d.do({ type: 'undo' });

    expect(d.view().chung.score).toBe(3);
  });

  it('되돌리기는 그 사이의 부심 득점을 지우지 않는다', () => {
    const d = bout().do({ type: 'start' }).penalty('hong').to(3);
    d.press(1, 'chung', 'body');
    d.to(3.2).press(2, 'chung', 'body');

    d.do({ type: 'undo' });

    expect(d.view().chung.score).toBe(2);
  });

  it('T-09 C-47 C-78 라운드 확정을 되돌리고 남은 시간을 맞춰 재개할 수 있다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body', { times: 8 }).to(40);
    expect(d.view().phase).toBe('round-end');
    d.do({ type: 'confirm-round' });

    d.do({ type: 'undo' });
    expect(d.view()).toMatchObject({ phase: 'round-end', round: 1 });
    d.do({ type: 'quick', color: 'chung', tech: 'body', turn: false, delta: -1, reason: 'mistake' })
      .do({ type: 'adjust', remainingMs: 95_000 }).do({ type: 'start' }).to(50);

    expect(d.view()).toMatchObject({ phase: 'round', running: true, remainingMs: 85_000 });
  });

  it('T-09 시간 만료로 끝난 라운드도 남은 시간을 보정하면 다시 열린다', () => {
    const d = bout().do({ type: 'start' }).to(125);

    d.do({ type: 'adjust', remainingMs: 5_000 });

    expect(d.view()).toMatchObject({ phase: 'round', remainingMs: 5_000 });
  });

  it('C-78 경기 확정을 되돌린다', () => {
    const d = bout().do({ type: 'confirm-match', resultType: 'WDR', winner: 'hong' });

    d.do({ type: 'undo' });

    expect(d.view()).toMatchObject({ phase: 'ready', result: null });
  });

  it('다음 라운드를 시작한 뒤에는 앞 라운드 확정을 되돌릴 수 없다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(125).do({ type: 'confirm-round' }).to(190).do({ type: 'start' });

    expect(d.try({ type: 'undo' }).error.code).toBe('nothing_to_undo');
  });

  it('되돌릴 것이 없으면 거부한다', () => {
    expect(bout().try({ type: 'undo' }).error.code).toBe('nothing_to_undo');
  });
});

describe('간이 모드와 설정 (F-59, F-60)', () => {
  it('C-31 간이 모드에서는 누르는 즉시 인정된다', () => {
    const d = bout({ settings: { solo: true } }).do({ type: 'start' }, { connectedJudges: 0 }).to(4);

    d.do({ type: 'solo-score', color: 'hong', tech: 'head', turn: true });

    expect(d.view().hong.score).toBe(6);
    expect(lastEvent(d.state, 'score').source).toBe('solo');
  });

  it('C-31 모드 전환과 부심 수 변경은 시계가 멈춘 동안에만 된다', () => {
    const d = bout().do({ type: 'start' }).to(4);

    expect(d.try({ type: 'settings', solo: true }).error.code).toBe('clock_running');
    d.do({ type: 'stop' }).to(10).do({ type: 'settings', solo: true });
    expect(d.view().settings.solo).toBe(true);
  });

  it('간이 모드가 아니면 간이 득점을 받지 않고, 간이 모드에서는 부심 입력을 받지 않는다', () => {
    const judged = bout().do({ type: 'start' });
    const solo = bout({ settings: { solo: true } }).do({ type: 'start' }, { connectedJudges: 0 });

    expect(judged.try({ type: 'solo-score', color: 'hong', tech: 'body', turn: false }).error.code).toBe('not_solo');
    expect(solo.press(1, 'chung', 'body').last.error.code).toBe('solo_mode');
  });

  it('부심 수·정족수를 바꾸면 그 값으로 판정하고, 과반 아래 정족수는 거부한다', () => {
    const d = bout();

    expect(d.try({ type: 'settings', judges: 4, quorum: 2 }).error.code).toBe('invalid');
    d.do({ type: 'settings', judges: 4, quorum: 3 }).do({ type: 'start' }).to(3);
    d.press(1, 'chung', 'body').press(2, 'chung', 'body');
    expect(d.view().chung.score).toBe(0);
    d.press(4, 'chung', 'body');
    expect(d.view().chung.score).toBe(2);
  });
});

describe('M2 리뷰 회귀 시험', () => {
  const twoRounds = () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(125).do({ type: 'confirm-round' }).to(190).do({ type: 'start' });
    return d;
  };

  it('H2 라운드가 도는 중에는 지난 라운드를 다시 확정하지 않는다 — 시계도 그대로', () => {
    const d = twoRounds().to(200).do({ type: 'quick', color: 'hong', tech: 'head', turn: false, delta: 1, round: 1, reason: 'referee' });

    expect(d.try({ type: 'confirm-round' }).error.code).toBe('invalid_phase');
    expect(d.to(230).view()).toMatchObject({ phase: 'round', round: 2, running: true, remainingMs: 80_000 });
  });

  it('H1 H4 다음 라운드가 끝난 뒤 지난 라운드를 다시 확정해야 경기를 확정하거나 다음으로 넘어간다', () => {
    const d = twoRounds().to(200).do({ type: 'quick', color: 'hong', tech: 'head', turn: false, delta: 1, round: 1, reason: 'referee' });
    d.to(330).add('chung', 'body').do({ type: 'confirm-round' });

    expect(d.view().phase).toBe('match-end');
    expect(d.try({ type: 'confirm-match' }).error.code).toBe('round_unconfirmed');
    d.do({ type: 'confirm-round', round: 1 });
    expect(d.view()).toMatchObject({ phase: 'rest', rounds: [{ winner: 'hong', stale: false }, { winner: 'chung' }] });
    d.to(400).do({ type: 'start' });
    expect(d.view().round).toBe(3);
  });

  it('H1 라운드 끝 단계에서 지난 라운드를 먼저 다시 확정할 수도 있다', () => {
    const d = twoRounds().to(200).do({ type: 'quick', color: 'hong', tech: 'head', turn: false, delta: 1, round: 1, reason: 'referee' });
    d.to(330).add('chung', 'body');

    d.do({ type: 'confirm-round', round: 1 });
    expect(d.view()).toMatchObject({ phase: 'round-end', round: 2 });
    d.do({ type: 'confirm-round' });
    expect(d.view()).toMatchObject({ phase: 'rest', round: 2 });
  });

  it('H4 경기 종료 단계에서 라운드를 고치면 최종점수승을 확정할 수 없다', () => {
    const d = twoRounds().add('chung', 'body').to(320).do({ type: 'confirm-round' });
    expect(d.view().phase).toBe('match-end');

    d.do({ type: 'quick', color: 'hong', tech: 'head', turn: false, delta: 1, round: 1, reason: 'referee' });

    expect(d.try({ type: 'confirm-match' }).error.code).toBe('round_unconfirmed');
    expect(d.try({ type: 'confirm-match', resultType: 'PTF', winner: 'chung' }).error.code).toBe('round_unconfirmed');
  });

  it('H3 계시 중에 조기 종료되면 계시도 멈추고, 휴식 뒤 다음 라운드를 시작할 수 있다', () => {
    const d = bout().do({ type: 'start' }).to(10).do({ type: 'stop' }).do({ type: 'kyeshi', action: 'start' }).to(11);
    for (let i = 0; i < 5; i += 1) d.penalty('hong');

    expect(d.view().kyeshiRunning).toBe(false);
    d.to(20).do({ type: 'confirm-round' }).to(100).do({ type: 'start' });
    expect(d.view()).toMatchObject({ phase: 'round', round: 2 });
  });

  it('H5 부심 수를 바꾼 뒤에도 회전 가산은 제 득점에 붙는다', () => {
    const d = bout().do({ type: 'start' }).to(5);
    d.press(1, 'chung', 'body').press(2, 'chung', 'body');
    d.to(8).do({ type: 'stop' }).to(12).do({ type: 'settings', judges: 4, quorum: 3 }).do({ type: 'start' }).to(15);
    for (const seat of [1, 2, 3]) d.press(seat, 'hong', 'head');
    for (const seat of [1, 2, 3]) d.press(seat, 'hong', 'turn');

    expect(d.view()).toMatchObject({ chung: { score: 2 }, hong: { score: 6 } });
  });

  it('M1 부심 입력의 받은 시각은 서버 시각을 쓴다 — 꾸민 미래 시각으로 판정을 열어 둘 수 없다', () => {
    const d = bout().do({ type: 'start' }).to(10);

    d.try({ type: 'press', id: 'fake', seat: 1, color: 'chung', button: 'body', pressedAt: d.now + 3_600_000, receivedAt: d.now + 3_600_000 });
    d.do({ type: 'stop' }).to(20);

    expect(d.try({ type: 'settings', judges: 2 }).error).toBeUndefined();
  });

  it('M2 대기 중에는 남은 시간을 0으로 맞출 수 없다', () => {
    expect(bout().try({ type: 'adjust', remainingMs: 0 }).error.code).toBe('invalid');
  });

  it('M3 시간 만료 뒤 시간을 먼저 주고 점수를 나중에 고쳐도 라운드로 돌아간다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'head', { times: 4 }).add('chung', 'body').to(125).add('chung', 'punch');

    d.do({ type: 'adjust', remainingMs: 30_000 });
    expect(d.view().phase).toBe('round-end');
    d.do({ type: 'quick', color: 'chung', tech: 'punch', turn: false, delta: -1, reason: 'mistake' });

    expect(d.view()).toMatchObject({ phase: 'round', remainingMs: 30_000 });
  });

  it('M4 혼자 누른 발차기를 인정한 뒤 같은 묶음의 회전도 인정할 수 있다', () => {
    const d = bout().do({ type: 'start' }).to(3);
    d.press(1, 'chung', 'body').press(1, 'chung', 'turn');
    d.to(8);
    const [kick, turn] = d.state.events.filter((e) => e.kind === 'unrecognized');

    d.do({ type: 'accept', eventId: kick.id, reason: 'referee' }).do({ type: 'accept', eventId: turn.id, reason: 'referee' });

    expect(d.view().chung.score).toBe(4);
  });

  it('L1 취소할 부분이 turn 이 아니면 거부한다 — 오타로 득점 전체가 취소되지 않게', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'head', { turn: true });

    expect(d.try({ type: 'cancel', eventId: lastEvent(d.state, 'score').id, part: 'turm', reason: 'referee' }).error.code).toBe('invalid');
  });

  it('L2 휴식 중 직전 라운드에 넣은 감점을 되돌리면 다시 확정하지 않아도 된다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(122.5).do({ type: 'confirm-round' }).to(123).penalty('hong');
    expect(d.view().rounds[0].stale).toBe(true);

    d.do({ type: 'undo' });

    expect(d.view().rounds[0].stale).toBe(false);
    expect(d.try({ type: 'start' }).error).toBeUndefined();
  });

  it('L3 미리 넣은 감점으로 이미 조기 종료 조건이면 라운드를 시작하자마자 멈춘다', () => {
    const d = bout();
    for (let i = 0; i < 5; i += 1) d.penalty('hong');

    d.do({ type: 'start' });

    expect(d.view()).toMatchObject({ phase: 'round-end', running: false });
    expect(d.try({ type: 'cancel', eventId: lastEvent(d.state, 'penalty').id, reason: 'mistake' }).error).toBeUndefined();
  });

  it('L4 끝난 경기는 알람이 없고, 경기 확정을 되돌리면 휴식 시계가 다시 간다. 확정으로 멈춘 시계는 기록에 남는다', () => {
    const d = bout().do({ type: 'start' }).add('chung', 'body').to(125).do({ type: 'confirm-round' }).to(150);
    d.do({ type: 'confirm-match', resultType: 'WDR', winner: 'chung' });
    expect(nextAlarm(d.state)).toBeNull();

    d.to(160).do({ type: 'undo' }).to(170);

    expect(d.view()).toMatchObject({ phase: 'rest', restMs: 20_000 });
    const running = bout().do({ type: 'start' }).to(5).do({ type: 'confirm-match', resultType: 'RSC', winner: 'hong' });
    expect(running.state.events.map((e) => e.action ?? e.kind)).toEqual(['start', 'stop', 'match']);
  });

  it('깊이 얼린 상태로 경기 한 판을 끝까지 진행해도 입력을 바꾸지 않는다', () => {
    const d = bout({ freeze: true }).do({ type: 'start' }).to(3);
    d.press(1, 'chung', 'head').press(1, 'chung', 'turn').to(3.2).press(2, 'chung', 'head').press(2, 'chung', 'turn');
    d.penalty('hong').do({ type: 'undo' }).to(125).do({ type: 'confirm-round' }).to(123 + 60).do({ type: 'start' });
    d.add('hong', 'body').to(310).do({ type: 'confirm-round' }).to(380).do({ type: 'start' }).add('chung', 'punch').to(505);
    d.do({ type: 'confirm-round' }).do({ type: 'confirm-match' });

    expect(d.view()).toMatchObject({ phase: 'final', result: { winner: 'chung', resultType: 'PTF' } });
  });
});

describe('알람과 불변성', () => {
  it('nextAlarm은 시계 만료 시각을 알려 주고, 멈추면 없다', () => {
    const d = bout().do({ type: 'start' });

    expect(nextAlarm(d.state)).toBe(T0 + 120_000);
    d.to(10).do({ type: 'stop' });
    expect(nextAlarm(d.state)).toBeNull();
  });

  it('입력 상태를 바꾸지 않는다', () => {
    const state = createMatch({ id: 'm1', preset: WT_2026_06 });

    apply(state, { type: 'start' }, T0, FULL);

    expect(view(state, T0).phase).toBe('ready');
  });

  it('모르는 명령은 거부한다', () => {
    expect(bout().try({ type: 'dance' }).error.code).toBe('invalid');
  });
});

describe('보기의 라운드별 점수 (계획 Task 17 — C-116, F-22, F-23)', () => {
  it('tallies 에 1라운드부터 지금 라운드까지 청·홍 점수·감점이 있다(화면은 계산하지 않는다 — D11)', () => {
    const d = bout();
    d.do({ type: 'penalty', color: 'hong' });

    expect(d.view().tallies).toEqual([
      { round: 1, chung: { score: 1, penalties: 0 }, hong: { score: 0, penalties: 1 } },
    ]);
  });
});
