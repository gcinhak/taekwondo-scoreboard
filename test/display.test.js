// 화면 표시 규칙(public/shared/display.js)과 빠른 '−' 대상(match.js latestScore) — 계획 Task 17·18.
import { describe, expect, it } from 'vitest';
import { clockAt, undecidedNotice } from '../public/shared/display.js';
import { latestScore } from '../public/shared/match.js';

describe('시계 그리기 (화면은 받은 값에서 흐른 시간만 뺀다 — D11)', () => {
  it('가는 시계는 받은 뒤 흐른 만큼 줄고 0 아래로 내려가지 않는다', () => {
    expect(clockAt({ ms: 60_000, running: true, receivedAt: 1_000 }, 1_400)).toBe(59_600);
    expect(clockAt({ ms: 300, running: true, receivedAt: 1_000 }, 2_000)).toBe(0);
  });

  it('멈춘 시계와 값이 없는 시계', () => {
    expect(clockAt({ ms: 60_000, running: false, receivedAt: 1_000 }, 9_000)).toBe(60_000);
    expect(clockAt({ ms: null, running: false, receivedAt: 1_000 }, 9_000)).toBeNull();
  });
});

describe('C-111 빠른 − 의 대상 (그 색·그 기술의 가장 최근 득점)', () => {
  const ev = (id, fields) => ({ id, at: 0, round: 1, ...fields });
  const events = [
    ev('1', { kind: 'score', color: 'chung', tech: 'body', turn: false }),
    ev('2', { kind: 'score', color: 'chung', tech: 'body', turn: false }),
    ev('3', { kind: 'turn', color: 'chung', scoreId: '2' }),
    ev('4', { kind: 'score', color: 'hong', tech: 'head', turn: false }),
    ev('5', { kind: 'cancel', targetId: '4' }),
  ];

  it('회전이 붙은 것과 아닌 것을 나눠 고른다', () => {
    expect(latestScore(events, 1, 'chung', 'body', false)?.id).toBe('1');
    expect(latestScore(events, 1, 'chung', 'body', true)?.id).toBe('2');
  });

  it('취소된 득점이나 다른 라운드는 대상이 아니다 — 없으면 − 를 누를 수 없다', () => {
    expect(latestScore(events, 1, 'hong', 'head', false)).toBeNull();
    expect(latestScore(events, 2, 'chung', 'body', false)).toBeNull();
  });
});

describe('C-167 선수가 정해지지 않은 경기 (F-50)', () => {
  const match = (chung, hong) => ({ number: 7, chung: { name: chung }, hong: { name: hong } });

  it('이름이 빈 쪽을 알린다 — 앞 경기 결과를 기다리는 대진 칸일 수 있다', () => {
    expect(undecidedNotice(match('', '합성 홍'))).toBe('제7경기는 청 선수가 아직 정해지지 않았습니다 — 앞 경기 결과를 기다리는 자리일 수 있습니다.');
    expect(undecidedNotice(match('', '  '))).toBe('제7경기는 청·홍 선수가 아직 정해지지 않았습니다 — 앞 경기 결과를 기다리는 자리일 수 있습니다.');
  });

  it('둘 다 정해졌거나 경기가 없으면 빈 글', () => {
    expect(undecidedNotice(match('합성 청', '합성 홍'))).toBe('');
    expect(undecidedNotice(null)).toBe('');
  });
});
