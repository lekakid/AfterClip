/**
 * 페이지를 멈추지 않는 알림 (alert는 메인 스레드를 막아 녹화를 끊는다).
 * Shadow DOM으로 페이지 CSS와 격리한다.
 * YouTube 등은 Trusted Types로 innerHTML 대입을 막으므로 DOM을 직접 만든다.
 *
 * 페이지 위에 확실히 보이도록 두 가지를 한다.
 * - Popover API(manual)로 최상위 레이어에 올린다. z-index 경쟁이나 페이지의 쌓임 맥락에 묻히지 않는다.
 * - 전체 화면 중에는 전체 화면 요소 안에 붙인다. 그 밖의 요소는 전체 화면에서 그려지지 않기 때문이다.
 */
const CSS = `
  .wrap { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
  .t { font: 13px/1.5 system-ui, sans-serif; color: #fff; background: rgba(20,20,20,.92);
       padding: 8px 12px; border-radius: 6px; max-width: 420px; white-space: pre-wrap;
       box-shadow: 0 2px 8px rgba(0,0,0,.3); pointer-events: auto; cursor: pointer; }
  .t.error { background: rgba(160,30,30,.95); }
  .actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 6px; }
  button { font: inherit; color: #fff; background: #3a6ff7; border: 0; border-radius: 4px;
           padding: 3px 10px; cursor: pointer; }
  button.secondary { background: rgba(255,255,255,.18); }
`;

// popover 기본 스타일(가운데 정렬, 테두리, 배경)을 지우고 오른쪽 아래에 둔다
const HOST_CSS = 'position:fixed;z-index:2147483647;inset:auto 16px 16px auto;margin:0;padding:0;border:0;'
  + 'background:transparent;overflow:visible;pointer-events:none;width:auto;height:auto;';

let host = null;
let wrap = null;

function container() {
  const parent = document.fullscreenElement ?? document.documentElement;
  if (!host) {
    host = document.createElement('replay-recorder-toast');
    host.style.cssText = HOST_CSS;
    if ('popover' in host) host.popover = 'manual';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    wrap = document.createElement('div');
    wrap.className = 'wrap';
    root.append(style, wrap);
  }
  if (host.parentNode !== parent) parent.append(host);
  // 다시 띄워서 다른 최상위 레이어 요소(전체 화면, 페이지의 popover)보다 위에 오게 한다
  if (host.popover) {
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch {
      // popover를 못 쓰면 z-index로만 띄운다
    }
  }
  return wrap;
}

function hideIfEmpty() {
  if (host && !wrap.childElementCount && host.popover) {
    try {
      host.hidePopover();
    } catch {
      // 이미 닫힘
    }
  }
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
    console.warn('[ReplayRecorder] 알림 표시 실패', e, message);
  }
  return { close, update: (m) => (text.textContent = m) };
}
