// 측정 기록(PRD F-74, §7.2, §12) — 코트 DO 가 경기마다 모으고 결과와 함께 D1 에 남긴다. 순수 모듈.
// 이름·소속·PIN·키·토큰은 넣지 않는다(C-83 — 자리 번호와 시각·개수만). 시험 입력은 여기로 오지 않는다(C-117 — DO 가 넘기지 않는다).
// 구간: 입력→서버 수신(누른 시각은 시각 보정 뒤 — K5), 정족수 마지막 누름→방송(서버 쪽 값 — 전광판까지의 나머지는 M7 실측),
// 한 묶음 안 부심 간 누름 간격, 같은 부심의 재입력 간격, 미인정 비율, 늦어서 버린 입력, 끊김 횟수·시간.

export const MAX_SAMPLES = 500;          // 경기 하나에 표본 종류마다 이만큼 — 코트 저장소·D1 칸을 작게
const MAX_MERGED = 20_000;               // 대회 단위로 합칠 때
const REPRESS_MS = 1_000;                // 이보다 짧은 같은 부심의 다음 누름을 재입력으로 본다(연속 입력 무시 간격 조정 — §14.3)
const RECENT = 32;                       // 묶음 간격을 찾으려고 들고 있는 최근 누름 수
const RECOVER_MS = 5_000;                // §12 '끊김 뒤 5초 안 복구'
const SAMPLE_KEYS = Object.freeze(['pressLatency', 'quorumDelay', 'spread', 'repress', 'downMs']);
const COUNT_KEYS = Object.freeze(['presses', 'late', 'recognized', 'unrecognized', 'disconnects', 'recovered']);

export function createMetrics() {
  return {
    ...Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])), ...Object.fromEntries(SAMPLE_KEYS.map((k) => [k, []])),
    lastPress: {}, recent: [], downSince: {},
  };
}

const push = (list, value, cap = MAX_SAMPLES) => [...list, value].slice(-cap);

/** 표본 요약 — 최근접 순위 백분위(n 개 중 ⌈q·n⌉번째). 표본이 없으면 개수 0. */
export function summarize(samples) {
  if (samples.length === 0) return { count: 0, p50: null, p95: null, p99: null, max: null };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q) => sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)];
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted[sorted.length - 1] };
}

/**
 * 부심 누름 하나(시각 보정 뒤 누른 시각·서버가 받은 시각).
 * @param {object} m
 * @param {{ seat:number, color:string, button:string, pressedAt:number, receivedAt:number }} p
 */
export function observePress(m, { seat, color, button, pressedAt, receivedAt }) {
  const previous = m.lastPress[seat];
  const gap = previous === undefined ? null : pressedAt - previous;
  return {
    ...m,
    presses: m.presses + 1,
    pressLatency: push(m.pressLatency, Math.max(0, receivedAt - pressedAt)),
    repress: gap !== null && gap >= 0 && gap < REPRESS_MS ? push(m.repress, gap) : m.repress,
    lastPress: { ...m.lastPress, [seat]: pressedAt },
    recent: [...m.recent, { seat, color, button, at: pressedAt }].slice(-RECENT),
  };
}

/** 인정된 묶음의 부심들이 누른 시각의 폭 — 각 부심의 같은 색·같은 기술 가장 최근 누름으로. 둘 이상 찾을 때만. */
function spreadOf(recent, { seats, color, tech }) {
  const times = (seats ?? []).map((seat) => recent.filter((p) => p.seat === seat && p.color === color && p.button === tech).at(-1)?.at)
    .filter((t) => t !== undefined);
  return times.length >= 2 ? Math.max(...times) - Math.min(...times) : null;
}

/**
 * 경기 리듀서의 결과(out — 이벤트·알림) 하나를 센다. pressedAt 은 그 결과를 낸 누름(있으면) — 정족수 마지막 누름→방송 지연.
 * @param {object} m
 * @param {{ out: object[], pressedAt?: number, now: number }} p
 */
