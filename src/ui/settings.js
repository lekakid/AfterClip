import { DEFAULTS, MAX_BUFFER_SECONDS, MIN_BUFFER_SECONDS, SHORT_SIDES, autoBitrate } from '../defaults.js';
import { createLayer, el } from './layer.js';
import { hotkeyFromEvent, hotkeyLabel } from './hotkey.js';
import { REVEAL_KEY } from './overlay.js';
import { DEFAULT_SITE_MODE, SITES, SITE_MODES, SITE_MODE_LABELS, normalizeSiteModes, siteOf } from '../sites.js';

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
  h3 { font-size: 13px; font-weight: 600; color: #ccc; margin: 16px 0 6px; display: flex; gap: 8px; align-items: baseline; }
  h3 .hint { font-weight: 400; }
  .sites { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; }
  .sites label { display: flex; gap: 6px; align-items: center; justify-content: space-between; min-width: 0; color: #ddd; }
  .sites label.off span { color: #888; }
  .sites label.here { font-weight: 600; }
  .sites span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sites select { flex: none; padding: 1px 4px; font-weight: 400; }
`;

const sideLabel = (s) => `${s}p`;
const mbps = (bps) => `${+(bps / 1e6).toFixed(1)}Mbps`;

let open = null; // 이미 열린 창이 있으면 다시 열지 않는다

/** 이 프레임에 설정 창이 떠 있는지 (떠 있는 동안 영상 위 버튼을 띄우지 않는다) */
export const isSettingsOpen = () => !!open;

/**
 * @param {{ config: object, siteModes?: object, onSave: (next: object, siteModes: object) => void }} opts
 *   siteModes: 사이트별 동작 { [id]: 'off' | 'manual' | 'auto' } (sites.js). onSave에 모든 사이트의 새 동작을 넘긴다
 */
export function openSettings({ config, siteModes = {}, onSave }) {
  if (open) return open.focus();
  const layer = createLayer('replay-recorder-settings', { hostCss: 'inset:0;', css: CSS, isolate: true });

  const seconds = el('input', { type: 'number', min: MIN_BUFFER_SECONDS, max: MAX_BUFFER_SECONDS, step: 5, value: config.bufferSeconds });
  const side = el('select', {}, ...SHORT_SIDES.map((s) => el('option', { value: s, textContent: sideLabel(s) })));
  side.value = String(config.outputShortSide); // loadConfig가 지원하는 값으로 맞춰 둔다
  const sizeHint = el('div', { className: 'hint' });
  // 단축키 칸 셋. 다른 칸과 같은 조합은 받지 않는다
  const saveKey = hotkeyField(config.hotkey, () => [recKey, shotKey], '녹화 저장');
  const recKey = hotkeyField(config.recordHotkey, () => [saveKey, shotKey], '녹화 시작/중단');
  const shotKey = hotkeyField(config.screenshotHotkey, () => [saveKey, recKey], '스크린샷');
  const listening = () => saveKey.listening || recKey.listening || shotKey.listening;
  const offset = el('input', { type: 'number', min: -2000, max: 2000, step: 10, value: config.audioOffsetMs });
  const overlay = el('input', { type: 'checkbox', checked: config.showOverlay });
  const shotSound = el('input', { type: 'checkbox', checked: config.screenshotSound });
  const debug = el('input', { type: 'checkbox', checked: config.debug });
  const shotSwap = el('input', { type: 'checkbox', checked: config.screenshotButtonSwap });
  const shotSwapHint = el('div', { className: 'hint' });
  const refreshShotSwap = () => (shotSwapHint.textContent = shotSwap.checked
    ? '클릭: PNG 파일 · 오른쪽 클릭: 클립보드'
    : '클릭: 클립보드 · 오른쪽 클릭: PNG 파일');
  shotSwap.addEventListener('change', refreshShotSwap);
  refreshShotSwap();
  const saveAction = el('select', {},
    el('option', { value: 'save', textContent: '바로 저장 (최근 저장 길이만큼)' }),
    el('option', { value: 'edit', textContent: '편집 창 열기' }));
  saveAction.value = config.saveHotkeyAction;
  const saveSwap = el('input', { type: 'checkbox', checked: config.saveButtonSwap });
  const swapHint = el('div', { className: 'hint' });
  const refreshSwap = () => (swapHint.textContent = saveSwap.checked
    ? '클릭: 편집 창 · 오른쪽 클릭: 바로 저장'
    : '클릭: 바로 저장 · 오른쪽 클릭: 편집 창');
  saveSwap.addEventListener('change', refreshSwap);
  refreshSwap();

  // 사이트별 동작 (사용 안 함·수동·자동). 이 창을 띄운 페이지의 사이트는 굵게 표시한다
  const here = siteOf(location.hostname)?.id;
  const modes = normalizeSiteModes(siteModes);
  const siteBoxes = SITES.map((site) => {
    const box = el('select', {}, ...SITE_MODES.map((m) => el('option', { value: m, textContent: SITE_MODE_LABELS[m] })));
    box.value = modes[site.id];
    const label = el('label', { title: `${site.name}\n${site.hosts.join(', ')}` },
      el('span', { textContent: site.id === here ? `${site.name} (이 사이트)` : site.name }), box);
    label.classList.toggle('here', site.id === here);
    const paint = () => label.classList.toggle('off', box.value === 'off');
    box.addEventListener('change', paint);
    paint();
    return { site, box, paint, label };
  });

  // 해상도에 따른 비트레이트와 예상 버퍼 크기 안내 (가로 16:9 영상 기준)
  const refreshHints = () => {
    const s = Number(side.value);
    const video = autoBitrate(Math.round((s * 16) / 9 / 2) * 2, s);
    const bps = video + config.audioBitrate;
    const sec = Number(seconds.value) || 0;
    const mb = Math.round((bps * sec) / 8 / 1048576);
    const over = mb > config.maxBufferMB;
    sizeHint.className = over ? 'hint warn' : 'hint';
    sizeHint.textContent = over
      ? `${mbps(video)} · 약 ${mb}MB → 상한 ${config.maxBufferMB}MB라 약 ${Math.floor((sec * config.maxBufferMB) / mb)}초만 담김`
      : `${mbps(video)} · 약 ${mb}MB`;
  };
  for (const i of [seconds, side]) i.addEventListener('input', refreshHints);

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
      bufferSeconds: Math.round(clamp(Number(seconds.value), MIN_BUFFER_SECONDS, MAX_BUFFER_SECONDS, config.bufferSeconds)),
      outputShortSide: Number(side.value),
      hotkey: saveKey.value,
      saveHotkeyAction: saveAction.value,
      saveButtonSwap: saveSwap.checked,
      recordHotkey: recKey.value,
      screenshotHotkey: shotKey.value,
      audioOffsetMs: Math.round(clamp(Number(offset.value), -2000, 2000, 0)),
      showOverlay: overlay.checked,
      screenshotButtonSwap: shotSwap.checked,
      screenshotSound: shotSound.checked,
      // 배포 빌드에는 칸이 없으므로 저장된 값을 그대로 둔다
      debug: __DEBUG_BUILD__ ? debug.checked : config.debug,
    };
    close();
    onSave(next, Object.fromEntries(siteBoxes.map((s) => [s.site.id, s.box.value])));
  };
  const reset = () => {
    seconds.value = DEFAULTS.bufferSeconds;
    side.value = String(DEFAULTS.outputShortSide);
    saveKey.set(DEFAULTS.hotkey);
    saveAction.value = DEFAULTS.saveHotkeyAction;
    saveSwap.checked = DEFAULTS.saveButtonSwap;
    refreshSwap();
    recKey.set(DEFAULTS.recordHotkey);
    shotKey.set(DEFAULTS.screenshotHotkey);
    offset.value = DEFAULTS.audioOffsetMs;
    overlay.checked = DEFAULTS.showOverlay;
    shotSwap.checked = DEFAULTS.screenshotButtonSwap;
    refreshShotSwap();
    shotSound.checked = DEFAULTS.screenshotSound;
    debug.checked = DEFAULTS.debug;
    for (const s of siteBoxes) {
      s.box.value = DEFAULT_SITE_MODE;
      s.paint();
    }
    refreshHints();
  };

  const box = el('div', { className: 'box', role: 'dialog', ariaLabel: 'ReplayRecorder 설정' },
    el('h2', { textContent: 'ReplayRecorder 설정' }),
    row('저장 길이 (초)', seconds, el('div', { className: 'hint', textContent: `${MIN_BUFFER_SECONDS}~${MAX_BUFFER_SECONDS}초 (최대 ${MAX_BUFFER_SECONDS / 60}분)` })),
    row('출력 해상도', side, sizeHint),
    row('녹화 저장 단축키', saveKey.box, saveKey.hint, el('div', { className: 'hint', textContent: '녹화 중인 영상 위에서만' })),
    row('저장 단축키 동작', saveAction),
    row('저장 버튼', el('label', {}, saveSwap, ' 클릭·오른쪽 클릭 동작 바꾸기'), swapHint),
    row('시작/중단 단축키', recKey.box, recKey.hint, el('div', { className: 'hint', textContent: '마우스 아래 영상. 중단해도 남은 녹화는 버튼으로 저장' })),
    row('소리 싱크 보정 (ms)', offset, el('div', { className: 'hint', textContent: '+면 소리를 늦게, -면 빠르게' })),
    row('스크린샷 버튼', el('label', {}, shotSwap, ' 클릭·오른쪽 클릭 동작 바꾸기'), shotSwapHint),
    row('셔터음', el('label', {}, shotSound, ' 켜기')),
    row('스크린샷 단축키', shotKey.box, shotKey.hint, el('div', { className: 'hint', textContent: '항상 클립보드에 복사' })),
    row('영상 위 버튼', el('label', {}, overlay, ' 항상 표시'), el('div', { className: 'hint', textContent: `끄면 ${REVEAL_KEY}를 눌러야 보임` })),
    // 디버그 모드는 디버그 빌드에만 있다 (배포 빌드에는 MP4 재분석 기능이 없음)
    __DEBUG_BUILD__ ? row('디버그 모드', el('label', {}, debug, ' 켜기'), el('div', { className: 'hint', textContent: '저장 뒤 진단 로그 복사' })) : null,
    el('h3', {}, '사이트별 동작', el('span', { className: 'hint', textContent: '수동: 시작 버튼으로 녹화 · 자동: 재생하면 바로 녹화' })),
    el('div', { className: 'sites' }, ...siteBoxes.map((s) => s.label)),
    el('p', { className: 'note', textContent: '해상도나 싱크 보정을 바꾸면 녹화를 처음부터 다시 시작합니다. 사이트별 동작은 페이지를 새로 불러오면 반영됩니다. 사용 안 함으로 둔 사이트에서는 녹화·버튼·단축키가 동작하지 않습니다.' }),
    el('div', { className: 'buttons' },
      el('button', { className: 'secondary', textContent: '기본값', type: 'button', onclick: reset }),
      el('span', { className: 'space' }),
      el('button', { className: 'secondary', textContent: '취소', type: 'button', onclick: close }),
      el('button', { textContent: '저장', type: 'button', onclick: save })));
  const back = el('div', { className: 'back' }, box);
  back.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !listening()) close();
    else if (e.code === 'Enter' && !e.composedPath()[0]?.classList?.contains('hkey') && !(e.composedPath()[0] instanceof HTMLButtonElement)) save();
  });
  layer.root.append(back);
  refreshHints();
  layer.show();
  document.addEventListener('fullscreenchange', onFullscreen);
  seconds.focus();
  open = { focus: () => seconds.focus() };
}

/**
 * 단축키 입력 칸: 누른 뒤 키 조합을 누르면 바뀐다. Esc는 취소, '끄기'는 빈 값.
 * @param {string} initial
 * @param {() => { value: string, otherName: string }[]} others 같은 조합을 고를 수 없는 다른 칸들
 * @param {string} otherName 겹칠 때 알려 줄 이 칸의 이름 (다른 칸에서 본 이름)
 */
function hotkeyField(initial, others, otherName) {
  let value = initial;
  const input = el('input', { className: 'hkey', readOnly: true, title: '누른 뒤 원하는 키 조합을 누르세요' });
  const clear = el('button', { className: 'secondary', textContent: '끄기', type: 'button' });
  const hint = el('div', { className: 'hint warn' });
  hint.hidden = true;
  const field = {
    box: el('div', { className: 'hk' }, input, clear),
    hint,
    listening: false,
    get value() {
      return value;
    },
    set(v) {
      value = v;
      field.listening = false;
      hint.hidden = true;
      show();
    },
    otherName,
  };
  const show = () => {
    input.value = field.listening ? '키 조합을 누르세요…' : value ? hotkeyLabel(value) : '(끔)';
    input.classList.toggle('listening', field.listening);
  };
  input.addEventListener('click', () => {
    field.listening = true;
    show();
  });
  input.addEventListener('blur', () => {
    field.listening = false;
    show();
  });
  input.addEventListener('keydown', (e) => {
    if (!field.listening) return;
    if (e.code === 'Tab') return; // 다음 칸으로 이동
    e.preventDefault();
    e.stopPropagation(); // Esc·Enter가 창 닫기·저장으로 이어지지 않게
    if (e.code === 'Escape') {
      field.listening = false;
    } else {
      const k = hotkeyFromEvent(e);
      if (!k) return; // 수정 키만 누른 상태
      const o = others().find((f) => f.value === k);
      if (o) {
        hint.textContent = `${hotkeyLabel(k)}는 ${o.otherName} 단축키로 쓰는 중`;
        hint.hidden = false;
        return; // 계속 기다린다
      }
      value = k;
      hint.hidden = true;
      field.listening = false;
    }
    show();
  });
  clear.addEventListener('click', () => field.set(''));
  show();
  return field;
}
