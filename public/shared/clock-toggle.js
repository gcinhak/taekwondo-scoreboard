// 기록원 시작·정지 한 키(PRD F-52, F-62, C-160). 순수 모듈 — 기록원 화면(public/js/operator.js·operator-panels.js)이 쓴다.
// 시작·정지 키와 큰 버튼은 이 기기가 마지막으로 보낸 시계 명령의 반대를 보낸다. 받은 상태(view.running)만 보고 고르면
// 상태가 늦게 올 때 정지로 누른 키가 다시 'start' 로 나가 버려진다(서버는 이미 가는 시계의 start 를 한 번만 적용한다).
// 보내는 명령은 그대로 결과를 지정하므로(start·stop) 예비 기기와 겹쳐 눌러도 한 번만 적용된다(F-62).

/** 응답을 기다리는 시간 — 넘으면 기다림을 풀고 알린다(다음 키는 받은 상태를 따른다). */
export const CLOCK_REPLY_MS = 5_000;

const OBJECT = Object.freeze({ start: '시작을', stop: '정지를' });
const MISMATCH = Object.freeze({
  start: '시작을 보냈지만 시계가 멈춰 있습니다 — 시계를 확인하세요.',
  stop: '정지를 보냈지만 시계가 가고 있습니다 — 다시 누르세요.',
});
const NO_REPLY = Object.freeze({
  start: '시작을 보냈지만 응답이 없습니다 — 시계가 멈춰 있습니다. 연결을 확인하고 다시 누르세요.',
  stop: '정지를 보냈지만 응답이 없습니다 — 시계가 가고 있습니다. 연결을 확인하고 다시 누르세요.',
});
const wanted = (pending, running) => running === (pending.type === 'start');   // 받은 상태가 보낸 명령대로인가

/**
 * 다음에 보낼 시계 명령.
 * @param {boolean} running 받은 상태의 시계가 가는가
 * @param {{type:'start'|'stop', id:string}|null} pending 응답을 기다리는, 마지막으로 보낸 시계 명령
 * @returns {'start'|'stop'}
 */
export function nextClockCommand(running, pending) {
  const believedRunning = pending ? pending.type === 'start' : running;
  return believedRunning ? 'stop' : 'start';
}

const judged = (pending, running) => ({ pending: null, notice: wanted(pending, running) ? null : MISMATCH[pending.type] });

/**
 * 받은 응답(ack)으로 기다림을 정리한다. 마지막으로 보낸 명령의 응답만 본다 — 앞 명령의 응답은 기다림을 풀지 않는다.
 * 서버는 명령의 상태 방송을 그 응답보다 먼저 보내고(같은 연결, 차례대로) 응답에 그 순번(seq)을 싣는다. 받은 상태가 그 순번에
 * 못 미치면(순번이 건너뛰어 전체 상태를 다시 받는 중) 판단을 미룬다 — ackSeq 를 단 기다림을 돌려주고 settleOnView 가 마저 한다.
 * @param {{type:'start'|'stop', id:string}|null} pending
 * @param {{id:string, ok:boolean, seq?:number}} ack
 * @param {boolean} running 응답을 받은 때의 시계
 * @param {number} [viewSeq] 받은 상태의 순번(모르면 지금 판단)
 * @returns {{pending: object|null, notice: string|null}} 거절이면 알림 없음 — 거절 까닭은 화면이 ack 의 오류 문구로 알린다
 */
export function settleClock(pending, ack, running, viewSeq = Infinity) {
  if (!pending || ack.id !== pending.id) return { pending, notice: null };
  if (!ack.ok) return { pending: null, notice: null };
  if (Number.isInteger(ack.seq) && viewSeq < ack.seq) return { pending: { ...pending, ackSeq: ack.seq }, notice: null };
  return judged(pending, running);
}

/** 상태를 받았다 — 응답이 먼저 와서 미뤄 둔 판단(ackSeq)을, 그 순번에 닿은 상태로 마저 한다. 응답 전의 기다림은 상태만으로 풀지 않는다. */
export function settleOnView(pending, viewSeq, running) {
  if (!pending || pending.ackSeq === undefined || viewSeq < pending.ackSeq) return { pending, notice: null };
  return judged(pending, running);
}

/**
 * 응답을 기다리다 시간이 지났다(CLOCK_REPLY_MS) — 기다림은 푼다. 받은 상태가 보낸 명령과 다를 때만 알릴 글(같으면 null — 상태는 왔다).
 * @returns {string|null}
 */
export function expireClock(pending, running) {
  return pending && !wanted(pending, running) ? NO_REPLY[pending.type] : null;
}

/**
 * 시계 상태 자리에 보일 '보내는 중' — 응답이 올 때까지. 받은 상태로 감추지 않는다: 두 번 누르면 아직 늦은 상태(멈춤)가
 * 마지막 명령(정지)과 우연히 같다. 서버는 상태를 응답 바로 앞에 보내므로 응답이 오면 상태도 와 있다.
 */
export const sendingText = (pending) => (pending ? `${OBJECT[pending.type]} 보내는 중…` : '');
