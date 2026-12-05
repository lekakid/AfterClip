import { el } from './layer.js';
import { NAME_TOKEN_HINTS, fileNameValues, fillFileName, joinFileName, parseFileName } from '../output/file-name.js';

/**
 * 설정 창의 파일 이름 칸 (녹화·스크린샷 탭). 항목은 칸 안에 알약으로 보이고 한 글자처럼 지워진다.
 * 칸 아래 단추를 누르면 커서 자리에 항목을 넣는다. 미리보기는 YouTube 예시 값으로 채운다.
 * 값은 '<제목>_<날짜>-<시각>' 같은 틀 글자다 (output/file-name.js).
 * contenteditable이라 Trusted Types에 걸리는 innerHTML 없이 노드를 직접 만든다.
 */

/** 미리보기 예시 */
const SAMPLE = {
  title: '고양이가 키보드를 밟았을 때 - YouTube',
  host: 'www.youtube.com',
  durationSec: 30,
  pos: 5025, // 01:23:45
  now: new Date(2026, 11, 5, 14, 30, 5),
};

/**
 * @param {object} opts
 * @param {string} opts.value 처음 틀
 * @param {string[]} opts.tokens 넣을 수 있는 항목 (output/file-name.js NAME_TOKENS)
 * @param {string} opts.ext 미리보기에 붙일 확장자
 * @param {ShadowRoot | Document} opts.root 칸이 든 루트 (선택 영역을 읽는다)
 * @returns {{ field: HTMLElement, tokenBar: HTMLElement, preview: HTMLElement, value: string, set: (v: string) => void, setExt: (ext: string) => void }}
 */
export function fileNameField({ value, tokens, ext, root }) {
  const field = el('div', { className: 'name-field', contentEditable: 'true', spellcheck: false, role: 'textbox', ariaLabel: '파일 이름' });
  const previewName = el('span');
  const extName = el('span', { className: 'ext', textContent: `.${ext}` });
  const preview = el('div', { className: 'name-preview' }, previewName, extName);
  const values = fileNameValues(SAMPLE);

  const chip = (token) => el('span', { className: 'chip', contentEditable: 'false', textContent: token, title: NAME_TOKEN_HINTS[token], dataset: { token } });

  /** 칸 내용 → 틀. 브라우저가 끼워 넣은 <br>·<div> 등은 글자만 본다 */
  const read = () => {
    const parts = [];
    const walk = (node) => {
      for (const n of node.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) parts.push(n.data);
        else if (n.dataset?.token) parts.push({ token: n.dataset.token });
        else if (n.nodeType === Node.ELEMENT_NODE) walk(n);
      }
    };
    walk(field);
    return joinFileName(parts).replace(/[\r\n]+/g, ' ');
  };
  const draw = (template) => field.replaceChildren(...parseFileName(template).map((p) => (typeof p === 'string' ? document.createTextNode(p) : chip(p.token))));
  const refresh = () => { previewName.textContent = fillFileName(read(), values); };

  // 칸의 마지막 커서 위치. 단추는 mousedown을 막아 칸의 초점을 뺏지 않지만, 다른 칸으로 갔다 오면 이 자리에 넣는다.
  // Shadow DOM 안의 선택 영역은 Chrome은 root.getSelection(), Firefox는 document.getSelection()으로 읽는다
  let caret = null;
  const selection = () => (root.getSelection ? root.getSelection() : document.getSelection());
  const currentRange = () => {
    const sel = selection();
    if (!sel?.rangeCount) return null;
    const r = sel.getRangeAt(0);
    return field.contains(r.startContainer) && field.contains(r.endContainer) ? r : null;
  };
  const keepCaret = () => {
    const r = currentRange();
    if (r) caret = r.cloneRange();
  };
  for (const type of ['keyup', 'mouseup', 'blur']) field.addEventListener(type, keepCaret);
  /** 커서 자리(없으면 끝)에 노드를 넣고 커서를 그 뒤에 둔다 */
  const insert = (node) => {
    let r = currentRange() ?? (caret && field.contains(caret.startContainer) ? caret : null);
    if (!r) {
      r = document.createRange();
      r.selectNodeContents(field);
      r.collapse(false);
    }
    r.deleteContents();
    r.insertNode(node);
    r.setStartAfter(node);
    r.collapse(true);
    caret = r.cloneRange();
    field.focus();
    const sel = selection();
    sel?.removeAllRanges();
    sel?.addRange(r);
    field.normalize();
    refresh();
  };

  field.addEventListener('input', () => {
    // 모두 지우면 브라우저가 <br>을 남긴다
    if (!field.textContent && !field.querySelector('.chip')) field.replaceChildren();
    refresh();
  });
  // Enter는 줄을 바꾸지 않는다 (창의 Enter 처리로 저장된다)
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  // 붙여 넣기는 글자만 (서식·줄바꿈 없이)
  field.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain')?.replace(/[\r\n]+/g, ' ');
    if (text) insert(document.createTextNode(text));
  });
  field.addEventListener('drop', (e) => e.preventDefault());

  const tokenBar = el('div', { className: 'tokens' }, ...tokens.map((t) => el('button', {
    type: 'button',
    textContent: t,
    title: `${NAME_TOKEN_HINTS[t]} 넣기`,
    onmousedown: (e) => e.preventDefault(), // 칸의 커서를 잃지 않게
    onclick: () => insert(chip(t)),
  })));

  draw(value);
  refresh();
  return {
    field,
    tokenBar,
    preview,
    get value() {
      return read();
    },
    set(v) {
      caret = null;
      draw(v);
      refresh();
    },
    /** 미리보기 확장자를 바꾼다 (스크린샷 파일 유형) */
    setExt(e) {
      extName.textContent = `.${e}`;
    },
  };
}
