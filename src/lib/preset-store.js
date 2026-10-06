// 대회별 규칙 프리셋(PRD F-02, D17, 구현 결정 K17). 값 검사는 public/shared/preset.js 의 validatePreset 한 곳에서 한다(C-14).
// 내장 프리셋은 고치지도 지우지도 않는다 — 부문별 값은 복사해 만든다. 경기가 쓰는 프리셋은 지우지 않는다.
// 경기를 불러오면 코트 DO 가 그때의 값을 경기 상태에 담아 고정하므로, 여기서 고쳐도 진행 중·끝난 경기는 바뀌지 않는다(C-13).
import { BUILTIN_PRESETS, DEFAULT_PRESET_ID, validatePreset } from '../../public/shared/preset.js';
import { auditStatement } from './audit.js';
import { isUniqueViolation } from './db.js';
import { HttpError } from './http.js';

const DUPLICATE_NAME = '같은 이름의 프리셋이 이미 있습니다.';

const presetView = (row) => ({
  id: row.id, name: row.name, builtin: row.builtin, isDefault: row.is_default === 1, rules: JSON.parse(row.rules),
});

/** 새 대회에 넣을 내장 프리셋 둘(WT 2026-06 기본, KTA 2026 — C-16). 프리셋 값의 id 는 행 id 와 같게 둔다. */
export function builtinPresetStatements(db, tournamentId) {
  return BUILTIN_PRESETS.map((preset) => {
    const id = crypto.randomUUID();
    return db.prepare('INSERT INTO presets (id, tournament_id, name, rules, builtin, is_default) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, tournamentId, preset.name, JSON.stringify({ ...preset, id }), preset.id, preset.id === DEFAULT_PRESET_ID ? 1 : 0);
  });
}

export async function listPresets(db, tournamentId) {
  const { results } = await db.prepare('SELECT * FROM presets WHERE tournament_id = ? ORDER BY rowid').bind(tournamentId).all();
  return results.map(presetView);
}

/** 범위 검사를 통과한 값. 틀리면 칸별 오류를 담아 400(HttpError). */
function checkedRules(input, id) {
  const result = validatePreset({ ...input, id });
  if (!result.ok) throw new HttpError('invalid', '설정값을 확인해 주십시오.', result.errors);
  return result.value;
}

async function runUnique(db, statements) {
  try {
    await db.batch(statements);
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError('conflict', DUPLICATE_NAME);
    throw err;
  }
}

const findPreset = (db, id) => db.prepare('SELECT * FROM presets WHERE id = ?').bind(id).first();

/** 프리셋 만들기(복사본). 대회가 없으면 null. */
export async function createPreset(db, { tournamentId, input, actor, now }) {
  const tournament = await db.prepare('SELECT id FROM tournaments WHERE id = ?').bind(tournamentId).first();
  if (!tournament) return null;
  const id = crypto.randomUUID();
  const rules = checkedRules(input, id);
  await runUnique(db, [
    db.prepare('INSERT INTO presets (id, tournament_id, name, rules) VALUES (?, ?, ?, ?)').bind(id, tournamentId, rules.name, JSON.stringify(rules)),
    auditStatement(db, { tournamentId, actor, action: 'preset.create', target: id, now }),
  ]);
  return { id, name: rules.name, builtin: null, isDefault: false, rules };
}

/** 프리셋 고치기. 없으면 null, 내장 프리셋이면 409. */
export async function updatePreset(db, { presetId, input, actor, now }) {
  const row = await findPreset(db, presetId);
  if (!row) return null;
  if (row.builtin) throw new HttpError('conflict', '내장 프리셋은 고칠 수 없습니다. 복사해서 쓰십시오.');
  const rules = checkedRules(input, row.id);
  await runUnique(db, [
    db.prepare('UPDATE presets SET name = ?, rules = ? WHERE id = ?').bind(rules.name, JSON.stringify(rules), row.id),
    auditStatement(db, { tournamentId: row.tournament_id, actor, action: 'preset.update', target: row.id, now }),
  ]);
  return presetView({ ...row, name: rules.name, rules: JSON.stringify(rules) });
}

/** 프리셋 지우기. 없으면 false, 내장이거나 경기가 쓰고 있으면 409. 확인과 삭제를 한 문장으로 해 사이에 끼어든 경기도 막는다. */
export async function deletePreset(db, { presetId, actor, now }) {
  const row = await findPreset(db, presetId);
  if (!row) return false;
  if (row.builtin) throw new HttpError('conflict', '내장 프리셋은 지울 수 없습니다.');
  const result = await db.prepare(
    'DELETE FROM presets WHERE id = ? AND NOT EXISTS (SELECT 1 FROM matches WHERE preset_id = ?)',
  ).bind(row.id, row.id).run();
  if (result.meta.changes !== 1) throw new HttpError('conflict', '이 프리셋을 쓰는 경기가 있어 지울 수 없습니다.');
  await auditStatement(db, { tournamentId: row.tournament_id, actor, action: 'preset.delete', target: row.id, now }).run();
  return true;
}
