// 대회 관리 시험 도우미 — 관리자 API 호출(합성 쿠키), 대회 만들기, 참여, 운영자 WebSocket. 시험 파일이 아니다(*.test.js 아님).
import { SELF } from 'cloudflare:test';
import { expect } from 'vitest';
import { SESSION_COOKIE } from '../src/lib/admin-auth.js';
import { signSession } from '../src/lib/session.js';

export const BASE = 'https://tkd.gvcs.site';
export const ADMIN = 'boot@gvcs-mg.org';                         // vitest.config.js 의 합성 관리자
const SESSION_SECRET = 'test-session-secret-0123456789abcdef'; // vitest.config.js 의 합성 값
const WAIT_MS = 3_000;

let adminCookie;
/** 관리자 쿠키를 붙인 요청 — 응답을 그대로 돌려준다(CSV 등). */
export async function adminFetch(method, path, body) {
  adminCookie ??= `${SESSION_COOKIE}=${await signSession(ADMIN, SESSION_SECRET, 3_600)}`;
  const headers = { cookie: adminCookie };
  if (method !== 'GET') headers['content-type'] = 'application/json';
  return SELF.fetch(`${BASE}${path}`, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
}

export async function api(method, path, body) {
  const res = await adminFetch(method, path, body);
  return { status: res.status, body: await res.json() };
}

let seq = 0;
export async function createTournament(extra = {}) {
  seq += 1;
  const res = await api('POST', '/api/admin/tournaments', {
    name: `합성 대회 ${seq}`, startsOn: '2099-11-07', endsOn: '2099-11-08', courts: ['1코트', '2코트'], ...extra,
  });
  expect(res.status).toBe(201);
  return res.body;
}

export const join = (code, role, pin, device) => SELF.fetch(`${BASE}/api/join`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, role, pin, ...(device ? { device } : {}) }),
});

const until = async (done) => {
  const deadline = Date.now() + WAIT_MS;
  while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
};

/** WebSocket 으로 붙은 기기 — 메시지를 보내고, 조건에 맞는 메시지나 끊김을 기다린다. hello 는 부르는 쪽이 보낸다. */
export async function openSocket(path) {
  const res = await SELF.fetch(`${BASE}${path}`, { headers: { upgrade: 'websocket' } });
  const ws = res.webSocket;
  ws.accept();
  const inbox = [];
  let closedCode = null;
  ws.addEventListener('message', (e) => { inbox.push(JSON.parse(e.data)); });
  ws.addEventListener('close', (e) => { closedCode = e.code; });
  const send = (m) => ws.send(JSON.stringify(m));
  const take = async (match) => {
    await until(() => inbox.some(match));
    const i = inbox.findIndex(match);
    expect(i).toBeGreaterThanOrEqual(0);
    return inbox.splice(0, i + 1)[i];
  };
  return { send, take, waitClosed: async () => { await until(() => closedCode !== null); return closedCode; } };
}

/** 운영자·부심으로 참여해 hello 까지 마친 기기. */
export async function connectDevice(court, role) {
  const pin = role === 'operator' ? court.operatorPin : court.judgePin;
  const { token } = await (await join(court.code, role, pin)).json();
  const device = await openSocket(`/ws/court/${court.code}`);
  device.send({ type: 'hello', token, clientAt: Date.now() });
  await device.take((m) => m.type === 'welcome');
  return { ...device, token };
}

export const connectOperator = (court) => connectDevice(court, 'operator');
