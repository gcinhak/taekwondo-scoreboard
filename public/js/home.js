// 첫 화면 — 코트 코드를 넣고 부심(/c/:code) 또는 운영자(/op/:code) 화면으로 간다(F-10, F-11).
import { $, setText } from './dom.js';

const CODE_RE = /^[A-Z0-9]{4,12}$/;
const form = $('code-form');
const input = $('code');
const error = $('code-error');

input.addEventListener('input', () => {
  input.value = input.value.toUpperCase().replace(/\s/g, '');
  setText(error, '');
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = input.value.trim().toUpperCase();
  if (!CODE_RE.test(code)) {
    setText(error, '코트 코드는 영문 대문자와 숫자로 된 6자입니다. 인쇄물의 코드를 확인하세요.');
    input.focus();
    return;
  }
  const role = e.submitter?.dataset.role === 'operator' ? 'op' : 'c';
  location.assign(`/${role}/${encodeURIComponent(code)}`);
});
