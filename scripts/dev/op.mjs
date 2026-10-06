// 로컬 확인용 운영자 흉내 — 참여 → hello → 명령들을 차례로 보내고 ack 를 찍는다. 사용: node op.mjs '[{"type":"load","matchId":"101"},{"type":"start"}]' [머무를 초]
import { readFileSync } from 'node:fs';

const seed = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const court = seed.courts[0];
const commands = JSON.parse(process.argv[2] ?? '[]').map((c) => (c.matchId === '101' ? { ...c, matchId: seed.matches[0].id } : c));
const stayMs = Number(process.argv[3] ?? 2) * 1000;

const { token } = await (await fetch('http://127.0.0.1:8787/api/join', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: court.code, role: 'operator', pin: court.operatorPin }),
})).json();
const ws = new WebSocket(`ws://127.0.0.1:8787/ws/court/${court.code}`);
const acks = new Map();
let last = null;
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.type === 'ack') acks.get(m.id)?.(m);
  if (m.type === 'welcome' || m.type === 'patch') last = m.view;
  if (m.type === 'test') console.log('시험 입력', JSON.stringify(m));
});
await new Promise((r) => ws.addEventListener('open', r));
ws.send(JSON.stringify({ type: 'hello', token, clientAt: Date.now() }));
await new Promise((r) => setTimeout(r, 300));
let n = 0;
for (const command of commands) {
  const id = `op${Date.now()}${(n += 1)}`;
  const ack = new Promise((r) => acks.set(id, r));
  ws.send(JSON.stringify({ type: 'cmd', id, command }));
  console.log(command.type, JSON.stringify(await ack));
}
const beat = setInterval(() => ws.send(JSON.stringify({ type: 'beat' })), 1500);
await new Promise((r) => setTimeout(r, stayMs));
clearInterval(beat);
console.log('보기', JSON.stringify({ phase: last?.phase, chung: last?.chung, hong: last?.hong, remainingMs: last?.remainingMs, seats: last?.seats }));
ws.close();
