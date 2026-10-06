// 전광판 소리(PRD F-25) — 라운드 종료 버저, 조기 종료 알림(T-04), 휴식 끝 알림. 파일 없이 WebAudio 로 만든다(CSP media-src 를 넓히지 않게).
// 브라우저 정책 때문에 '시작'을 누른 뒤에만 소리가 난다(playSound('unlock')).
const TONES = Object.freeze({
  buzzer: [{ hz: 220, wave: 'square', start: 0, length: 1.2 }],
  alert: [{ hz: 660, wave: 'square', start: 0, length: 0.25 }, { hz: 660, wave: 'square', start: 0.4, length: 0.25 }],
  'rest-warning': [{ hz: 880, wave: 'sine', start: 0, length: 0.3 }],
  'rest-end': [{ hz: 880, wave: 'sine', start: 0, length: 0.3 }, { hz: 880, wave: 'sine', start: 0.45, length: 0.3 }],
  unlock: [{ hz: 440, wave: 'sine', start: 0, length: 0.05 }],
});
const GAIN = 0.4;
let ctx = null;

/** @param {'buzzer'|'alert'|'rest-warning'|'rest-end'|'unlock'} name */
export function playSound(name) {
  const tones = TONES[name];
  if (!tones) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = t.wave;
      osc.frequency.value = t.hz;
      gain.gain.value = GAIN;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + t.start);
      osc.stop(ctx.currentTime + t.start + t.length);
    }
  } catch { /* 소리를 낼 수 없는 브라우저 — 표시는 그대로(운영자 콘솔이 소리 꺼짐을 경고한다) */ }
}
