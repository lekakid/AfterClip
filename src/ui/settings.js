import { DEFAULTS, SHORT_SIDES, autoBitrate } from '../defaults.js';
import { createLayer, el } from './layer.js';
import { hotkeyFromEvent, hotkeyLabel } from './hotkey.js';

/**
 * 설정 창. 화면 가운데에 뜨고, 저장하면 onSave(새 설정)를 부른다.
 * 창 안의 입력은 페이지로 전달하지 않는다 (YouTube 단축키가 입력란 글자에 반응하지 않도록).
 */
const CSS = `
  .back { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center;
          justify-content: center; font: 13px/1.5 system-ui, sans-serif; color: #eee; }
  .box { background: #1e1f22; border-radius: 10px; padding: 18px 20px 16px; width: min(440px, calc(100vw - 32px));
         max-height: calc(100vh - 32px); overflow: auto; box-shadow: 0 8px 32px rgba(0,0,0,.5); box-sizing: border-box; }
  h2 { font-size: 16px; margin: 0 0 12px; font-weight: 600; }
  .row { display: grid; grid-template-columns: 130px 1fr; gap: 4px 12px; align-items: center; margin: 10px 0; }
  .row > label { color: #ccc; }
  .hint { grid-column: 2; font-size: 12px; color: #999; }
  .hint.warn { color: #fc6; }
  input, select { font: inherit; color: #eee; background: #2b2d31; border: 1px solid #444; border-radius: 4px;
                  padding: 4px 6px; box-sizing: border-box; }
  input[type=number] { width: 100px; }
  input:focus, select:focus { outline: 2px solid #3a6ff7; outline-offset: -1px; }
  .hk { display: flex; gap: 6px; }
  .hk input { width: 150px; cursor: pointer; }
  .hk input.listening { outline: 2px solid #fc3; }
  .note { font-size: 12px; color: #999; margin: 14px 0 0; }
  .buttons { display: flex; gap: 6px; margin-top: 14px; }
  .buttons .space { flex: 1; }
  button { font: inherit; color: #fff; background: #3a6ff7; border: 0; border-radius: 4px; padding: 5px 14px; cursor: pointer; }
  button.secondary { background: rgba(255,255,255,.14); }
`;

const sideLabel = (s) => (s ? `${s}p` : '원본 크기');
const mbps = (bps) => `${+(bps / 1e6).toFixed(1)}Mbps`;

let open = null; // 이미 열린 창이 있으면 다시 열지 않는다

/**
 * @param {{ config: object, onSave: (next: object) => void }} opts
 */
