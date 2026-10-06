// 코트 찾기 — 코트 코드(QR·손 입력, F-10)와 전광판 키(F-12). 종료 처리된 대회의 코트는 찾지 않는다(§4.3).
import { hashToken } from './devices.js';

const CODE_RE = /^[A-Z0-9]{4,12}$/;
const BOARD_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const COURT_COLUMNS = 'c.id, c.tournament_id, c.operator_pin_hash, c.judge_pin_hash';

export const isCourtCode = (code) => typeof code === 'string' && CODE_RE.test(code);
export const isBoardKey = (key) => typeof key === 'string' && BOARD_KEY_RE.test(key);

export async function findCourtByCode(db, code) {
  if (!isCourtCode(code)) return null;
  return db.prepare(
    `SELECT ${COURT_COLUMNS} FROM courts c JOIN tournaments t ON t.id = c.tournament_id WHERE c.code = ? AND t.closed_at IS NULL`,
  ).bind(code).first();
}

/** 참여 화면의 코트 확인(F-10) — 코트·대회 이름만(PIN·키 없음). 없거나 닫힌 대회면 null. */
export async function findCourtInfo(db, code) {
  if (!isCourtCode(code)) return null;
  return db.prepare(
    `SELECT c.name, t.name AS tournament FROM courts c JOIN tournaments t ON t.id = c.tournament_id
     WHERE c.code = ? AND t.closed_at IS NULL`,
  ).bind(code).first();
}

/** 전광판 키는 주소에 들어가므로 D1 에는 해시만 둔다. */
export async function findCourtByBoardKey(db, key) {
  if (!isBoardKey(key)) return null;
  return db.prepare(
    `SELECT ${COURT_COLUMNS} FROM courts c JOIN tournaments t ON t.id = c.tournament_id WHERE c.board_key_hash = ? AND t.closed_at IS NULL`,
  ).bind(await hashToken(key)).first();
}
