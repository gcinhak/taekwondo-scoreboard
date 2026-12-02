// WebSocket 메시지 형식(계획 Task 9). 기기 → 서버 메시지를 역할별로 검사해, 정한 필드만 담은 새 객체로 돌려준다.
// 권한은 서버가 검사한다(N-40) — 부심은 누름만, 운영자는 명령만, 전광판은 읽기만. 모르는 필드·프로토타입 키·
// 숫자가 아닌 시각은 모두 거부한다. 운영자 명령으로 부심 누름(press)을 흉내 낼 수 없다.

export const MAX_MESSAGE_CHARS = 4_096;
export const ROLES = Object.freeze(['operator', 'judge', 'board']);

const TEXT_MAX = 200;
const ROUNDS = 3;
const MAX_SEAT = 4;
const ID_RE = /^[A-Za-z0-9:_-]{1,64}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32바이트 base64url
const RESULT_TYPES = new Set(['PTF', 'RSC', 'WDR', 'DSQ', 'DQB', 'NONE', 'DDQ', 'DWR', 'DDB']);

const oneOf = (...values) => (v) => values.includes(v);
const isText = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= TEXT_MAX;
const isInt = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const V = Object.freeze({
  id: (v) => typeof v === 'string' && ID_RE.test(v),
  token: (v) => typeof v === 'string' && TOKEN_RE.test(v),
  time: (v) => typeof v === 'number' && Number.isFinite(v),
  color: oneOf('chung', 'hong'),
  button: oneOf('head', 'body', 'punch', 'turn'),
  tech: oneOf('head', 'body', 'punch'),
  seat: isInt(1, MAX_SEAT),
  round: isInt(1, ROUNDS),
  ms: isInt(0, 600_000),
  count: isInt(0, 10),
  bool: (v) => typeof v === 'boolean',
  text: isText,
  field: (v) => typeof v === 'string' && v.length <= TEXT_MAX,   // 비어도 되는 글자 칸(선수 이름 등 — 길이 검사는 match-list.js)
  winner: (v) => v === null || v === 'chung' || v === 'hong',
  note: (v) => v === null || isText(v),
  object: (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
});
const req = (check) => ({ check, required: true });
const opt = (check) => ({ check, required: false });

const MESSAGES = Object.freeze({
  // as: 'board' — 기록원 토큰으로 그 코트의 전광판 창을 연다(F-67 노트북 한 대 운영). 코트가 기록원 토큰인지 확인한다
  hello: { roles: ROLES, fields: { token: req(V.token), clientAt: req(V.time), as: opt((v) => v === 'board') } },
  pong: { roles: ROLES, fields: { t0: req(V.time), clientAt: req(V.time) } },
  resync: { roles: ROLES, fields: {} },
  beat: { roles: ROLES, fields: {} },                       // 하트비트(S-20) — 서버는 ping 으로 답한다
  press: { roles: ['judge'], fields: { id: req(V.id), color: req(V.color), button: req(V.button), clientAt: req(V.time) } },
  'test-press': { roles: ['judge'], fields: { id: req(V.id), button: req(V.button) } },
  claim: { roles: ['judge'], fields: { seat: req(V.seat) } },
  leave: { roles: ['judge'], fields: {} },                  // [이 기기에서 나가기] — 자리를 지키지 않고 바로 비운다(C-164)
  cmd: { roles: ['operator'], fields: { id: req(V.id), command: req(V.object) } },
  board: { roles: ['board'], fields: { id: req(V.id), sound: req(V.bool) } },   // 전광판 기기 id·소리 켜짐(F-25, F-66)
});

// 경기 정보 칸(운영자의 시작 전 경기 고치기·번외 경기 — F-50). 빠진 칸은 그대로 둔다(고치기) 또는 빈칸(번외).
const MATCH_FIELDS = Object.freeze({
  division: opt(V.field), chungName: opt(V.field), chungTeam: opt(V.field), hongName: opt(V.field), hongTeam: opt(V.field), presetId: opt(V.id),
});

// 운영자 명령 — match.js 의 HANDLERS 에서 press 를 빼고, 코트가 처리하는 load·free-seat·전광판·경기 정보 명령을 더한 것
const COMMANDS = Object.freeze({
  'edit-match': { matchId: req(V.id), ...MATCH_FIELDS },   // 자기 코트의 시작 전 경기 정보(F-50, C-76) — 코트가 처리
  'extra-match': { ...MATCH_FIELDS },                      // 번외 경기 만들기(F-50) — 코트가 처리
  start: {}, stop: {}, undo: {}, 'skip-rest': {},
  load: { matchId: req(V.id) },                             // 경기 불러오기(F-50) — 코트가 처리
  'free-seat': { seat: req(V.seat) },                       // 자리 비우기(F-60) — 코트가 처리
  'board-flip': { board: req(V.id), flipped: req(V.bool) }, // 전광판별 청·홍 좌우(F-26, F-66) — 코트가 처리
  'board-buzz': { board: req(V.id) },                       // 전광판 버저 시험(F-66) — 코트가 처리
  'one-device': { on: req(V.bool) },                        // 노트북 한 대 운영(F-67) — 켜 있는 동안 불러오는 경기는 기록원 직접 입력. 코트가 처리
  'board-bracket': { on: req(V.bool) },                     // 전광판 대진표 보이기(F-09, C-146) — 코트가 처리
  adjust: { remainingMs: req(V.ms) },
  kyeshi: { action: req(oneOf('start', 'stop', 'add', 'end')), ms: opt(V.ms) },
  penalty: { color: req(V.color), passive: opt(V.bool), round: opt(V.round) },
  quick: { color: req(V.color), tech: req(V.tech), turn: req(V.bool), delta: req(oneOf(1, -1)), round: opt(V.round), reason: req(V.text) },
  cancel: { eventId: req(V.id), part: opt(oneOf('turn')), reason: req(V.text) },
  accept: { eventId: req(V.id), reason: req(V.text) },
  settings: { solo: opt(V.bool), judges: opt(V.count), quorum: opt(V.count) },
  'solo-score': { color: req(V.color), tech: req(V.tech), turn: opt(V.bool) },
  'confirm-round': { round: opt(V.round), winner: opt(V.winner) },
  'confirm-match': { resultType: opt((v) => RESULT_TYPES.has(v)), winner: opt(V.winner), note: opt(V.note) },
});

/** 운영자 명령 이름 전부 — 보안 점검(C-92)이 명령마다 다른 역할의 거부를 확인한다. */
export const COMMAND_TYPES = Object.freeze(Object.keys(COMMANDS));

/** 객체의 필드를 규격에 맞춰 검사하고, 규격에 있는 필드만 담은 새 객체를 돌려준다. 맞지 않으면 null. */
function pickFields(obj, type, fields) {
  const keys = Object.keys(obj).filter((k) => k !== 'type');
  if (keys.some((k) => !Object.hasOwn(fields, k))) return null;
  const out = { type };
  for (const [name, { check, required }] of Object.entries(fields)) {
    if (!Object.hasOwn(obj, name)) {
      if (required) return null;
    } else if (check(obj[name])) {
      out[name] = obj[name];
    } else {
      return null;
    }
  }
  return out;
}

function parseCommand(command) {
  const type = command.type;
  if (typeof type !== 'string' || !Object.hasOwn(COMMANDS, type)) return null;
  return pickFields(command, type, COMMANDS[type]);
}

const invalid = { ok: false, code: 'invalid' };

/**
 * @param {string} raw 받은 글자 그대로
 * @param {'operator'|'judge'|'board'} role 서버가 토큰으로 정한 역할
 * @returns {{ok:true, msg:object} | {ok:false, code:'invalid'|'forbidden'|'too_large'}}
 */
export function parseClientMessage(raw, role) {
  if (typeof raw !== 'string') return invalid;
  if (raw.length > MAX_MESSAGE_CHARS) return { ok: false, code: 'too_large' };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid;
  }
  if (!V.object(data) || typeof data.type !== 'string' || !Object.hasOwn(MESSAGES, data.type)) return invalid;
  const spec = MESSAGES[data.type];
  if (!spec.roles.includes(role)) return { ok: false, code: 'forbidden' };
  const msg = pickFields(data, data.type, spec.fields);
  if (!msg) return invalid;
  if (msg.type !== 'cmd') return { ok: true, msg };
  const command = parseCommand(msg.command);
  return command ? { ok: true, msg: { ...msg, command } } : invalid;
}

