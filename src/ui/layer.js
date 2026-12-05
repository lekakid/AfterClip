/**
 * 페이지 위에 확실히 보이는 Shadow DOM 층 (알림, 영상 위 버튼, 설정 창이 함께 쓴다).
 *
 * - Shadow DOM으로 페이지 CSS와 격리한다. YouTube 등은 Trusted Types로 innerHTML 대입을 막으므로 DOM은 직접 만든다.
 * - Popover API(manual)로 최상위 레이어에 올린다. z-index 경쟁이나 페이지의 쌓임 맥락에 묻히지 않는다.
 * - 전체 화면 중에는 전체 화면 요소 안에 붙인다. 그 밖의 요소는 전체 화면에서 그려지지 않기 때문이다.
 */

import THEME_CSS from './theme.css?inline';

// popover 기본 스타일(가운데 정렬, 테두리, 배경)을 지운다. 위치는 각 층이 덧붙인다
const BASE_HOST_CSS = 'position:fixed;z-index:2147483647;margin:0;padding:0;border:0;'
  + 'background:transparent;overflow:visible;width:auto;height:auto;';

// 층 안의 입력이 페이지로 새어 나가지 않게 막을 이벤트.
// 전체 화면에서는 층이 플레이어 요소 안에 붙으므로, 막지 않으면 버튼 클릭이 재생/일시정지로,
// 설정 창의 글자 입력이 페이지 단축키(YouTube의 f, k 등)로 처리된다.
const BLOCKED = ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend',
  'wheel', 'contextmenu', 'keydown', 'keyup', 'keypress'];

/**
 * 층을 붙일 곳. 전체 화면이면 전체 화면 요소 안, 아니면 문서.
 * - 전체 화면 요소가 Shadow DOM 안에 있으면 document.fullscreenElement는 바깥 호스트를 돌려준다.
 *   호스트의 자식으로 붙이면 (슬롯이 없어) 그려지지 않으므로 열린 shadowRoot를 따라 실제 요소까지 내려간다.
 * - 전체 화면 요소가 자식을 그리지 않는 요소면 (영상 기본 컨트롤로 <video> 자체가 전체 화면, 페이지가 iframe을
 *   통째로 전체 화면으로 만든 경우 등) 그 안에 붙여도 보이지 않는다. 문서에 붙이고 popover로 전체 화면 위
 *   최상위 층에 띄운다 (show()가 전체 화면보다 나중에 popover를 열어 위에 온다).
 *   단 Firefox는 이렇게 띄운 층이 보이기만 하고 클릭은 전체 화면 요소로 간다 → 누를 것이 있는 설정 창은
 *   app.js의 showSettings()가 전체 화면 iframe에 넘기거나 전체 화면을 빠져나온 뒤 연다.
 */
const NO_CHILDREN = ['VIDEO', 'AUDIO', 'IFRAME', 'CANVAS', 'IMG', 'OBJECT', 'EMBED', 'FRAME'];

/** 실제 전체 화면 요소 (열린 Shadow DOM 안까지). 전체 화면이 아니면 null */
export function fullscreenTarget() {
  let el = document.fullscreenElement;
  while (el?.shadowRoot?.fullscreenElement) el = el.shadowRoot.fullscreenElement;
  return el ?? null;
}

/** 층을 그 안에 붙여 보이고 누를 수 있는 요소인지 */
export const canHoldLayer = (el) => !NO_CHILDREN.includes(el.nodeName);

/**
 * @param {boolean} [inBody=false] 전체 화면이 아닐 때 <html> 대신 <body>에 붙인다 (contenteditable이 있는 층).
 *   Firefox는 <body> 밖에 붙은 contenteditable에 글자를 넣지 못한다 (browser-notes.md)
 */
export function layerParent(inBody = false) {
  const el = fullscreenTarget();
  if (el && canHoldLayer(el)) return el;
  return (inBody && document.body) || document.documentElement;
}

/**
 * @param {string} tag 사용자 정의 요소 이름 (페이지 요소와 겹치지 않게)
 * @param {{ hostCss: string, css: string, isolate?: boolean, inBody?: boolean }} opts isolate: 입력 이벤트를 페이지로 전달하지 않음.
 *   inBody: <body>에 붙인다 (layerParent). popover로 띄우므로 위치는 <body>의 CSS에 영향받지 않는다
 */
export function createLayer(tag, { hostCss, css, isolate = false, inBody = false }) {
  const host = document.createElement(tag);
  host.style.cssText = BASE_HOST_CSS + hostCss;
  if ('popover' in host) host.popover = 'manual';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = THEME_CSS + css; // 공통 변수(theme.css) 뒤에 층의 CSS
  root.append(style);
  if (isolate) for (const t of BLOCKED) host.addEventListener(t, (e) => e.stopPropagation());

  return {
    host,
    root,
    /** 붙이고 최상위로 올린다. 다른 최상위 레이어 요소(전체 화면, 페이지의 popover)보다 위에 오도록 다시 띄운다 */
    show() {
      const parent = layerParent(inBody);
      if (host.parentNode !== parent) parent.append(host);
      if (!host.popover) return;
      try {
        if (host.matches(':popover-open')) host.hidePopover();
        host.showPopover();
      } catch {
        // popover를 못 쓰면 z-index로만 띄운다
      }
    },
    hide() {
      if (host.popover) {
        try {
          host.hidePopover();
        } catch {
          // 이미 닫힘
        }
      }
      host.remove();
    },
    get shown() {
      return host.isConnected;
    },
  };
}

/** 요소를 짧게 만드는 도우미: el('div', { className: 'x', textContent: 'y' }, ...children) */
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...children.filter((c) => c != null)); // null·undefined는 건너뛴다 (조건부 요소)
  return e;
}
