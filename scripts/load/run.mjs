// 부하 시험(계획 Task 22 — PRD §13.1 P, N-20, N-22, C-57, C-91). 합성 대회를 만들고 코트마다 12대를 붙여 초당 3회 입력을 보낸 뒤
// 지연(p95·p99)·오류·유실·상태 일치를 보고하고 목표에 맞는지 판정한다. 로컬 workerd 값은 참고이고 판정은 배포 뒤(M7)에 한다.
//
// 사용: node scripts/load/run.mjs [--base http://127.0.0.1:8787] [--courts 8] [--minutes 10] [--noise 50] [--keep]
//   관리자 쿠키: LOAD_ADMIN_COOKIE(배포 환경 — 필수, 브라우저에서 복사) 또는 로컬 주소면 .dev.vars 의 SESSION_SECRET 으로 서명.
//   --noise N: 1코트에만 초당 N개의 잘못된·과다 메시지를 넣는다(C-57 — 다른 코트가 그대로인지 본다). 0 이면 끈다. 코트가 둘 이상이어야 한다.
//   --keep: 끝난 뒤 합성 대회를 지우지 않는다.
// 주의: 로컬 wrangler dev 는 src/ 를 고치면 다시 읽어 연결을 끊는다 — 도는 동안 소스를 고치지 않는다.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { summarize } from '../../public/shared/metrics.js';
import { signSession } from '../../src/lib/session.js';
import { runCourt } from './court.mjs';

const MAX_COURTS = 8;
const SESSION_TTL_SEC = 3_600;
const NOISE_REACH = 0.9;               // 잡음의 이만큼은 서버가 받아 거부했어야 한다(끝에 날아가던 것은 뺀다)
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
const TARGETS = Object.freeze({        // PRD §7.2 — 판정에 쓴다
  pressRtt: { p95: 150, p99: 400, label: '누름 → ack 왕복(누름→서버의 위 한계, N-22 처리 시간 포함)' },
  boardLatency: { p95: 300, p99: 600, label: '정족수 마지막 누름 → 전광판 점수' },
  clockLatency: { p95: 300, p99: null, label: '시계 시작·정지 → 전광판' },
});
const TOOK = Object.freeze({ p95: 50, label: '서버 처리 시간(ack took — 참고: workerd 시각은 I/O 사이에만 흐른다)' });

function readOptions() {
  const { values } = parseArgs({
    options: {
      base: { type: 'string', default: 'http://127.0.0.1:8787' },
      courts: { type: 'string', default: String(MAX_COURTS) },
      minutes: { type: 'string', default: '10' },
      noise: { type: 'string', default: '50' },
      keep: { type: 'boolean', default: false },
    },
  });
  const courts = Number(values.courts);
  const minutes = Number(values.minutes);
  const noise = Number(values.noise);
  if (!Number.isInteger(courts) || courts < 1 || courts > MAX_COURTS) throw new Error(`--courts 는 1~${MAX_COURTS} 입니다.`);
  if (!(minutes > 0)) throw new Error('--minutes 는 0보다 커야 합니다.');
  if (!(noise >= 0)) throw new Error('--noise 는 0 이상입니다.');
  if (noise > 0 && courts < 2) console.warn('경고: 코트가 하나면 C-57(다른 코트 영향)을 볼 수 없어 잡음을 끕니다.');
  const base = values.base.replace(/\/$/, '');
  return { base, wsBase: base.replace(/^http/, 'ws'), courts, durationMs: minutes * 60_000, noise: courts > 1 ? noise : 0, keep: values.keep };
}

async function adminCookie(base) {
  if (process.env.LOAD_ADMIN_COOKIE) return process.env.LOAD_ADMIN_COOKIE;
  if (!LOCAL_HOSTS.has(new URL(base).hostname)) throw new Error('로컬이 아닌 주소에는 LOAD_ADMIN_COOKIE 가 필요합니다.');
  const vars = readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8');
  const secret = /^SESSION_SECRET=(.+)$/m.exec(vars)?.[1]?.trim();
  if (!secret) throw new Error('.dev.vars 에 SESSION_SECRET 이 없습니다(또는 LOAD_ADMIN_COOKIE 를 주십시오).');
  const email = process.env.LOAD_ADMIN_EMAIL ?? 'boot@gvcs-mg.org';
  return `__Host-tkd_session=${await signSession(email, secret, SESSION_TTL_SEC)}`;
}

