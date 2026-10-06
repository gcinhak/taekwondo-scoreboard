// 로컬 확인용 시드(npx wrangler dev --port 8787 --ip 127.0.0.1 위에서) — 합성 대회·경기를 만들고 코드·PIN 을 seed.json 에 남긴다. 세션 비밀은 .dev.vars 의 합성 값과 같아야 한다.
import { writeFileSync } from 'node:fs';
import { signSession } from '../../src/lib/session.js';

const BASE = 'http://127.0.0.1:8787';
const cookie = `__Host-tkd_session=${await signSession('boot@gvcs-mg.org', 'dev-session-secret-0123456789abcdef-local', 3600)}`;
const api = async (method, path, body) => {
  const res = await fetch(BASE + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(data)}`);
  return data;
};

const created = await api('POST', '/api/admin/tournaments', { name: '합성 연습 대회', startsOn: '2099-11-07', endsOn: '2099-11-08', courts: ['1코트', '2코트'] });
const header = ['경기 번호', '코트', '부문', '청 이름', '청 소속', '홍 이름', '홍 소속', '프리셋'];
await api('POST', `/api/admin/tournaments/${created.tournament.id}/matches/import`, {
  rows: [header, ['', '1코트', '남자 중등부 -55kg', '합성선수 청일', '가상중', '합성선수 홍일', '가상체육관', ''],
    ['', '1코트', '여자 고등부 -49kg', '합성선수 청이', '가상고', '합성선수 홍이', '가상도장', 'KTA 2026']],
});
const matches = (await api('GET', `/api/admin/tournaments/${created.tournament.id}/matches`)).matches;
writeFileSync(new URL('./seed.json', import.meta.url), JSON.stringify({ tournament: created.tournament, courts: created.courts, matches, cookie }, null, 2));
console.log(JSON.stringify({ court: created.courts[0].code, operatorPin: created.courts[0].operatorPin, judgePin: created.courts[0].judgePin, matches: matches.map((m) => m.number) }));