export function observeOutcome(m, { out, pressedAt, now }) {
  return out.reduce((acc, o) => {
    if (o.type === 'notify' && o.reason === 'late') return { ...acc, late: acc.late + 1 };
    if (o.type !== 'event') return acc;
    const e = o.event;
    if (e.kind === 'unrecognized') return { ...acc, unrecognized: acc.unrecognized + 1 };
    if (e.kind !== 'score' || e.source !== 'judges') return acc;
    const spread = spreadOf(acc.recent, e);
    return {
      ...acc,
      recognized: acc.recognized + 1,
      quorumDelay: Number.isFinite(pressedAt) ? push(acc.quorumDelay, Math.max(0, now - pressedAt)) : acc.quorumDelay,
      spread: spread === null ? acc.spread : push(acc.spread, spread),
    };
  }, m);
}

/** 자리의 연결이 끊기거나 돌아왔을 때. 끊긴 적 없이 붙은 것은 세지 않는다. */
export function observeLink(m, { seat, connected, now }) {
  const since = m.downSince[seat];
  if (!connected) return since === undefined ? { ...m, disconnects: m.disconnects + 1, downSince: { ...m.downSince, [seat]: now } } : m;
  if (since === undefined) return m;
  const down = now - since;
  const { [seat]: _, ...rest } = m.downSince;
  return { ...m, downMs: push(m.downMs, down), recovered: m.recovered + (down <= RECOVER_MS ? 1 : 0), downSince: rest };
}

const ratio = (part, whole) => (whole === 0 ? null : part / whole);

/** 보고 — 숫자만(C-83). 화면·내보내기가 쓴다. */
export function report(m) {
  return {
    presses: m.presses, late: m.late, recognized: m.recognized, unrecognized: m.unrecognized,
    unrecognizedRatio: ratio(m.unrecognized, m.recognized + m.unrecognized),
    disconnects: m.disconnects, recoveredWithin5s: ratio(m.recovered, m.downMs.length),
    ...Object.fromEntries(SAMPLE_KEYS.map((k) => [k, summarize(m[k])])),
  };
}

const seconds = (ms) => `${(ms / 1000).toFixed(2)}초`;
/** 시간 값 — 95%·99% 가 들어온 시간을 이 순서로(화면의 안내문이 순서를 알린다). */
const ms = (s) => (s.count ? `${seconds(s.p95)} · ${seconds(s.p99)} (${s.count}건)` : '—');
const percent = (r) => (r === null ? '—' : `${Math.round(r * 100)}%`);

/** 보고 → 화면 줄([이름, 값]) — 운영자 진단(F-64, C-131)과 대회 관리 현황이 함께 쓴다. §7.2·§12 목표와 견줘 읽는다. */
export function metricLines(r) {
  return [
    ['누른 뒤 접수까지', ms(r.pressLatency)],
    ['득점 인정 뒤 화면 알림까지', ms(r.quorumDelay)],
    ['같은 득점을 누른 부심들의 시간 차', ms(r.spread)],
    ['같은 부심이 다시 누른 간격', ms(r.repress)],
    ['미인정 누름 비율', r.unrecognizedRatio === null ? '—' : `${percent(r.unrecognizedRatio)} (인정 ${r.recognized} · 미인정 ${r.unrecognized})`],
    ['늦게 도착해 버린 누름', `${r.late}건`],
    ['끊김', `${r.disconnects}번${r.downMs.count ? ` · 최대 ${Math.round(r.downMs.max / 100) / 10}초` : ''}`],
    ['끊긴 뒤 5초 안에 다시 연결', percent(r.recoveredWithin5s)],
  ];
}

/** D1 에 남길 모양 — 개수와 표본만(진행 중 상태 — 최근 누름·끊긴 자리 — 는 버린다). mergeMetrics 가 다시 읽는다. */
export const toStored = (m) => ({
  ...Object.fromEntries(COUNT_KEYS.map((k) => [k, m[k]])), ...Object.fromEntries(SAMPLE_KEYS.map((k) => [k, m[k]])),
});

/** 여러 경기의 기록을 합친다(대회 단위). 진행 중 상태(최근 누름·끊긴 자리)는 버린다. */
export function mergeMetrics(list) {
  return list.reduce((acc, m) => ({
    ...acc,
    ...Object.fromEntries(COUNT_KEYS.map((k) => [k, acc[k] + (m?.[k] ?? 0)])),
    ...Object.fromEntries(SAMPLE_KEYS.map((k) => [k, [...acc[k], ...(m?.[k] ?? [])].slice(-MAX_MERGED)])),
  }), createMetrics());
}
