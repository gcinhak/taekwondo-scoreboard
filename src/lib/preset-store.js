// 대회별 규칙 프리셋(PRD F-02, D17, 구현 결정 K17). 값 검사는 public/shared/preset.js 의 validatePreset 한 곳에서 한다(C-14).
// 내장 프리셋은 고치지도 지우지도 않는다 — 부문별 값은 복사해 만든다. 경기가 쓰는 프리셋은 지우지 않는다.
// 경기를 불러오면 코트 DO 가 그때의 값을 경기 상태에 담아 고정하므로, 여기서 고쳐도 진행 중·끝난 경기는 바뀌지 않는다(C-13).
import { BUILTIN_PRESETS, DEFAULT_PRESET_ID, validatePreset } from '../../public/shared/preset.js';
import { auditIfChanged, auditStatement } from './audit.js';
import { batchUnique } from './db.js';
import { HttpError } from './http.js';

const DUPLICATE_NAME = '같은 이름의 규칙이 이미 있습니다.';

/** 체급표 없이 저장된 옛 규칙(2026-12-02 전) — 공식 규칙은 그 공식 체급표로, 직접 만든 규칙은 빈 표로 읽는다(C-153). */
function withClasses(rules, builtin) {
  if (rules.weightClasses) return rules;
  const official = BUILTIN_PRESETS.find((p) => p.id === builtin)?.weightClasses;
  return { ...rules, weightClasses: { male: [...(official?.male ?? [])], female: [...(official?.female ?? [])] } };
}

const presetView = (row) => ({
  id: row.id, name: row.name, builtin: row.builtin, isDefault: row.is_default === 1, inUse: row.in_use !== 0,
  rules: withClasses(JSON.parse(row.rules), row.builtin),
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
  if (!result.ok) throw new HttpError('invalid', '규칙 값을 확인해 주십시오.', result.errors);
  return result.value;
}

const runUnique = (db, statements) => batchUnique(db, statements, DUPLICATE_NAME);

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
  return { id, name: rules.name, builtin: null, isDefault: false, inUse: true, rules };
}

/** 프리셋 고치기. 없으면 null, 내장 프리셋이면 409. */
export async function updatePreset(db, { presetId, input, actor, now }) {
  const row = await findPreset(db, presetId);
  if (!row) return null;
  if (row.builtin) throw new HttpError('conflict', '공식 규칙은 고칠 수 없습니다. 복사해서 쓰십시오.');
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
  if (row.builtin) throw new HttpError('conflict', '공식 규칙은 지울 수 없습니다.');
  const [result] = await db.batch([
    db.prepare('DELETE FROM presets WHERE id = ? AND NOT EXISTS (SELECT 1 FROM matches WHERE preset_id = ?)').bind(row.id, row.id),
    auditIfChanged(db, { tournamentId: row.tournament_id, actor, action: 'preset.delete', target: row.id, now }),
  ]);
  if (result.meta.changes !== 1) throw new HttpError('conflict', '이 규칙을 쓰는 경기가 있어 지울 수 없습니다.');
  return true;
}

/**
 * 대회 기본 규칙 바꾸기(C-150 — 2026-12-02 사용자 요청). 규칙 칸을 비운 경기는 넣을 때 기본 규칙을 저장하므로, 이미 넣은 경기는 저절로
 * 따라가지 않는다 — moveMatches 면 옛 기본을 쓰는 시작 전 경기를 함께 새 기본으로 바꾼다(화면이 그때 묻는다). 새 기본은 사용도 켠다.
 * 없으면 null.
 * @returns {Promise<{ moved: number, tournamentId: string } | null>}
 */
export async function setDefaultPreset(db, { presetId, moveMatches, actor, now }) {
  if (typeof moveMatches !== 'boolean') throw new HttpError('invalid');
  const row = await findPreset(db, presetId);
  if (!row) return null;
  const t = row.tournament_id;
  // 옛 기본은 같은 batch 안에서 읽는다 — 두 관리자가 거의 같이 바꿔도 '지금' 기본을 쓰는 경기만 옮기고 감사 기록의 from 도 맞게
  const currentDefault = '(SELECT id FROM presets WHERE tournament_id = ? AND is_default = 1)';
  const move = moveMatches
    ? db.prepare(`UPDATE matches SET preset_id = ? WHERE tournament_id = ? AND status = 'pending' AND preset_id = ${currentDefault} AND preset_id <> ?`).bind(row.id, t, t, row.id)
    : db.prepare('SELECT 1 WHERE 0');   // 옮기지 않을 때의 자리 채움(결과 차례를 같게) — 감사 기록은 moved 0
  const results = await db.batch([
    move,
    // 바로 앞 문장이 바꾼 경기 수를 감사 기록에 — 세는 것과 바꾸는 것 사이에 끼어들 틈이 없게
    db.prepare(`INSERT INTO audit (id, tournament_id, at, actor, action, target, detail)
      VALUES (?, ?, ?, ?, 'preset.default', ?, json_object('from', ${currentDefault}, 'moved', ${moveMatches ? 'changes()' : '0'}))`)
      .bind(crypto.randomUUID(), t, now, actor, row.id, t),
    db.prepare('UPDATE presets SET is_default = CASE WHEN id = ? THEN 1 ELSE 0 END, in_use = CASE WHEN id = ? THEN 1 ELSE in_use END WHERE tournament_id = ?')
      .bind(row.id, row.id, t),
  ]);
  return { moved: moveMatches ? results[0].meta.changes : 0, tournamentId: t };
}

/** 규칙의 [사용] 켜고 끄기(C-151). 끈 규칙은 새 경기·파일·대진에 고를 수 없다(이미 그 규칙인 경기는 그대로). 기본 규칙은 끌 수 없다(409). 없으면 null. */
export async function setPresetUse(db, { presetId, inUse, actor, now }) {
  if (typeof inUse !== 'boolean') throw new HttpError('invalid');
  const row = await findPreset(db, presetId);
  if (!row) return null;
  const [result] = await db.batch([
    db.prepare('UPDATE presets SET in_use = ? WHERE id = ? AND (is_default = 0 OR ? = 1)').bind(inUse ? 1 : 0, row.id, inUse ? 1 : 0),
    auditIfChanged(db, { tournamentId: row.tournament_id, actor, action: 'preset.use', target: row.id, detail: { inUse }, now }),
  ]);
  if (result.meta.changes !== 1) throw new HttpError('conflict', '기본 규칙은 끌 수 없습니다. 다른 규칙을 기본으로 한 뒤 끄십시오.');
  return presetView({ ...row, in_use: inUse ? 1 : 0 });
}
