/**
 * 페이지를 멈추지 않는 알림 (alert는 메인 스레드를 막아 녹화를 끊는다).
 * Shadow DOM으로 페이지 CSS와 격리한다.
 * YouTube 등은 Trusted Types로 innerHTML 대입을 막으므로 DOM을 직접 만든다.
 */
const CSS = `
  .wrap { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
  .t { font: 13px/1.5 system-ui, sans-serif; color: #fff; background: rgba(20,20,20,.92);
       padding: 8px 12px; border-radius: 6px; max-width: 420px; white-space: pre-wrap;
       box-shadow: 0 2px 8px rgba(0,0,0,.3); pointer-events: auto; cursor: pointer; }
  .t.error { background: rgba(160,30,30,.95); }
`;

let host = null;
let wrap = null;

function container() {
  if (host?.isConnected) return wrap;
  host = document.createElement('replay-recorder-toast');
  host.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;pointer-events:none;';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;
  wrap = document.createElement('div');
  wrap.className = 'wrap';
  root.append(style, wrap);
  document.documentElement.append(host);
  return wrap;
}

export function toast(message, { error = false, duration = 4000 } = {}) {
  try {
    const el = document.createElement('div');
    el.className = error ? 't error' : 't';
    el.textContent = message;
    el.onclick = () => el.remove();
    container().append(el);
    setTimeout(() => el.remove(), duration);
  } catch (e) {
    // 알림 실패가 다른 동작을 막지 않게 한다
    console.warn('[ReplayRecorder] 알림 표시 실패', e, message);
  }
}
