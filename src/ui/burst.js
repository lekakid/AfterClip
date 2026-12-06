import { createLayer, el } from './layer.js';
import { mouseIcon } from './settings.js';
import { stampText } from '../output/screenshot.js';
import CSS from './burst.css?inline';

/**
 * 연사 사진 고르는 창. 위는 마우스를 올린 장의 큰 미리보기, 아래는 찍은 장 전체 썸네일 격자(10열).
 * 고르기는 마우스로: 클릭 선택/해제, 끌기 지나가는 장을 처음 누른 장과 같은 상태로, Shift+클릭 사이 모두 선택.
 * 키: Space 마우스 아래 사진 선택/해제 · A 모두 선택/해제 · C 마우스 아래 사진 복사 · Enter 저장 · Esc 닫기 (찍은 것은 버림).
 * 📋 버튼은 마지막으로 선택한 장을 복사한다 (버튼을 누르러 마우스가 움직이므로 마우스 아래 장이 아님).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
let open = null;

/** 고르는 창이 떠 있는지 */
export const isBurstOpen = () => !!open;

function svg(cls, viewBox, parts) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of parts) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    s.append(n);
  }
  return s;
}
const closeIcon = () => svg('', '0 0 16 16', [['path', { d: 'M4 4l8 8M12 4l-8 8' }]]);
const dragIcon = () => svg('arrow', '0 0 22 12', [['path', { d: 'M2 6H20M5 2.5 1.5 6 5 9.5M17 2.5 20.5 6 17 9.5' }]]);
/** 사진 틀 위의 커서: 사진 위에 마우스를 올렸다는 그림 */
const onImageIcon = () => svg('onimg', '0 0 24 20', [
  ['rect', { class: 'photo', x: 1, y: 1.5, width: 17, height: 13, rx: 2 }],
  ['circle', { class: 'fill', cx: 5.5, cy: 5.5, r: 1.6 }],
  ['path', { class: 'fill', d: 'M2 13.5 7.5 8.5 11 11.5 13.5 9.5 17 13.5Z' }],
  ['path', { class: 'cur', d: 'M11 6.5V18.5l3.2-2.9 2.1 4.8 2.1-.9-2.1-4.7H21Z' }],
]);
const ic = (...children) => el('span', { className: 'ic' }, ...children);
const item = (title, icon, text) => el('span', { className: 'item', title }, icon, ` ${text}`);
const kbd = (k) => el('kbd', { textContent: k });

const ORIGINAL_FLASH_MS = 900; // 원본을 받았다는 체크를 보이는 시간

/** 영상 시각 HH:MM:SS.s */
const timeText = (t) => `${stampText(t)}.${Math.floor((t % 1) * 10)}`;

/**
 * @param {object} opts
 * @param {({ preview: CanvasImageSource & { width: number, height: number }, width: number, height: number, time: number, blob: Promise<Blob> } | undefined)[]} opts.shots
 *   찍은 장. 아직 받지 못한 장은 빈 칸 (iframe이 한 장씩 보낼 때 put()으로 채움). 이 배열을 그대로 채운다
 * @param {number} [opts.count] 전체 장 수 (기본 shots.length)
 * @param {(indices: number[]) => Promise<boolean>} opts.onSave 고른 장(순서대로). 성공하면 창을 닫는다
 * @param {(index: number, ready: boolean) => void} opts.onCopy 클립보드에 넣을 장. 사용자 동작 처리 안에서 부른다.
 *   ready: 그 장의 원본(압축한 이미지)이 왔는지 (실패로 끝났어도 true). false면 기다리지 않고 실패로 둔다
 * @param {() => void} [opts.onClose]
 * @returns {{ close: () => void, save: () => Promise<void>, focus: () => void, put: (i: number, shot: object) => void, drop: (i: number) => void }}
 *   put: 받은 장을 채운다. drop: 받지 못한 장 (칸을 지운 것으로 표시)
 */