/** 부심에게 보이는 자리 표 — 자리마다 연결 여부만(누가 앉았는지·기기는 보내지 않는다). 자리 고르기(F-10, F-14)에 쓴다. */
const seatsForJudge = (seats = {}) => Object.fromEntries(Object.entries(seats).map(([n, s]) => [n, { connected: Boolean(s.connected) }]));

/**
 * 역할별 보기(D8, F-43). 부심에게는 점수·감점·다른 부심의 입력·라운드 결과를 보내지 않는다(독립 채점).
 * 모든 역할에 코트·대회 이름(court)과 다음 경기(next — 대기 화면, F-24·F-48)를 준다.
 * @param {'operator'|'judge'|'board'} role
 * @param {object|null} view match.view() 결과(경기가 없으면 null)
 * 전광판에는 그 전광판의 좌우(flipped), 운영자에게는 전광판 목록(boards — F-66), 프리셋 이름(presets — F-50), 진단 자료(diag — F-64)를 더한다.
 * @param {{meta:object|null, court?:object|null, next?:object|null, seat?:number|null, input?:object, seats?:object, queue?:object[],
 *   flipped?:boolean, boards?:object[], presets?:{id:string,name:string,inUse:boolean}[], diag?:object, bracket?:object|null, bracketShow?:boolean,
 *   seatLimit?:number}} ctx
 * 전광판에는 대진표(bracket — 보이기를 켰고 대진이 있을 때만, C-146), 기록원에게는 대진표 보이기 켜짐(bracketShow)과 대진이 있는지(hasBracket).
 * seatLimit 은 부심이 고를 수 있는 자리 수(C-161) — 기록원 보기의 seatLimit, 경기 전 부심 보기의 judges.
 */
