// 주소 → QR SVG 요소(PRD F-05 — 발급 인쇄용 한 장). createElementNS 로 만든다 — 문자열 HTML 을 쓰지 않는다(N-46).
// 형제 앱 gvcs-signage-cf public/render.js 의 qrNode 를 옮겼다.
import { qrMatrix } from '/shared/qr.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const QUIET = 4;   // 둘레 흰 여백(칸)

const svgNode = (tag, attrs) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
};

/** 어두운 모듈을 1×1 칸 경로 하나로 잇는다(조용한 여백만큼 밀어서). 행은 Uint8Array 라 펼쳐서 map 한다(그대로면 숫자 배열이 된다). */
const modulesPath = (matrix) => matrix
  .flatMap((row, y) => [...row].map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : '')))
  .join('');

/**
 * @param {string} text 주소
 * @param {string} label 화면 읽기 도구에 읽힐 이름
 * @returns {SVGSVGElement|null} 담을 수 없으면 null(106바이트 초과)
 */
export function qrNode(text, label) {
  const matrix = qrMatrix(text);
  if (!matrix) return null;
  const size = matrix.length + QUIET * 2;
  const svg = svgNode('svg', { viewBox: `0 0 ${size} ${size}`, 'shape-rendering': 'crispEdges', class: 'qr', role: 'img', 'aria-label': label });
  svg.append(svgNode('rect', { width: size, height: size, fill: '#fff' }), svgNode('path', { d: modulesPath(matrix), fill: '#000' }));
  return svg;
}