export function openBurstPicker({ shots, count: total, onSave, onCopy, onClose }) {
  open?.close();
  const N = Math.max(1, total ?? shots.length);
  const layer = createLayer('afterclip-burst', { hostCss: 'inset:0;', css: CSS, isolate: true });
  const sel = new Set();
  const picks = []; // 고른 순서. 마지막이 📋 버튼으로 복사할 장
  const dropped = new Set(); // 받지 못한 장
  let shown = -1; // 큰 미리보기에 보이는 장 (아직 없으면 -1)
  let hover = -1; // 마우스 아래 장 (C로 복사)
  let anchor = -1; // Shift+클릭 기준
  let drag = null; // 끄는 중: 지나가는 장에 줄 선택 상태
  let saving = false;
  const has = (i) => !!shots[i];
  const arrived = () => shots.reduce((a, s) => a + (s ? 1 : 0), 0);

  const view = el('canvas', { className: 'view' });
  const viewCtx = view.getContext('2d');
  const tag = el('div', { className: 'tag' });
  const wait = el('div', { className: 'stage-wait' }, el('span', { className: 'spinner' }), el('span', { textContent: '사진을 가져오는 중' }));
  const thumbs = Array.from({ length: N }, (_, i) => el('div', { className: 'th ph', dataset: { i }, style: `--i:${i}` },
    el('span', { className: 'n', textContent: i + 1 }), el('span', { className: 'chk' }), el('span', { className: 'org' })));
  const grid = el('div', { className: 'grid' }, ...thumbs);
  const metaEl = el('span', { className: 'meta' });
  const count = el('span', { className: 'count' });
  const size = el('span', { className: 'size' });
  const allBtn = el('button', { className: 'secondary', type: 'button', title: '모두 선택/해제 (A)' });
  const copyBtn = el('button', { className: 'secondary', type: 'button', title: '마지막으로 선택한 사진을 복사 (C: 마우스 아래 사진)' });
  const saveBtn = el('button', { type: 'button', title: '저장 (Enter)' });
  const closeBtn = el('button', { className: 'secondary icon', type: 'button', title: '닫기 (Esc)', ariaLabel: '닫기' }, closeIcon());

  /** 받은 장을 칸에 그린다 */
  const fillThumb = (i) => {
    const shot = shots[i];
    const c = el('canvas');
    c.width = 160;
    c.height = Math.max(1, Math.round((160 * shot.height) / shot.width));
    c.getContext('2d').drawImage(shot.preview, 0, 0, c.width, c.height);
    thumbs[i].classList.remove('ph');
    thumbs[i].prepend(c);
  };

  const paintMeta = () => {
    const got = shots.filter(Boolean);
    const first = got[0];
    const last = got.at(-1);
    const head = first ? `${N}장 · ${first.width}×${first.height} · ${timeText(first.time)} ~ ${timeText(last.time)}` : `${N}장`;
    const pending = N - got.length - dropped.size;
    metaEl.textContent = pending > 0 ? `${head} · ${got.length}/${N}장 받는 중…` : head;
  };

  const show = (i) => {
    if (!has(i)) return;
    shown = i;
    const shot = shots[i];
    wait.hidden = true;
    if (view.width !== shot.preview.width || view.height !== shot.preview.height) {
      view.width = shot.preview.width;
      view.height = shot.preview.height;
    }
    viewCtx.drawImage(shot.preview, 0, 0);
    thumbs.forEach((t, j) => t.classList.toggle('cur', j === i));
    // replaceChildren은 null을 글자 "null"로 넣으므로 선택 표시는 고른 장일 때만 넘긴다
    const parts = [el('span', { textContent: `${i + 1} / ${N}` }), el('span', { className: 'dim', textContent: timeText(shot.time) })];
    if (sel.has(i)) parts.push(el('span', { className: 'on', textContent: '선택됨' }));
    tag.replaceChildren(...parts);
    tag.hidden = false;
  };

  /** 고른 장의 예상 크기: 압축이 끝난 장은 실제 크기, 아니면 끝난 장의 평균으로 */
  const sizes = new Array(N).fill(null);
  const settledAt = new Set(); // 원본이 왔거나 실패로 끝난 장
  const copy = (i) => onCopy(i, settledAt.has(i));
  /**
   * 원본(압축한 이미지)이 올 때까지 칸 오른쪽 아래에 도는 고리, 오면 초록 체크를 잠깐 보이고 지운다.
   * 이미 받은 원본(바로 풀리는 Promise)은 표시하지 않으려고 한 프레임 기다린 뒤에도 안 왔을 때만 고리를 단다
   */
  const watchSize = (i) => {
    const th = thumbs[i];
    let settled = false;
    let waited = false;
    requestAnimationFrame(() => {
      if (settled) return;
      waited = true;
      th.classList.add('org-wait');
    });
    shots[i].blob.then((b) => {
      settled = true;
      settledAt.add(i);
      sizes[i] = b.size;
      if (waited) {
        th.classList.replace('org-wait', 'org-got');
        setTimeout(() => th.classList.remove('org-got'), ORIGINAL_FLASH_MS);
      }
      paint();
    }, () => {
      settled = true;
      settledAt.add(i);
      th.classList.remove('org-wait');
    });
  };
  const estimate = () => {
    const known = sizes.filter((x) => x != null);
    if (!known.length) return null;
    const avg = known.reduce((a, b) => a + b, 0) / known.length;
    return [...sel].reduce((a, i) => a + (sizes[i] ?? avg), 0);
  };

  const paint = () => {
    const n = sel.size;
    const lastPick = picks.at(-1);
    const got = arrived();
    thumbs.forEach((t, i) => {
      t.classList.toggle('sel', sel.has(i));
      t.classList.toggle('last', i === lastPick);
    });
    count.replaceChildren(...(n ? [el('b', { textContent: n }), '장 선택'] : ['선택한 사진 없음']));
    const bytes = n ? estimate() : null;
    size.textContent = bytes != null ? `· 예상 ${(bytes / 1048576).toFixed(1)}MB` : '';
    allBtn.disabled = !got;
    allBtn.textContent = got && n === got ? '☐ 모두 해제' : '☑️ 모두 선택';
    copyBtn.disabled = lastPick === undefined;
    copyBtn.textContent = lastPick === undefined ? '📋 클립보드에 복사' : `📋 ${lastPick + 1}번 클립보드에 복사`;
    saveBtn.disabled = !n || saving;
    saveBtn.textContent = saving ? '💾 저장 중…' : n === 0 ? '💾 사진을 고르세요' : n === 1 ? '💾 1장 저장' : `💾 ${n}장 저장 (ZIP)`;
    paintMeta();
    if (shown >= 0) show(shown);
  };

  const setSel = (i, on) => {
    if (!has(i)) return; // 아직 받지 못한 칸은 고를 수 없다
    const k = picks.indexOf(i);
    if (k >= 0) picks.splice(k, 1);
    if (on) {
      sel.add(i);
      picks.push(i);
    } else sel.delete(i);
  };
  const toggleAll = () => {
    if (sel.size && sel.size === arrived()) {
      sel.clear();
      picks.length = 0;
    } else for (let i = 0; i < N; i++) if (has(i) && !sel.has(i)) setSel(i, true);
    paint();
  };
  const indexOf = (e) => {
    const th = e.target instanceof Element ? e.target.closest('.th') : null;
    const i = th ? Number(th.dataset.i) : -1;
    return has(i) ? i : -1;
  };

  grid.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const i = indexOf(e);
    if (i < 0) return;
    e.preventDefault();
    if (e.shiftKey && anchor >= 0) {
      const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
      for (let j = a; j <= b; j++) if (j !== i) setSel(j, true);
      setSel(i, true); // 누른 장이 마지막 선택
    } else {
      drag = !sel.has(i);
      setSel(i, drag);
      anchor = i;
    }
    paint();
  });
  grid.addEventListener('pointerover', (e) => {
    const i = indexOf(e);
    if (i < 0) return;
    hover = i;
    if (drag !== null && sel.has(i) !== drag) {
      setSel(i, drag);
      paint();
    }
    show(i);
  });
  grid.addEventListener('pointerout', (e) => {
    if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('.th'))) hover = -1;
  });
  tag.hidden = true;
  const stage = el('div', { className: 'stage' }, view, tag, wait);
  stage.addEventListener('pointerenter', () => (hover = shown));
  stage.addEventListener('pointerleave', () => (hover = -1));
  const endDrag = () => (drag = null);
  window.addEventListener('pointerup', endDrag, true);

  const save = async () => {
    if (saving || !sel.size) return;
    saving = true;
    paint();
    const ok = await onSave([...sel].sort((a, b) => a - b));
    saving = false;
    if (ok) close();
    else paint();
  };
  const close = () => {
    if (open !== api) return;
    window.removeEventListener('pointerup', endDrag, true);
    document.removeEventListener('fullscreenchange', onFullscreen);
    layer.hide();
    open = null;
    onClose?.();
  };
  const onFullscreen = () => layer.show();

  allBtn.addEventListener('click', toggleAll);
  copyBtn.addEventListener('click', () => {
    const i = picks.at(-1);
    if (i !== undefined) copy(i);
  });
  saveBtn.addEventListener('click', save);
  closeBtn.addEventListener('click', close);

  const box = el('div', { className: 'box', role: 'dialog', ariaLabel: '연사 사진 고르기' },
    el('div', { className: 'head' },
      el('h2', { textContent: '연사 사진 고르기' }),
      metaEl,
      el('span', { className: 'space' }), closeBtn),
    stage,
    grid,
    el('div', { className: 'bar' }, count, size, el('span', { className: 'space' }), allBtn, copyBtn, saveBtn),
    el('div', { className: 'hint' },
      el('div', { className: 'keyrow' },
        item('클릭', ic(mouseIcon('left')), '선택/해제'),
        item('끌기', ic(mouseIcon('left'), dragIcon()), '여러 장 선택/해제'),
        item('Shift+클릭', ic(kbd('Shift'), el('span', { className: 'plus', textContent: '+' }), mouseIcon('left')), '사이 모두 선택'),
        item('마우스 올리기', ic(onImageIcon()), '크게 보기')),
      el('div', { className: 'keyrow' },
        item('', ic(kbd('Space'), onImageIcon()), '아래 사진 선택/해제'),
        item('', kbd('A'), '모두 선택/해제'),
        item('', ic(kbd('C'), onImageIcon()), '아래 사진 복사'),
        item('', kbd('Enter'), '저장'),
        item('', kbd('Esc'), '닫기'))));
  const back = el('div', { className: 'back', tabIndex: -1 }, box);
  back.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'Escape') close();
    else if (e.code === 'KeyA') toggleAll();
    else if (e.code === 'Space') {
      // 마우스 아래 장(썸네일이나 큰 미리보기) 선택/해제. 초점이 단추에 있으면 Space가 그 단추도 누르므로 초점을 창으로 옮긴다
      if (e.composedPath()[0] instanceof HTMLButtonElement) back.focus();
      if (e.repeat || hover < 0 || !has(hover)) return e.preventDefault();
      setSel(hover, !sel.has(hover));
      anchor = hover;
      paint();
    } else if (e.code === 'KeyC') {
      if (hover >= 0 && has(hover)) copy(hover);
    } else if (e.code === 'Enter') {
      if (e.composedPath()[0] instanceof HTMLButtonElement) return; // 버튼은 click으로
      save();
    } else return;
    e.preventDefault();
  });

  /** 받은 장 i를 칸에 채운다. 큰 미리보기가 비어 있으면 그 장을 보인다 */
  const put = (i, shot) => {
    if (open !== api || i < 0 || i >= N || has(i)) return;
    shots[i] = shot;
    dropped.delete(i);
    fillThumb(i);
    watchSize(i);
    if (shown < 0) show(i);
    paint();
  };
  const drop = (i) => {
    if (open !== api || has(i) || i < 0 || i >= N) return;
    dropped.add(i);
    thumbs[i].classList.replace('ph', 'gone');
    paint();
  };

  layer.root.append(back);
  layer.show();
  document.addEventListener('fullscreenchange', onFullscreen);
  back.focus();

  const api = { close, save, focus: () => back.focus(), put, drop };
  open = api;
  for (let i = 0; i < N; i++) {
    if (!has(i)) continue;
    fillThumb(i);
    watchSize(i);
  }
  const firstIdx = shots.findIndex(Boolean);
  if (firstIdx >= 0) show(firstIdx);
  paint();
  return api;
}
