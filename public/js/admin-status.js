// 현황 탭(PRD F-06, C-63) — 코트별 현재 경기, 상태(대기·진행·휴식·종료 — K19 ⑥), 끝난·남은 경기 수, 기기 연결.
// 5초마다 다시 읽는다. 탭을 떠나면(요소가 문서에서 빠지면) 멈춘다. 코트 서버에 닿지 않으면 '알 수 없음'.
import { deviceSummary, phaseLabel } from '/shared/admin-view.js';
import { kstDateTime } from '/shared/export.js';
import { metricLines } from '/shared/metrics.js';
import { el, replace } from './dom.js';
import { call, errorText } from './admin-ui.js';

const REFRESH_MS = 5_000;

function seatText(seats) {
  if (!seats) return '알 수 없음';
  const on = Object.entries(seats).filter(([, s]) => s.connected).map(([n]) => n);
  return on.length ? `${on.join('·')}번 연결` : '없음';
}

function table(courts) {
  const head = el('tr', {}, ['코트', '현재 경기', '상태', '끝', '남음', '기기', '부심 자리'].map((h) => el('th', { text: h, attrs: { scope: 'col' } })));
  return el('table', { className: 'list status' }, [el('thead', {}, [head]), el('tbody', {}, courts.map((c) => el('tr', { className: c.phase ? '' : 'unknown' }, [
    el('td', { text: c.name }),
    el('td', { className: 'num', text: c.live ? `제${c.live.number}경기` : '—' }),
    el('td', {}, [el('span', { className: `pill ${c.phase ?? 'unknown'}`, text: phaseLabel(c.phase) })]),
    el('td', { className: 'num', text: String(c.done) }), el('td', { className: 'num', text: String(c.remaining) }),
    el('td', { text: deviceSummary(c.devices) }), el('td', { text: seatText(c.seats) }),
  ])))]);
}

/** 대회 단위 측정 요약(F-74, §12) — 끝난 경기의 기록을 합친 값. 목표: 입력→전광판 p95 300·p99 600ms, 끊김 뒤 5초 안 복구 95%. */
async function metricsSection(id) {
  const box = el('section', { className: 'metrics', attrs: { 'aria-label': '측정 요약' } }, [el('h3', { text: '측정 요약(끝난 경기)' })]);
  try {
    const { matches, report } = await call('GET', `/api/admin/tournaments/${encodeURIComponent(id)}/metrics`);
    if (matches === 0) { box.append(el('p', { className: 'hint', text: '아직 측정 기록이 있는 경기가 없습니다.' })); return box; }
    box.append(
      el('p', { className: 'hint', text: `${matches}경기 · 시간은 95%·99% 가 들어온 값 · 목표: 누른 뒤 전광판에 뜨기까지 95%가 0.3초, 99%가 0.6초 안(아래 값에는 전광판까지 가는 마지막 구간이 빠져 있습니다). 끊긴 기기의 95%가 5초 안에 다시 연결.` }),
      el('dl', { className: 'metric-lines' }, metricLines(report).map(([k, v]) => el('div', { className: 'metric' }, [el('dt', { text: k }), el('dd', { className: 'num', text: v })]))),
    );
  } catch (err) {
    box.append(el('p', { className: 'error', text: errorText(err) }));
  }
  return box;
}

/** @param {{ id: string }} ctx */
export async function statusTab(ctx) {
  const path = `/api/admin/tournaments/${encodeURIComponent(ctx.id)}/status`;
  const body = el('div');
  const stamp = el('p', { className: 'hint', attrs: { 'aria-live': 'off' } });
  const root = el('div', {}, [stamp, body, await metricsSection(ctx.id)]);
  const load = async () => {
    try {
      const { courts, at } = await call('GET', path);
      replace(body, table(courts));
      stamp.textContent = `${kstDateTime(at).slice(11, 19)} 기준 · ${REFRESH_MS / 1000}초마다 갱신`;
      stamp.classList.remove('error');
    } catch (err) {
      stamp.textContent = `갱신하지 못했습니다 — ${errorText(err)} (마지막 값을 보입니다)`;
      stamp.classList.add('error');
    }
  };
  await load();
  let busy = false;   // 앞 요청이 끝나기 전에는 다시 부르지 않는다(코트마다 코트 서버를 부르는 요청이다)
  const timer = setInterval(async () => {
    if (!root.isConnected) { clearInterval(timer); return; }
    if (busy || document.hidden) return;   // 숨은 탭에서는 쉰다
    busy = true;
    try { await load(); } finally { busy = false; }
  }, REFRESH_MS);
  return root;
}