function adminApi(base, cookie) {
  return async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${data.error?.code ?? ''}`);
    return data;
  };
}

/** 합성 대회 — 코트 N면, 코트마다 경기 하나. */
async function setup(api, courtCount) {
  const courts = Array.from({ length: courtCount }, (_, i) => `${i + 1}코트`);
  const name = `합성 부하 시험 ${new Date().toISOString()}`;
  const created = await api('POST', '/api/admin/tournaments', { name, startsOn: '2099-11-07', endsOn: '2099-11-07', courts });
  const matches = [];
  for (const court of created.courts) {
    const { match } = await api('POST', `/api/admin/tournaments/${created.tournament.id}/matches`, {
      courtId: court.id, division: '합성 부문', chungName: '합성선수 청', chungTeam: '가상중', hongName: '합성선수 홍', hongTeam: '가상고',
    });
    matches.push(match);
  }
  return { tournament: created.tournament, courts: created.courts, matches };
}

const meets = (s, t) => s.count > 0 && s.p95 <= t.p95 && (!t.p99 || s.p99 <= t.p99);
const fmt = (s) => (s.count ? `p50 ${s.p50} · p95 ${s.p95} · p99 ${s.p99} · 최대 ${s.max} ms (${s.count}건)` : '표본 없음');

/** 지연 목표 — 잡음 없는 코트들과 잡음 코트를 따로 본다(C-57: 잡음이 다른 코트의 지연을 바꾸지 않아야 한다). */
function latencyLines(groups) {
  const lines = [];
  let pass = true;
  for (const [title, results] of groups) {
    if (results.length === 0) continue;
    lines.push(`[${title}]`);
    for (const [key, target] of Object.entries(TARGETS)) {
      const s = summarize(results.flatMap((r) => r[key]));
      const ok = meets(s, target);
      pass &&= ok;
      lines.push(`${ok ? '통과' : '미달'}  ${target.label}: ${fmt(s)} — 목표 p95 ${target.p95}${target.p99 ? `, p99 ${target.p99}` : ''}`);
    }
    const took = summarize(results.flatMap((r) => r.took));
    lines.push(`참고  ${TOOK.label}: ${fmt(took)} — 목표 p95 ${TOOK.p95}`);
  }
  return { pass, lines };
}

/** 코트별 — 오류·유실·끊김 0, 운영자·전광판 점수가 보낸 기술 수와 같음, 잡음 코트는 잡음이 실제로 서버에 닿았는지. */
function courtLine(r, i) {
  const errors = Object.entries(r.errors).map(([c, n]) => `${c} ${n}`).join(', ') || '없음';
  const noiseOk = r.noise === 0 || r.noiseRejected >= r.noise * NOISE_REACH;
  const ok = r.lost === 0 && r.drops === 0 && Object.keys(r.errors).length === 0 && r.consistent && noiseOk;
  const noise = r.noise ? `(잡음 ${r.noise}건 — 서버 거부 ${r.noiseRejected}건${noiseOk ? '' : ', 닿지 않음'})` : '';
  const boards = r.boards.map((b) => `${b.chung}:${b.hong}`).join(' / ');
  return { ok, line: `${ok ? '통과' : '미달'}  ${i + 1}코트${noise}: 기술 ${r.events} · 운영자 ${r.final.chung}:${r.final.hong} · 전광판 ${boards}`
    + ` · 유실 ${r.lost} · 끊김 ${r.drops} · 오류 ${errors} · 전광판 p95 ${summarize(r.boardLatency).p95 ?? '-'} ms` };
}

function report(settled) {
  const failed = settled.map((s, i) => [s, i]).filter(([s]) => s.status === 'rejected');
  const done = settled.map((s, i) => [s.value, i]).filter(([v]) => v);
  const quiet = done.filter(([r]) => r.noise === 0).map(([r]) => r);
  const noisy = done.filter(([r]) => r.noise > 0).map(([r]) => r);
  const latency = latencyLines([['잡음 없는 코트', quiet], ['잡음 코트', noisy]]);
  const courts = done.map(([r, i]) => courtLine(r, i));
  const lines = [...latency.lines, ...courts.map((c) => c.line), ...failed.map(([s, i]) => `미달  ${i + 1}코트: 실행 실패 — ${s.reason?.message ?? s.reason}`)];
  return { pass: failed.length === 0 && latency.pass && courts.every((c) => c.ok), lines };
}

async function main() {
  const opts = readOptions();
  const api = adminApi(opts.base, await adminCookie(opts.base));
  const { tournament, courts, matches } = await setup(api, opts.courts);
  try {
    console.log(`합성 대회 ${courts.length}코트 × 12대, ${opts.durationMs / 60_000}분, 1코트 잡음 초당 ${opts.noise} — ${opts.base}`);
    const settled = await Promise.allSettled(courts.map((court, i) => runCourt({
      base: opts.base, wsBase: opts.wsBase, court, matchId: matches[i].id, durationMs: opts.durationMs, noise: i === 0 ? opts.noise : 0,
    })));
    const { pass, lines } = report(settled);
    for (const line of lines) console.log(line);
    console.log(pass ? '판정: 통과' : '판정: 미달');
    process.exitCode = pass ? 0 : 1;
  } finally {
    if (!opts.keep) {
      await api('DELETE', `/api/admin/tournaments/${tournament.id}`, { confirmName: tournament.name })
        .catch((err) => console.error(`합성 대회를 지우지 못했습니다(대회 id ${tournament.id}) — 관리 화면에서 지우십시오: ${err.message}`));
    }
  }
}

main().catch((err) => {
  console.error(`부하 시험을 시작하지 못했습니다: ${err.message}`);
  process.exitCode = 2;
});
