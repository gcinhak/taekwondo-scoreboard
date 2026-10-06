// 매뉴얼 빌드 — 원본 public/manual/index.html(앱의 /manual/) 하나에서 ① docs/MANUAL.md(저장소 문서, 사진은 ../public/manual/)와
// ② 공유 페이지 조각(--artifact <경로> — 골격·머리를 뗀 본문. Artifact 로 게시할 때 manual.css·사진을 함께 올린다)을 만든다.
// HTML → Markdown 변환은 Playwright 의 Chrome 으로 실제 DOM 을 걸어 다닌다(의존성 추가 없이 — 이미 개발 의존성).
// 실행: node scripts/manual/build.mjs [--artifact /tmp/web.html]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const SRC = fileURLToPath(new URL('../../public/manual/index.html', import.meta.url));
const MD_OUT = fileURLToPath(new URL('../../docs/MANUAL.md', import.meta.url));
const IMG_PREFIX = '../public/manual/';
const { values: opts } = parseArgs({ options: { artifact: { type: 'string' } } });

/** 브라우저 안에서 실행 — 매뉴얼 HTML 의 정해진 구조만 다룬다(h1~h4, p, ul/ol, table, figure, .pair, .note, code, kbd, .btn, a, strong). */
function toMarkdown(imgPrefix) {
  const esc = (s) => s.replace(/\s+/g, ' ').trim();
  const cell = (s) => s.replace(/\|/g, '\\|');
  function inline(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const kids = () => [...node.childNodes].map(inline).join('');
    if (node.matches('h2 .role, h3 .role')) return '';   // 제목의 역할 배지는 뺀다(표 안의 역할 이름은 남긴다)
    if (node.matches('.btn')) return `[${kids()}]`;
    if (node.matches('code, kbd')) return `\`${node.textContent}\``;
    if (node.matches('strong')) return `**${kids()}**`;
    if (node.matches('em')) return `*${kids()}*`;
    if (node.matches('a')) {
      const href = node.getAttribute('href') ?? '';
      if (href.startsWith('#')) return kids();                       // 문서 안 이동은 글자만(마크다운 제목 앵커와 다르다)
      return `[${kids()}](${href.startsWith('http') ? href : imgPrefix + href})`;
    }
    if (node.matches('br')) return ' ';
    return kids();
  }
  const text = (node) => esc(inline(node));
  function figure(fig) {
    const img = fig.querySelector('img');
    const cap = fig.querySelector('figcaption');
    const md = `![${img.getAttribute('alt') ?? ''}](${imgPrefix}${img.getAttribute('src')})`;
    return cap ? `${md}\n\n*${text(cap)}*` : md;
  }
  function table(tbl) {
    const rows = [...tbl.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => ({ text: cell(text(c)), span: Number(c.getAttribute('colspan') ?? 1) })));
    const width = Math.max(...rows.map((r) => r.reduce((n, c) => n + c.span, 0)));
    const line = (r) => `| ${r.flatMap((c) => [c.text, ...Array(c.span - 1).fill('')]).join(' | ')} |`;
    const hasHead = Boolean(tbl.querySelector('thead'));
    const head = hasHead ? rows[0] : Array.from({ length: width }, () => ({ text: '', span: 1 }));
    const body = hasHead ? rows.slice(1) : rows;
    return [line(head), `|${' --- |'.repeat(width)}`, ...body.map(line)].join('\n');
  }
  function block(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    if (node.matches('nav, footer, header.top')) return [];
    if (node.matches('h2')) return [`## ${text(node)}`];
    if (node.matches('h3')) return [`### ${text(node)}`];
    if (node.matches('h4')) return [`#### ${text(node)}`];
    if (node.matches('p.note')) return [`> ${text(node)}`];
    if (node.matches('p')) return [text(node)];
    if (node.matches('ol')) return [[...node.children].map((li, i) => `${i + 1}. ${text(li)}`).join('\n')];
    if (node.matches('ul')) return [[...node.children].map((li) => `- ${text(li)}`).join('\n')];
    if (node.matches('figure')) return [figure(node)];
    if (node.matches('.pair')) {
      const figs = [...node.querySelectorAll('figure')];
      const row = (fs) => `| ${fs.map((f) => `![${f.querySelector('img').getAttribute('alt') ?? ''}](${imgPrefix}${f.querySelector('img').getAttribute('src')})`).join(' | ')} |`;
      const caps = (fs) => `| ${fs.map((f) => text(f.querySelector('figcaption') ?? f)).join(' | ')} |`;
      const out = [];
      for (let i = 0; i < figs.length; i += 2) {
        const fs = figs.slice(i, i + 2);
        out.push([caps(fs), `|${' --- |'.repeat(fs.length)}`, row(fs)].join('\n'));
      }
      return out;
    }
    if (node.matches('table')) return [table(node)];
    return [...node.children].flatMap(block);
  }
  const head = document.querySelector('header.top');
  const title = `# ${text(head.querySelector('h1'))}`;
  const lede = text(head.querySelector('.lede'));
  const body = [...document.querySelector('main').children].flatMap(block);
  return [title, '', lede, '', '> 앱 안에서 보기: https://tkd.gvcs.site/manual/ (원본 `public/manual/index.html` — 이 문서는 `node scripts/manual/build.mjs` 로 만든다. 직접 고치지 않는다.)', '', body.join('\n\n'), ''].join('\n');
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(SRC).href);
  const md = await page.evaluate(toMarkdown, IMG_PREFIX);
  writeFileSync(MD_OUT, md);
  console.log('씀', MD_OUT);
} finally {
  await browser.close();
}

if (opts.artifact) {
  const html = readFileSync(SRC, 'utf8');
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  // 공유 페이지에서는 파일 내려받기가 막혀 있어 예시 CSV 링크를 저장소 경로 글자로 바꾼다
  const shared = body.replace(/<a href="2026-1-TEST-matches\.csv">([^<]*)<\/a>/, '저장소의 <code>public/manual/$1</code>');
  writeFileSync(opts.artifact, `<title>${title}</title>\n<link rel="stylesheet" href="manual.css">\n${shared.trim()}\n`);
  console.log('씀', opts.artifact);
}
