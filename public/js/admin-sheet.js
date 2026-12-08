// 접속 안내지 — 코트마다 A4 한 장(PRD F-05). 한 장을 점선대로 잘라 부심석·전광판 기기·기록원(운영자)에게 나눠 준다.
// 조각마다 대회·코트 이름과 인쇄 시각을 적어, 잘라 낸 뒤에도 어느 코트의 몇 시 것인지 알 수 있게 한다(재발급하면 이전 것은 막힌다).
// 서버가 보관본을 둔 코트(printable — K25)는 접속 탭에서 언제든 다시 인쇄할 수 있다. 보관본이 없으면(서버에 보관 설정이 없을 때의 재발급)
// PIN·전광판 키는 이 화면에서만 보이므로 '지금만 볼 수 있습니다'를 알리고, 인쇄하지 않고 닫으면 묻는다(C-159). 이때 틀에 data-once 를 단다(admin.js 가 떠날 때 묻는다).
// 조각의 글은 public/shared/admin-view.js 의 courtSlips 가 정한다(기록원 PIN 은 맨 아래 기록원 조각에만).
import { courtSlips } from '/shared/admin-view.js';
import { kstDateTime } from '/shared/export.js';
import { button, el } from './dom.js';
import { qrNode } from './qr-node.js';

const qrOrNote = (url, label) => qrNode(url, label) ?? el('p', { className: 'qr-none', text: 'QR 로 만들 수 없는 주소입니다. 아래 주소를 쓰십시오.' });

/** 조각의 QR 자리 — QR 이 없는 조각(전광판 링크를 바꾸지 않은 재발급)은 빈 틀로 둔다. */
function slipQr(slip, courtName) {
  if (!slip.qr) return el('p', { className: 'qr-none', text: '새 QR 없음' });
  return qrOrNote(slip.qr, `${courtName} ${slip.title} QR`);
}

/** 잘라서 나눠 주는 한 조각. */
function slipNode(slip, { place, courtName, issuedAt }) {
  return el('article', { className: `slip slip-${slip.role}`, attrs: { 'aria-label': `${courtName} ${slip.title}` } }, [
    el('header', { className: 'slip-head' }, [
      el('span', { className: 'slip-place', text: place }),
      el('span', { text: `${issuedAt} 발급` }),
    ]),
    el('div', { className: 'slip-body' }, [
      slipQr(slip, courtName),
      el('div', { className: 'slip-info' }, [
        el('div', { className: 'slip-title' }, [el('h3', { text: slip.title }), el('span', { className: 'slip-to', text: slip.audience })]),
        el('ul', { className: 'slip-steps' }, slip.steps.map((step) => el('li', { text: step }))),
        el('dl', { className: 'slip-facts' }, slip.facts.map((fact) => el('div', { className: `fact fact-${fact.kind}` }, [
          el('dt', { text: fact.label }), el('dd', { text: fact.value }),
        ]))),
      ]),
    ]),
  ]);
}

const cutLine = () => el('div', { className: 'cut', attrs: { 'aria-hidden': 'true' } }, [el('span', { text: '✂ 자르는 선' })]);

/** 한 코트의 한 장 — 부심·전광판·운영자 조각 사이에 자르는 선. */
function courtPage(tournamentName, court, issuedAt) {
  const context = { place: `${tournamentName} · ${court.name}`, courtName: court.name, issuedAt };
  const slips = courtSlips(location.origin, court).map((slip) => slipNode(slip, context));
  const withCuts = slips.flatMap((node, i) => (i === 0 ? [node] : [cutLine(), node]));
  return el('section', { className: 'sheet-page', attrs: { 'aria-label': `${court.name} 접속 안내지` } }, withCuts);
}

/**
 * 안내지 화면 — 화면에는 안내와 인쇄·닫기 단추, 인쇄에는 코트마다 한 장.
 * @param {{ tournamentName: string, courts: object[], onClose: () => void, warning?: string }} p courts 는 PIN 원문이 든 발급·재발급·보관본 응답의 코트
 */
export function issueSheet({ tournamentName, courts, onClose, warning }) {
  const once = courts.some((c) => !c.printable);   // 보관본이 없는 코트가 있으면 이 화면에서만 보인다
  const close = () => { sheet.remove(); onClose(); };   // 먼저 치워야 admin.js 의 '접속 안내지 화면을 떠날까요' 확인이 뜨지 않는다
  let printed = false;
  const print = () => { printed = true; window.print(); };
  const tryClose = () => {
    if (once && !printed && !window.confirm('인쇄하지 않고 닫을까요? PIN 과 전광판 링크는 다시 볼 수 없습니다 — 다시 보려면 접속 탭에서 PIN 재발급을 해야 하고, 재발급하면 PIN 이 바뀝니다.')) return;
    close();
  };
  const issuedAt = kstDateTime(Date.now()).slice(0, 16);   // 2026-10-06 20:30 (한국 시각)
  const keep = once
    ? el('p', { className: 'alert-band warn', text: 'PIN 과 전광판 링크는 지금만 볼 수 있습니다. 인쇄하거나 옮겨 적은 뒤 닫으십시오. 잃어버리면 재발급합니다.' })
    : el('p', { className: 'hint', text: '닫아도 PIN 은 바뀌지 않습니다. 접속 탭에서 언제든 다시 인쇄할 수 있습니다.' });
  const sheet = el('div', { className: 'sheet', attrs: once ? { 'data-once': '' } : {} }, [
    el('div', { className: 'sheet-help no-print' }, [
      el('h2', { text: '접속 안내지' }),
      keep,
      ...(warning ? [el('p', { className: 'error', attrs: { role: 'alert' }, text: warning })] : []),
      el('p', { className: 'hint', text: `A4 세로로 코트마다 한 장씩 나옵니다(${courts.length}장). 점선대로 잘라 부심석·전광판 기기·기록원에게 나눠 주십시오. 기록원 조각은 부심에게 보이지 않게 따로 줍니다. 인쇄 설정의 여백은 기본값으로 두십시오.` }),
      el('div', { className: 'row' }, [button('인쇄', print, { className: 'primary' }), button('닫기', tryClose)]),
    ]),
    ...courts.map((court) => courtPage(tournamentName, court, issuedAt)),
  ]);
  return sheet;
}
