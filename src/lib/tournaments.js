// 대회·코트·접속 수단(PRD F-01, F-05, D14, 구현 결정 K12). 대회끼리는 완전히 분리된다(C-121) — 코트 코드·PIN·전광판 키는 코트마다 따로.
// PIN·전광판 키의 원문은 발급 결과로만 돌려주고 D1 에는 해시만 둔다(N-41). 재발급은 코트 단위로 PIN 판을 올린다(C-62).
import { auditIfChanged, auditStatement } from './audit.js';
import { isUniqueViolation } from './db.js';
import { hashToken, newToken } from './devices.js';
import { HttpError } from './http.js';
import { courtAttemptKey, generatePin, hashPin } from './pins.js';
import { builtinPresetStatements, listPresets } from './preset-store.js';

export const MAX_COURTS = 8;
const TOURNAMENT_NAME_MAX = 60;
const COURT_NAME_MAX = 20;
const MAX_SPAN_DAYS = 31;
const DELETE_AFTER_DAYS = 30;                              // D14 — 마지막 날부터 30일 뒤
const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 헷갈리는 0·1·I·L·O 를 뺐다
const CODE_LENGTH = 6;
const INSERT_ATTEMPTS = 3;                                 // 무작위 코드가 겹치면 다시 만든다
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LIST_LIMIT = 200;

const invalid = (message) => new HttpError('invalid', message);

/** 치우침 없는 코트 코드(대문자·숫자 6자). */
export function newCourtCode() {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = '';
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < limit) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

/** 'YYYY-MM-DD' → 그날 0시(UTC 기준 ms). 없는 날짜면 null. */
function dayStart(text) {
  const m = typeof text === 'string' ? DATE_RE.exec(text) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date.getTime() : null;
}

function cleanName(value, max, label) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (name.length < 1 || name.length > max) throw invalid(`${label}은 1~${max}자여야 합니다.`);
  return name;
}

/** 대회 이름·기간 검사. 삭제 기한이 이미 지난 기간(연도를 잘못 적은 경우 등)은 받지 않는다 — 다음 크론에 통째로 지워진다(D14). */
export function validateTournament(input, now) {
  const name = cleanName(input.name, TOURNAMENT_NAME_MAX, '대회 이름');
  const start = dayStart(input.startsOn);
  const end = dayStart(input.endsOn);
  if (start === null || end === null) throw invalid('날짜를 2026-10-06 처럼 적어 주십시오.');
  if (end < start || end - start > MAX_SPAN_DAYS * DAY_MS) throw invalid('대회 기간을 확인해 주십시오.');
  // 날짜는 KST 기준이므로 '마지막 날 + 30일'의 KST 0시
  const deleteAfter = end + DELETE_AFTER_DAYS * DAY_MS - KST_OFFSET_MS;
  if (deleteAfter <= now) throw invalid('대회 마지막 날이 너무 오래전입니다. 날짜를 확인해 주십시오.');
  return { name, startsOn: input.startsOn, endsOn: input.endsOn, deleteAfter };
}

export function validateCourtNames(names) {
  if (!Array.isArray(names) || names.length < 1 || names.length > MAX_COURTS) throw invalid(`코트는 1~${MAX_COURTS}면이어야 합니다.`);
  return names.map((n) => cleanName(n, COURT_NAME_MAX, '코트 이름'));
}

const tournamentView = (r) => ({
  id: r.id, name: r.name, startsOn: r.starts_on, endsOn: r.ends_on, deleteAfter: r.delete_after, closedAt: r.closed_at, createdAt: r.created_at,
});
const courtView = (r) => ({ id: r.id, name: r.name, position: r.position, code: r.code });

/** 운영자·부심 PIN(과 전광판 키)의 원문과 저장할 해시. 두 PIN 은 서로 다르게 — 같으면 부심 PIN 으로 운영자가 된다. */
async function issueSecrets(pinSecret, courtId, withBoardKey) {
  const operatorPin = generatePin();
  let judgePin = generatePin();
  while (judgePin === operatorPin) judgePin = generatePin();
  const boardKey = withBoardKey ? newToken() : null;
  return {
    plain: { operatorPin, judgePin, ...(boardKey ? { boardKey } : {}) },
    operatorHash: await hashPin(operatorPin, pinSecret, courtId, 'operator'),
    judgeHash: await hashPin(judgePin, pinSecret, courtId, 'judge'),
    boardHash: boardKey ? await hashToken(boardKey) : null,
  };
}