export function viewFor(role, view, ctx) {
  const shared = { match: ctx.meta ?? null, court: ctx.court ?? null, next: ctx.next ?? null };
  const limit = Number.isInteger(ctx.seatLimit) ? { judges: ctx.seatLimit } : {};   // 경기 전 자리 수(C-161) — 경기가 있으면 그 경기의 부심 수
  if (role === 'judge') {
    const mine = { seat: ctx.seat ?? null, seats: seatsForJudge(ctx.seats) };
    if (!view) return { ...shared, phase: 'idle', ...mine, ...limit };
    const { phase, round, running, settings } = view;
    return { ...shared, phase, round, running, ...mine, judges: settings.judges, solo: settings.solo, input: ctx.input };
  }
  const base = view ? { ...shared, ...view } : { ...shared, phase: 'idle' };
  if (role === 'operator') {
    return {
      ...base, seats: ctx.seats ?? {}, queue: ctx.queue ?? [], boards: ctx.boards ?? [], presets: ctx.presets ?? [], diag: ctx.diag ?? null,
      oneDevice: ctx.oneDevice === true, bracketShow: ctx.bracketShow !== false, hasBracket: Boolean(ctx.bracket),
      ...(Number.isInteger(ctx.seatLimit) ? { seatLimit: ctx.seatLimit } : {}),
    };
  }
  const bracket = ctx.bracketShow !== false && ctx.bracket ? { bracket: ctx.bracket } : {};
  return { ...base, flipped: ctx.flipped === true, ...bracket };
}
