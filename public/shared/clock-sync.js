// 기기-서버 시각 차 추정(PRD S-04, J-12). 서버가 핑을 보내고 기기가 자기 시각을 실어 답하면 표본 하나가 생긴다.
// 표본의 시각 차 추정 = 기기 시각 − (보낸 시각 + 받은 시각) / 2. 참값은 '추정 ± 왕복의 절반' 안에 있다.
// 왕복이 가장 짧은 표본의 추정을 쓰고, 창 안의 표본이 그 값과 어긋나면 믿지 않는다(구현 결정 K5).

const WINDOW = 8;          // 최근 표본 수
const MIN_SAMPLES = 3;     // 이보다 적으면 믿지 않는다
const TOLERANCE_MS = 50;   // 왕복의 절반에 더해 허용하는 어긋남

export const createSync = () => ({ samples: [] });

/** @param {{serverSent:number, clientAt:number, serverReceived:number}} s */
export function addSample(sync, { serverSent, clientAt, serverReceived }) {
  const rtt = serverReceived - serverSent;
  if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(clientAt)) return sync;
  const offset = clientAt - (serverSent + serverReceived) / 2;
  return { samples: [...sync.samples, { rtt, offset }].slice(-WINDOW) };
}

const best = (sync) => sync.samples.reduce((b, s) => (b === null || s.rtt < b.rtt ? s : b), null);

/** 기기 시각 − 서버 시각(밀리초). 표본이 없으면 null. */
export function offsetOf(sync) {
  const b = best(sync);
  return b === null ? null : Math.round(b.offset);
}

export function isReliable(sync) {
  const b = best(sync);
  if (b === null || sync.samples.length < MIN_SAMPLES) return false;
  return sync.samples.every((s) => Math.abs(s.offset - b.offset) <= s.rtt / 2 + TOLERANCE_MS);
}

/**
 * 기기에서 누른 시각을 서버 시각으로 바꾼다. 믿을 수 없으면 받은 시각을 쓰고(J-12), 결과가 받은 시각보다 뒤여도 받은 시각.
 * @returns {{at:number, reliable:boolean}}
 */
export function toServerTime(sync, clientMs, receivedAt) {
  if (!Number.isFinite(clientMs) || !isReliable(sync)) return { at: receivedAt, reliable: false };
  return { at: Math.min(Math.round(clientMs - best(sync).offset), receivedAt), reliable: true };
}
