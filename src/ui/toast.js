import { createLayer } from './layer.js';
import CSS from './toast.css?inline';

/**
 * 페이지를 멈추지 않는 알림 (alert는 메인 스레드를 막아 녹화를 끊는다). 오른쪽 아래에 쌓인다.
 * 띄우는 방식은 ui/layer.js 참고.
 */
let layer = null;
let wrap = null;

function container() {
  if (!layer) {
    layer = createLayer('afterclip-toast', { hostCss: 'inset:auto 16px 16px auto;pointer-events:none;', css: CSS, isolate: true });
    wrap = document.createElement('div');
    wrap.className = 'wrap';
    layer.root.append(wrap);
  }
  layer.show();
  return wrap;
}

function hideIfEmpty() {
  if (layer && !wrap.childElementCount) layer.hide();
}

/**
 * @param {string} message
 * @param {{ error?: boolean, duration?: number,
 *           actions?: { label: string, secondary?: boolean, onClick: () => unknown }[] }} [opts]
 *   actions가 있으면 버튼을 붙인다. 버튼을 누르면 onClick 뒤에 알림을 닫는다 (onClick이 false를 돌려주면 닫지 않는다).
 * @returns {{ close: () => void, update: (message: string) => void }}
 */
export function toast(message, { error = false, duration = 4000, actions = [] } = {}) {
  const el = document.createElement('div');
  const text = document.createElement('div');
  const close = () => {
    el.remove();
    hideIfEmpty();
  };
  try {
    el.className = error ? 't error' : 't';
    text.textContent = message;
    el.append(text);
    if (actions.length) {
      const bar = document.createElement('div');
      bar.className = 'actions';
      for (const a of actions) {
        const b = document.createElement('button');
        b.textContent = a.label;
        if (a.secondary) b.className = 'secondary';
        b.onclick = async (e) => {
          e.stopPropagation();
          if ((await a.onClick()) !== false) close();
        };
        bar.append(b);
      }
      el.append(bar);
    } else {
      el.onclick = close;
    }
    container().append(el);
    if (duration > 0) setTimeout(close, duration);
  } catch (e) {
    // 알림 실패가 다른 동작을 막지 않게 한다
    console.warn('[AfterClip] 알림 표시 실패', e, message);
  }
  return { close, update: (m) => (text.textContent = m) };
}
