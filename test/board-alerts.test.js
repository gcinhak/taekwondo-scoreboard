// 운영자 콘솔의 전광판 목록·경고(public/shared/board-alerts.js) — 계획 Task 18, PRD F-25, F-66, C-70, C-130.
import { describe, expect, it } from 'vitest';
import { boardAlertKeys, boardAlerts, boardName, hasNewKey, mergeBoards } from '../public/shared/board-alerts.js';

const board = (id, fields = {}) => ({ id, connected: true, sound: true, flipped: false, ...fields });

describe('전광판 이름', () => {
  it('기기 id 의 끝 4자로 부른다(전광판 화면과 운영자 콘솔이 같은 이름)', () => {
    expect(boardName('b-0123456789abcdef')).toBe('전광판 cdef');
  });
});

describe('C-130 사라진 전광판도 목록에 남긴다', () => {
  it('지금 붙은 전광판은 서버 값 그대로, 전에 봤는데 사라진 것은 끊김으로 더한다', () => {
    const seen = { 'b-a': board('b-a', { flipped: true }), 'b-b': board('b-b') };
    const merged = mergeBoards([board('b-b', { sound: false })], seen);
    expect(merged).toEqual([
      { ...board('b-a', { flipped: true }), connected: false, gone: true },
      board('b-b', { sound: false }),
    ]);
  });

  it('본 적 없고 지금도 없으면 빈 목록이고, 입력을 바꾸지 않는다', () => {
    const seen = Object.freeze({ 'b-a': Object.freeze(board('b-a')) });
    expect(mergeBoards([], {})).toEqual([]);
    expect(() => mergeBoards([], seen)).not.toThrow();
    expect(seen['b-a'].connected).toBe(true);
  });
});

describe('C-70·C-130 전광판 경고', () => {
  it('끊긴 전광판과 소리가 꺼진 전광판을 각각 알린다', () => {
    const list = boardAlerts([board('b-0001', { connected: false }), board('b-0002', { sound: false }), board('b-0003')], true);
    expect(list).toHaveLength(2);
    expect(list[0]).toContain('전광판 0001');
    expect(list[0]).toContain('끊겼습니다');
    expect(list[1]).toContain('전광판 0002');
    expect(list[1]).toContain('소리가 꺼져');
  });

  it('같은 종류의 경고는 한 줄로 묶는다(콘솔 위쪽을 덜 차지하게)', () => {
    const list = boardAlerts([board('b-0001', { sound: false }), board('b-0002', { sound: false })], true);
    expect(list).toHaveLength(1);
    expect(list[0]).toContain('전광판 0001·0002의 소리가 꺼져');
  });

  it('끊긴 전광판은 소리 경고를 따로 내지 않는다', () => {
    expect(boardAlerts([board('b-0001', { connected: false, sound: false })], true)).toHaveLength(1);
  });

  it('경고음 열쇠는 전광판·종류마다 하나 — 묶은 문구가 바뀌어도 새 항목이 있을 때만 울린다', () => {
    const both = boardAlertKeys([board('b-0001', { connected: false }), board('b-0002', { connected: false })], true);
    const one = boardAlertKeys([board('b-0001', { connected: false }), board('b-0002')], true);
    expect(both).toEqual(['down:b-0001', 'down:b-0002']);
    expect(hasNewKey(both, one)).toBe(false);                                   // 하나가 돌아왔다 — 울리지 않는다
    expect(hasNewKey(one, boardAlertKeys([board('b-0001'), board('b-0002', { sound: false })], true))).toBe(true);
    expect(boardAlertKeys([], true)).toEqual(['none']);
    expect(hasNewKey([], [])).toBe(false);
  });

  it('경기를 불러왔는데 전광판이 하나도 없으면 알리고, 경기가 없으면 조용하다', () => {
    expect(boardAlerts([], true)).toEqual(['연결된 전광판이 없습니다.']);
    expect(boardAlerts([], false)).toEqual([]);
  });
});
