import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const NOW = 1_780_000_000_000;

async function seed(id) {
  const db = env.DB;
  await db.batch([
    db.prepare('INSERT INTO tournaments (id, name, starts_on, ends_on, delete_after, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, '합성 대회', '2026-11-01', '2026-11-01', NOW + 30 * 86_400_000, NOW),
    db.prepare('INSERT INTO courts (id, tournament_id, name, position, code, operator_pin_hash, judge_pin_hash, board_key_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(`${id}-c1`, id, '1코트', 1, `${id}C1`, 'h-op', 'h-j', `${id}-board`),
    db.prepare('INSERT INTO presets (id, tournament_id, name, rules, builtin, is_default) VALUES (?, ?, ?, ?, ?, 1)')
      .bind(`${id}-p1`, id, 'WT 2026-06', '{}', 'wt-2026-06'),
    db.prepare('INSERT INTO matches (id, tournament_id, court_id, number, position, chung_name, hong_name, preset_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(`${id}-m1`, id, `${id}-c1`, '101', 1, '합성선수 청1', '합성선수 홍1', `${id}-p1`),
    db.prepare('INSERT INTO match_events (match_id, seq, event) VALUES (?, ?, ?)').bind(`${id}-m1`, 1, '{"kind":"score"}'),
    db.prepare('INSERT INTO devices (token_hash, tournament_id, court_id, role, pin_version, created_at, last_seen) VALUES (?, ?, ?, ?, 1, ?, ?)')
      .bind(`${id}-tok`, id, `${id}-c1`, 'judge', NOW, NOW),
    db.prepare('INSERT INTO audit (id, tournament_id, at, actor, action) VALUES (?, ?, ?, ?, ?)')
      .bind(`${id}-a1`, id, NOW, 'admin', 'tournament.create'),
  ]);
}

const count = async (table, where, value) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where} = ?`).bind(value).first()).n;

describe('D1 스키마 (계획 Task 7)', () => {
  it('C-82 D14 대회를 지우면 코트·프리셋·경기·이벤트·기기·감사 기록이 모두 지워진다', async () => {
    // 준비
    await seed('t1');
    await seed('t2');

    // 실행
    await env.DB.prepare('DELETE FROM tournaments WHERE id = ?').bind('t1').run();

    // 확인 — 지운 대회의 행은 하나도 남지 않고, 다른 대회는 그대로다
    for (const table of ['courts', 'presets', 'matches', 'devices', 'audit']) {
      expect(await count(table, 'tournament_id', 't1')).toBe(0);
      expect(await count(table, 'tournament_id', 't2')).toBe(1);
    }
    expect(await count('match_events', 'match_id', 't1-m1')).toBe(0);
    expect(await count('match_events', 'match_id', 't2-m1')).toBe(1);
  });

  it('경기 번호는 대회 안에서 겹칠 수 없다 (F-03)', async () => {
    await seed('t3');

    const duplicate = env.DB.prepare('INSERT INTO matches (id, tournament_id, number, position) VALUES (?, ?, ?, ?)')
      .bind('t3-m2', 't3', '101', 2).run();

    await expect(duplicate).rejects.toThrow(/UNIQUE/);
  });

  it('경기 상태와 기기 역할은 정한 값만 받는다', async () => {
    await seed('t4');

    await expect(env.DB.prepare("UPDATE matches SET status = 'paused' WHERE id = 't4-m1'").run()).rejects.toThrow(/CHECK/);
    await expect(env.DB.prepare("UPDATE devices SET role = 'admin' WHERE token_hash = 't4-tok'").run()).rejects.toThrow(/CHECK/);
  });
});