/** 새 코트 한 면 — 넣을 문장과 발급 결과(원문 포함). */
async function newCourt(db, pinSecret, { tournamentId, name, position }) {
  const id = crypto.randomUUID();
  const code = newCourtCode();
  const s = await issueSecrets(pinSecret, id, true);
  const statement = db.prepare(
    'INSERT INTO courts (id, tournament_id, name, position, code, operator_pin_hash, judge_pin_hash, board_key_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, tournamentId, name, position, code, s.operatorHash, s.judgeHash, s.boardHash);
  return { statement, court: { id, name, position, code, ...s.plain } };
}

/** build() 가 만든 문장을 한 batch 로 넣는다. 무작위 코드가 겹치면 새로 만들어 다시 한다. */
async function insertWithRetry(db, build) {
  for (let attempt = 1; ; attempt += 1) {
    const { statements, result } = await build();
    try {
      await db.batch(statements);
      return result;
    } catch (err) {
      if (!isUniqueViolation(err) || attempt >= INSERT_ATTEMPTS) throw err;
    }
  }
}

/** 대회 만들기 — 대회, 코트(접속 수단 발급), 내장 프리셋 둘, 감사 기록을 한 batch 로. */
export async function createTournament(db, pinSecret, { input, actor, now }) {
  const t = validateTournament(input, now);
  const names = validateCourtNames(input.courts);
  const id = crypto.randomUUID();
  const tournament = { id, name: t.name, startsOn: t.startsOn, endsOn: t.endsOn, deleteAfter: t.deleteAfter, closedAt: null, createdAt: now };
  return insertWithRetry(db, async () => {
    const made = await Promise.all(names.map((name, i) => newCourt(db, pinSecret, { tournamentId: id, name, position: i + 1 })));
    const statements = [
      db.prepare('INSERT INTO tournaments (id, name, starts_on, ends_on, delete_after, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, t.name, t.startsOn, t.endsOn, t.deleteAfter, now),
      ...made.map((m) => m.statement),
      ...builtinPresetStatements(db, id),
      auditStatement(db, { tournamentId: id, actor, action: 'tournament.create', target: id, detail: { courts: names.length }, now }),
    ];
    return { statements, result: { tournament, courts: made.map((m) => m.court) } };
  });
}

export async function listTournaments(db) {
  const { results } = await db.prepare('SELECT * FROM tournaments ORDER BY starts_on DESC, created_at DESC LIMIT ?').bind(LIST_LIMIT).all();
  return results.map(tournamentView);
}

/**
 * 대회 종료 처리(§4.3) — 모든 PIN·전광판 키·기기 토큰을 무효로 한다(다시 열지 않는다). 이미 닫혔으면 처음 닫은 시각을 둔다.
 * 연결된 기기를 끊는 것(코트 DO /kick)은 부르는 쪽이 한다. 없으면 null.
 */
export async function closeTournament(db, { tournamentId, actor, now }) {
  const [closed, , courts] = await db.batch([
    db.prepare('UPDATE tournaments SET closed_at = COALESCE(closed_at, ?) WHERE id = ? RETURNING *').bind(now, tournamentId),
    auditIfChanged(db, { tournamentId, actor, action: 'tournament.close', target: tournamentId, now }),
    db.prepare('SELECT id FROM courts WHERE tournament_id = ?').bind(tournamentId),
  ]);
  if (closed.results.length === 0) return null;
  return { tournament: tournamentView(closed.results[0]), courtIds: courts.results.map((c) => c.id) };
}

/** 대회 상세 — 코트(코드까지, PIN·키 없음)와 프리셋. 없으면 null. */
export async function getTournament(db, id) {
  const row = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!row) return null;
  const { results } = await db.prepare('SELECT * FROM courts WHERE tournament_id = ? ORDER BY position').bind(id).all();
  return { tournament: tournamentView(row), courts: results.map(courtView), presets: await listPresets(db, id) };
}

/** 코트 더하기(8면까지). 대회가 없으면 null. 동시에 더해 자리 번호가 겹치면 다시 세어 본다. */
export async function addCourt(db, pinSecret, { tournamentId, name: rawName, actor, now }) {
  const name = cleanName(rawName, COURT_NAME_MAX, '코트 이름');
  if (!(await db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId).first())) return null;
  return insertWithRetry(db, async () => {
    const stats = await db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) AS last FROM courts WHERE tournament_id = ?')
      .bind(tournamentId).first();
    if (stats.n >= MAX_COURTS) throw new HttpError('conflict', `코트는 ${MAX_COURTS}면까지 둘 수 있습니다.`);
    const made = await newCourt(db, pinSecret, { tournamentId, name, position: stats.last + 1 });
    const audit = auditStatement(db, { tournamentId, actor, action: 'court.create', target: made.court.id, now });
    return { statements: [made.statement, audit], result: made.court };
  });
}

const findCourt = (db, id) => db.prepare('SELECT * FROM courts WHERE id = ?').bind(id).first();

/** 코트 이름 바꾸기. 없으면 null. */
export async function renameCourt(db, { courtId, name: rawName, actor, now }) {
  const name = cleanName(rawName, COURT_NAME_MAX, '코트 이름');
  const row = await findCourt(db, courtId);
  if (!row) return null;
  await db.batch([
    db.prepare('UPDATE courts SET name = ? WHERE id = ?').bind(name, row.id),
    auditStatement(db, { tournamentId: row.tournament_id, actor, action: 'court.rename', target: row.id, now }),
  ]);
  return courtView({ ...row, name });
}

/**
 * 재발급(K12) — 운영자·부심 PIN 을 함께 새로 만들고 PIN 판을 올려 이전 기기 토큰을 모두 무효로 한다(C-62).
 * boardKey 면 전광판 키도. 연결된 기기를 끊는 것(코트 DO /kick)은 부르는 쪽이 한다. 없으면 null.
 */
export async function reissueCourt(db, pinSecret, { courtId, boardKey, actor, now }) {
  const row = await findCourt(db, courtId);
  if (!row) return null;
  const s = await issueSecrets(pinSecret, row.id, boardKey);
  await db.batch([
    db.prepare(
      `UPDATE courts SET operator_pin_hash = ?, judge_pin_hash = ?, board_key_hash = COALESCE(?, board_key_hash),
         pin_version = pin_version + 1 WHERE id = ?`,
    ).bind(s.operatorHash, s.judgeHash, s.boardHash, row.id),
    // 그 코트의 PIN 합산 잠금도 푼다(C-169 — 옛 PIN 에 대한 틀린 시도는 새 PIN 과 상관없다. 기기별 기록은 하루 뒤 정리)
    db.prepare('DELETE FROM pin_attempts WHERE key IN (?, ?)').bind(...await Promise.all(['operator', 'judge'].map((role) => courtAttemptKey(row.id, role)))),
    auditStatement(db, { tournamentId: row.tournament_id, actor, action: 'court.reissue', target: row.id, detail: { boardKey }, now }),
  ]);
  return { ...courtView(row), ...s.plain };
}
