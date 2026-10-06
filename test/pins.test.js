import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { attemptPolicy, generatePin, hashPin, verifyPin } from '../src/lib/pins.js';
import { findDevice, hashToken, issueDevice, newToken } from '../src/lib/devices.js';

const SECRET = 'test-pin-secret-0123456789abcdef'; // 합성 값
const NOW = 1_780_000_000_000;
const MINUTE = 60_000;

describe('PIN (§4.3, F-15)', () => {
  it('PIN 은 숫자 6자리다', () => {
    const pins = Array.from({ length: 50 }, generatePin);

    expect(pins.every((p) => /^\d{6}$/.test(p))).toBe(true);
    expect(new Set(pins).size).toBeGreaterThan(40);
  });

  it('PIN 은 코트·역할마다 다른 해시로 저장되고, 맞는 PIN 만 통과한다', async () => {
    const hash = await hashPin('123456', SECRET, 'c1', 'judge');

    expect(hash).not.toContain('123456');
    expect(await hashPin('123456', SECRET, 'c1', 'operator')).not.toBe(hash);
    expect(await verifyPin('123456', hash, SECRET, 'c1', 'judge')).toBe(true);
    expect(await verifyPin('123457', hash, SECRET, 'c1', 'judge')).toBe(false);
    expect(await verifyPin('123456', hash, SECRET, 'c2', 'judge')).toBe(false);
  });

  it('C-66 다섯 번 틀리면 1분 잠그고, 잠금이 되풀이되면 2배씩 늘린다(상한 30분)', () => {
    // 준비·실행 — 잠금을 일곱 번 겪는다
    let row = null;
    const lockLengths = [];
    let now = NOW;
    for (let lock = 0; lock < 7; lock += 1) {
      for (let i = 0; i < 5; i += 1) {
        expect(attemptPolicy.isLocked(row, now)).toBe(false);
        row = attemptPolicy.recordFailure(row, now);
      }
      expect(attemptPolicy.isLocked(row, now)).toBe(true);
      lockLengths.push(row.locked_until - now);
      now = row.locked_until + 1;
    }

    // 확인
    expect(lockLengths.map((ms) => ms / MINUTE)).toEqual([1, 2, 4, 8, 16, 30, 30]);
  });

  it('네 번까지 틀린 것은 잠그지 않고, 잠금이 풀리는 순간부터 다시 시도할 수 있다', () => {
    let row = null;
    for (let i = 0; i < 4; i += 1) row = attemptPolicy.recordFailure(row, NOW);
    expect(attemptPolicy.isLocked(row, NOW)).toBe(false);

    row = attemptPolicy.recordFailure(row, NOW);
    expect(attemptPolicy.isLocked(row, NOW + MINUTE - 1)).toBe(true);
    expect(attemptPolicy.isLocked(row, NOW + MINUTE)).toBe(false);
  });

  it('입력 행을 바꾸지 않는다', () => {
    const row = Object.freeze({ failures: 2, lockouts: 0, locked_until: 0, updated_at: NOW });

    expect(attemptPolicy.recordFailure(row, NOW).failures).toBe(3);
  });
});

async function seedCourt(tournament, court, pinVersion = 1) {
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO tournaments (id, name, starts_on, ends_on, delete_after, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(tournament, '합성 대회', '2026-11-01', '2026-11-01', NOW + 30 * 86_400_000, NOW),
    env.DB.prepare('INSERT INTO courts (id, tournament_id, name, position, code, operator_pin_hash, judge_pin_hash, board_key_hash, pin_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(court, tournament, '코트', 1, `${court}X`, 'h', 'h', `${court}-board`, pinVersion),
  ]);
}

describe('기기 토큰 (F-13, C-62)', () => {
  it('토큰은 32바이트 base64url 이고 D1 에는 해시만 남는다', async () => {
    await seedCourt('d1', 'd1c');

    const token = await issueDevice(env.DB, { tournamentId: 'd1', courtId: 'd1c', role: 'judge', now: NOW });

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await env.DB.prepare('SELECT token_hash FROM devices WHERE court_id = ?').bind('d1c').all();
    expect(rows.results).toEqual([{ token_hash: await hashToken(token) }]);
    expect(newToken()).not.toBe(newToken());
  });

  it('발급받은 기기는 PIN 없이 같은 역할로 돌아온다', async () => {
    await seedCourt('d2', 'd2c');
    const token = await issueDevice(env.DB, { tournamentId: 'd2', courtId: 'd2c', role: 'operator', now: NOW });

    const device = await findDevice(env.DB, token, NOW + 5_000);

    expect(device).toMatchObject({ tournamentId: 'd2', courtId: 'd2c', role: 'operator' });
  });

  it('C-62 PIN 을 재발급하면(판이 오르면) 이전 토큰은 무효다', async () => {
    await seedCourt('d3', 'd3c');
    const token = await issueDevice(env.DB, { tournamentId: 'd3', courtId: 'd3c', role: 'judge', now: NOW });

    await env.DB.prepare('UPDATE courts SET pin_version = pin_version + 1 WHERE id = ?').bind('d3c').run();

    expect(await findDevice(env.DB, token, NOW)).toBeNull();
  });

  it('§4.3 대회 종료 처리 뒤에는 토큰이 무효다', async () => {
    await seedCourt('d4', 'd4c');
    const token = await issueDevice(env.DB, { tournamentId: 'd4', courtId: 'd4c', role: 'judge', now: NOW });

    await env.DB.prepare('UPDATE tournaments SET closed_at = ? WHERE id = ?').bind(NOW, 'd4').run();

    expect(await findDevice(env.DB, token, NOW + 1)).toBeNull();
  });

  it('모르는 토큰·형식이 틀린 토큰은 찾지 못한다', async () => {
    expect(await findDevice(env.DB, newToken(), NOW)).toBeNull();
    expect(await findDevice(env.DB, 'short', NOW)).toBeNull();
    expect(await findDevice(env.DB, undefined, NOW)).toBeNull();
  });
});
