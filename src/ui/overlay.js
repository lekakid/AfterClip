import { createLayer, el } from './layer.js';
import { hotkeyLabel } from './hotkey.js';

/**
 * 녹화 중인 영상의 오른쪽 위에 녹화 상태와 저장·설정 버튼을 띄운다.
 * 영상 위에서 마우스를 움직일 때만 보이고, 움직임이 멈추면 HIDE_MS 뒤 사라진다 (저장 중에는 계속 보임).
 *
 * 영상 위의 플레이어 컨트롤 등이 포인터 이벤트를 먼저 받으므로, 대상 요소 대신 좌표로 영상 위인지 판단한다.
 * 보이는 동안에만 UPDATE_MS마다 위치와 상태를 고친다 (안 보일 때는 아무 일도 하지 않음).
 */
const HIDE_MS = 2500;
const UPDATE_MS = 250;
const MOVE_CHECK_MS = 100; // pointermove마다 영상 위치를 재지 않도록
const MIN_VIDEO_W = 240; // 이보다 작게 보이는 영상 위에는 띄우지 않는다

const CSS = `
  .bar { display: flex; align-items: center; gap: 6px; font: 12px/1 system-ui, sans-serif; color: #fff;
         background: rgba(20,20,20,.78); padding: 4px 4px 4px 9px; border-radius: 6px;
         box-shadow: 0 1px 6px rgba(0,0,0,.35); user-select: none; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #888; flex: none; }
  .recording .dot { background: #f33; animation: blink 1.6s infinite; }
  .saving .dot { background: #fc3; }
  .unavailable .dot { background: transparent; border: 2px solid #f66; width: 6px; height: 6px; }
  .unavailable .label { color: #f99; }
  @keyframes blink { 50% { opacity: .35; } }
  .label { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .warn { color: #fc6; }
  button { font: inherit; color: #fff; background: #3a6ff7; border: 0; border-radius: 4px; padding: 5px 9px;
           cursor: pointer; white-space: nowrap; }
  button:disabled { opacity: .5; cursor: default; }
  button.icon { background: rgba(255,255,255,.16); padding: 5px 7px; }
  button:hover:not(:disabled) { filter: brightness(1.15); }
`;

export class Overlay {
  /**
   * @param {{ getVideo: () => HTMLVideoElement | null, getBrief: () => object, getConfig: () => object,
   *           onSave: () => void, onSettings: () => void }} deps
   */
  constructor({ getVideo, getBrief, getConfig, onSave, onSettings }) {
    this.getVideo = getVideo;
    this.getBrief = getBrief;
    this.getConfig = getConfig;
    this.enabled = false;
    this.saving = false;
    this.lastMove = 0;
    this.lastCheck = 0;
    this.timer = null;

    this.layer = createLayer('replay-recorder-overlay', { hostCss: 'inset:auto;', css: CSS, isolate: true });
    this.dot = el('span', { className: 'dot' });
    this.label = el('span', { className: 'label' });
    this.saveBtn = el('button', { textContent: '저장', onclick: () => onSave() });
    this.setBtn = el('button', { className: 'icon', textContent: '⚙', title: '설정', onclick: () => onSettings() });
    this.bar = el('div', { className: 'bar' }, this.dot, this.label, this.saveBtn, this.setBtn);
    this.layer.root.append(this.bar);
    // 버튼 위에 마우스가 있는 동안은 사라지지 않게
    this.bar.addEventListener('pointerenter', () => (this.hovered = true));
    this.bar.addEventListener('pointerleave', () => {
      this.hovered = false;
      this.lastMove = performance.now();
    });

    this.onMove = (e) => {
      const now = performance.now();
      if (now - this.lastCheck < MOVE_CHECK_MS) return;
      this.lastCheck = now;
      const rect = this.#videoRect();
      if (rect && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
        this.lastMove = now;
        this.#ensureShown();
      }
    };
    this.onFullscreen = () => {
      // 전체 화면 요소 안팎으로 옮겨 붙여야 보인다
      if (this.layer.shown) this.layer.show();
      this.#update();
    };
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) {
      document.addEventListener('pointermove', this.onMove, { capture: true, passive: true });
      document.addEventListener('fullscreenchange', this.onFullscreen);
    } else {
      document.removeEventListener('pointermove', this.onMove, { capture: true });
      document.removeEventListener('fullscreenchange', this.onFullscreen);
      this.#hide();
    }
  }

  setSaving(saving) {
    this.saving = saving;
    if (saving && this.enabled) this.#ensureShown();
    else this.#update();
  }

  #videoRect() {
    const v = this.getVideo();
    if (!v?.isConnected) return null;
    const r = v.getBoundingClientRect();
    return r.width >= MIN_VIDEO_W && r.height > 0 ? r : null;
  }

  #ensureShown() {
    if (!this.layer.shown) this.layer.show();
    if (!this.timer) this.timer = setInterval(() => this.#update(), UPDATE_MS);
    this.#update();
  }

  #hide() {
    clearInterval(this.timer);
    this.timer = null;
    this.layer.hide();
  }

  #update() {
    if (!this.layer.shown) return;
    const rect = this.#videoRect();
    const idle = !this.saving && !this.hovered && performance.now() - this.lastMove > HIDE_MS;
    if (!rect || idle || !this.enabled) return this.#hide();

    // 영상의 오른쪽 위 (화면 밖으로 나가지 않게)
    const { host } = this.layer;
    const w = this.bar.offsetWidth;
    const left = Math.max(4, Math.min(rect.right - w - 10, innerWidth - w - 4));
    const top = Math.max(4, rect.top + 10);
    host.style.left = `${Math.round(left)}px`;
    host.style.top = `${Math.round(top)}px`;

    const b = this.getBrief();
    const cfg = this.getConfig();
    const hk = hotkeyLabel(cfg.hotkey);
    let text;
    let mode = '';
    let tip;
    if (this.saving) {
      [text, mode, tip] = ['저장 중…', 'saving', '저장 중'];
    } else if (b.state === 'recording') {
      const sec = Math.min(b.bufferedSec, b.targetSec);
      text = `${Math.floor(sec)}초`;
      mode = 'recording';
      tip = `녹화 중: 최근 ${Math.floor(sec)}초 저장 가능 (최대 ${b.targetSec}초)`;
    } else if (b.state === 'starting') {
      [text, tip] = ['준비 중', '녹화를 준비하는 중'];
    } else if (b.state === 'unavailable') {
      [text, mode, tip] = ['녹화 불가', 'unavailable', `이 영상은 녹화할 수 없음\n${b.reason}`];
    } else if (b.state === 'waiting') {
      [text, tip] = ['새 영상 대기', '영상 소스가 바뀌어 새 영상이 재생되면 다시 녹화'];
    } else {
      [text, tip] = ['녹화 안 함', '이 영상은 녹화하고 있지 않음'];
    }
    this.bar.className = `bar ${mode}`;
    this.label.replaceChildren(text);
    if (mode === 'recording' && !b.audioOk) {
      this.label.append(' · ', el('span', { className: 'warn', textContent: '소리 없음' }));
      tip += '\n소리는 녹화되지 않음';
    }
    this.bar.title = tip;
    this.saveBtn.disabled = this.saving || b.state !== 'recording';
    this.saveBtn.title = `최근 ${cfg.bufferSeconds}초를 MP4로 저장${hk ? ` (${hk})` : ''}`;
  }
}