export function openSettings({ config, onSave }) {
  if (open) return open.focus();
  const layer = createLayer('replay-recorder-settings', { hostCss: 'inset:0;', css: CSS, isolate: true });
  let hotkey = config.hotkey;
  let listening = false;

  const seconds = el('input', { type: 'number', min: 5, max: 600, step: 5, value: config.bufferSeconds });
  const side = el('select', {}, ...SHORT_SIDES.map((s) => el('option', { value: s, textContent: sideLabel(s) })));
  side.value = String(config.outputShortSide);
  if (side.value !== String(config.outputShortSide)) {
    side.append(el('option', { value: config.outputShortSide, textContent: sideLabel(config.outputShortSide) }));
    side.value = String(config.outputShortSide);
  }
  const bitrate = el('input', { type: 'number', min: 0, max: 100, step: 0.5, value: config.videoBitrate ? config.videoBitrate / 1e6 : 0 });
  const bitrateHint = el('div', { className: 'hint' });
  const sizeHint = el('div', { className: 'hint' });
  const hkInput = el('input', { readOnly: true, title: '누른 뒤 원하는 키 조합을 누르세요' });
  const hkClear = el('button', { className: 'secondary', textContent: '끄기', type: 'button' });
  const offset = el('input', { type: 'number', min: -2000, max: 2000, step: 10, value: config.audioOffsetMs });
  const overlay = el('input', { type: 'checkbox', checked: config.showOverlay });

  const showHotkey = () => {
    hkInput.value = listening ? '키 조합을 누르세요…' : hotkey ? hotkeyLabel(hotkey) : '(끔)';
    hkInput.classList.toggle('listening', listening);
  };
  hkInput.addEventListener('click', () => {
    listening = true;
    showHotkey();
  });
  hkInput.addEventListener('blur', () => {
    listening = false;
    showHotkey();
  });
  hkInput.addEventListener('keydown', (e) => {
    if (!listening) return;
    if (e.code === 'Tab') return; // 다음 칸으로 이동
    e.preventDefault();
    e.stopPropagation(); // Esc·Enter가 창 닫기·저장으로 이어지지 않게
    if (e.code === 'Escape') {
      listening = false;
    } else {
      const k = hotkeyFromEvent(e);
      if (!k) return; // 수정 키만 누른 상태
      hotkey = k;
      listening = false;
    }
    showHotkey();
  });
  hkClear.addEventListener('click', () => {
    hotkey = '';
    listening = false;
    showHotkey();
  });

  // 비트레이트 자동값과 예상 버퍼 크기 안내 (가로 16:9 영상 기준)
  const refreshHints = () => {
    const s = Number(side.value);
    const auto = s ? autoBitrate(Math.round((s * 16) / 9 / 2) * 2, s) : 0;
    bitrateHint.textContent = s
      ? `0이면 자동: ${sideLabel(s)} 16:9 영상에서 ${mbps(auto)}`
      : '0이면 자동: 원본 해상도에 비례 (720p 6Mbps 기준)';
    const bps = (Number(bitrate.value) * 1e6 || auto) + config.audioBitrate;
    const sec = Number(seconds.value) || 0;
    if (!bps || !s) {
      sizeHint.textContent = '';
      return;
    }
    const mb = Math.round((bps * sec) / 8 / 1048576);
    const over = mb > config.maxBufferMB;
    sizeHint.className = over ? 'hint warn' : 'hint';
    sizeHint.textContent = over
      ? `예상 버퍼 약 ${mb}MB: 메모리 상한(${config.maxBufferMB}MB)에 걸려 약 ${Math.floor((sec * config.maxBufferMB) / mb)}초만 담김`
      : `예상 버퍼 약 ${mb}MB (파일 크기와 비슷함)`;
  };
  for (const i of [seconds, side, bitrate]) i.addEventListener('input', refreshHints);

  const row = (label, control, ...hints) => el('div', { className: 'row' }, el('label', { textContent: label }), control, ...hints);

  const close = () => {
    document.removeEventListener('fullscreenchange', onFullscreen);
    layer.hide();
    open = null;
  };
  const onFullscreen = () => layer.show();
  const save = () => {
    const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    const next = {
      ...config,
      bufferSeconds: Math.round(clamp(Number(seconds.value), 5, 600, config.bufferSeconds)),
      outputShortSide: Number(side.value),
      videoBitrate: Math.round(clamp(Number(bitrate.value), 0, 100, 0) * 10) / 10 * 1e6,
      hotkey,
      audioOffsetMs: Math.round(clamp(Number(offset.value), -2000, 2000, 0)),
      showOverlay: overlay.checked,
    };
    close();
    onSave(next);
  };
  const reset = () => {
    seconds.value = DEFAULTS.bufferSeconds;
    side.value = String(DEFAULTS.outputShortSide);
    bitrate.value = DEFAULTS.videoBitrate / 1e6;
    hotkey = DEFAULTS.hotkey;
    offset.value = DEFAULTS.audioOffsetMs;
    overlay.checked = DEFAULTS.showOverlay;
    showHotkey();
    refreshHints();
  };

  const box = el('div', { className: 'box', role: 'dialog', ariaLabel: 'ReplayRecorder 설정' },
    el('h2', { textContent: 'ReplayRecorder 설정' }),
    row('저장 길이 (초)', seconds),
    row('출력 해상도', side, el('div', { className: 'hint', textContent: '짧은 변 기준. 원본이 작으면 확대, 크면 축소' })),
    row('영상 비트레이트 (Mbps)', bitrate, bitrateHint, sizeHint),
    row('저장 단축키', el('div', { className: 'hk' }, hkInput, hkClear)),
    row('소리 싱크 보정 (ms)', offset, el('div', { className: 'hint', textContent: '+면 소리를 늦게, -면 빠르게' })),
    row('영상 위 버튼', el('label', {}, overlay, ' 영상 위에 녹화 상태와 저장 버튼 표시')),
    el('p', { className: 'note', textContent: '해상도·비트레이트·싱크 보정을 바꾸면 녹화를 다시 시작해 지금까지 담긴 영상은 비워집니다.' }),
    el('div', { className: 'buttons' },
      el('button', { className: 'secondary', textContent: '기본값', type: 'button', onclick: reset }),
      el('span', { className: 'space' }),
      el('button', { className: 'secondary', textContent: '취소', type: 'button', onclick: close }),
      el('button', { textContent: '저장', type: 'button', onclick: save })));
  const back = el('div', { className: 'back' }, box);
  back.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !listening) close();
    else if (e.code === 'Enter' && e.composedPath()[0] !== hkInput && !(e.composedPath()[0] instanceof HTMLButtonElement)) save();
  });
  layer.root.append(back);
  showHotkey();
  refreshHints();
  layer.show();
  document.addEventListener('fullscreenchange', onFullscreen);
  seconds.focus();
  open = { focus: () => seconds.focus() };
}
