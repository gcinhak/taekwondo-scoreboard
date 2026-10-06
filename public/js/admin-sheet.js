// 접속 수단 발급 — 코트별 인쇄용 한 장(PRD F-05). PIN·전광판 키 원문은 발급·재발급 응답에만 있으므로(서버는 해시만 둔다)
// 이 화면을 닫으면 다시 볼 수 없다 — 다시 필요하면 재발급한다. 운영자 PIN 은 부심이 보지 않게 절취선 아래에 둔다.
import { courtLinks } from '/shared/admin-view.js';
import { button, el } from './dom.js';
import { qrNode } from './qr-node.js';

const qrOrNote = (url, label) => qrNode(url, label) ?? el('p', { className: 'error', text: 'QR 로 만들 수 없는 주소입니다.' });

/** 한 코트의 한 장. */
function courtPage(tournamentName, court) {
  const links = courtLinks(location.origin, court);
  const board = links.board
    ? [qrOrNote(links.board, `${court.name} 전광판 링크 QR`), el('p', { className: 'url', text: links.board })]
    : [el('p', { className: 'hint', text: '전광판 링크는 바뀌지 않았습니다 — 이전에 받은 링크를 그대로 씁니다.' })];
  return el('section', { className: 'sheet-page', attrs: { 'aria-label': `${court.name} 접속 정보` } }, [
    el('h2', { text: `${tournamentName} — ${court.name}` }),
    el('div', { className: 'sheet-grid' }, [
      el('div', { className: 'sheet-block' }, [el('h3', { text: '부심' }), qrOrNote(links.judge, `${court.name} 부심 주소 QR`),
        el('p', { className: 'url', text: links.judge }), el('p', { className: 'pin', text: `부심 PIN ${court.judgePin}` })]),
      el('div', { className: 'sheet-block' }, [el('h3', { text: '전광판' }), ...board]),
    ]),
    el('p', { className: 'cut', text: '✂ 여기서 잘라 아래는 운영자에게만 주십시오' }),
    el('div', { className: 'sheet-block operator' }, [el('h3', { text: '운영자' }),
      el('p', { className: 'url', text: links.operator }), el('p', { className: 'pin', text: `운영자 PIN ${court.operatorPin}` })]),
  ]);
}

/**
 * 발급 결과 화면 — 화면에는 안내와 인쇄·닫기 단추, 인쇄에는 코트마다 한 장.
 * @param {{ tournamentName: string, courts: object[], onClose: () => void, warning?: string }} p
 */
export function issueSheet({ tournamentName, courts, onClose, warning }) {
  const close = () => { sheet.remove(); onClose(); };   // 먼저 치워야 admin.js 의 '발급 화면을 떠날까요' 확인이 뜨지 않는다
  const sheet = el('div', { className: 'sheet' }, [
    el('div', { className: 'sheet-help no-print' }, [
      el('h2', { text: '접속 정보 발급' }),
      el('p', { className: 'alert-band warn', text: 'PIN 과 전광판 링크는 지금만 볼 수 있습니다. 인쇄하거나 옮겨 적은 뒤 닫으십시오. 잃어버리면 재발급합니다.' }),
      ...(warning ? [el('p', { className: 'error', attrs: { role: 'alert' }, text: warning })] : []),
      el('p', { className: 'hint', text: '인쇄할 때는 머리글·바닥글을 끄십시오. 코트마다 한 장씩 나옵니다.' }),
      el('div', { className: 'row' }, [button('인쇄', () => window.print(), { className: 'primary' }), button('닫기', close)]),
    ]),
    ...courts.map((court) => courtPage(tournamentName, court)),
  ]);
  return sheet;
}
