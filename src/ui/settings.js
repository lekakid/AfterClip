import { DEFAULTS, MAX_BUFFER_SECONDS, MIN_BUFFER_SECONDS, SHORT_SIDES, autoBitrate } from '../prefs/defaults.js';
import { createLayer, el } from './layer.js';
import { hotkeyFromEvent, hotkeyLabel } from './hotkey.js';
import { REVEAL_KEY } from './overlay.js';
import { DEFAULT_SITE_MODE, SITES, SITE_MODES, SITE_MODE_LABELS, hostPattern, normalizeCustomSites, normalizeSiteModes, siteCovering, siteOf } from '../prefs/sites.js';

/**
 * 설정 창. 화면 가운데에 뜨고, 저장하면 onSave(새 설정)를 부른다.
 * 창 안의 입력은 페이지로 전달하지 않는다 (YouTube 단축키가 입력란 글자에 반응하지 않도록).
 */
const CSS = `
  .back { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center;
          justify-content: center; font: 13px/1.5 system-ui, sans-serif; color: #eee; }
  .box { background: #1e1f22; border-radius: 10px; width: min(560px, calc(100vw - 32px)); display: flex; flex-direction: column;
         max-height: calc(100vh - 32px); overflow: hidden; box-shadow: 0 8px 32px rgba(0,0,0,.5); box-sizing: border-box; }
  .box:focus { outline: none; }
  h2 { font-size: 16px; margin: 0; padding: 16px 20px 10px; font-weight: 600; }
  .tabs { display: flex; gap: 2px; padding: 0 16px; border-bottom: 1px solid #444; flex: none; }
  .tabs button { color: #999; background: none; border-radius: 4px 4px 0 0; padding: 6px 12px 7px;
                 border-bottom: 2px solid transparent; margin-bottom: -1px; }
  .tabs button:hover { color: #eee; background: rgba(255,255,255,.06); }
  .tabs button[aria-selected=true] { color: #eee; border-bottom-color: #3a6ff7; font-weight: 600; }
  .tabs button:focus-visible { outline: 2px solid #3a6ff7; outline-offset: -2px; }
  /* 탭 내용을 한 칸에 겹쳐 두어 창 높이를 가장 긴 탭에 맞춘다 (탭을 바꿔도 창 크기가 그대로). 창이 낮으면 이 부분만 스크롤 */
  .panels { display: grid; overflow: auto; min-height: 0; padding: 2px 20px 0; }
  .panel { grid-area: 1 / 1; min-width: 0; }
  .panel.hidden { visibility: hidden; }
  .row { display: grid; grid-template-columns: 130px 1fr; gap: 4px 12px; align-items: center; margin: 10px 0; }
  .row > label { color: #ccc; }
  .hint { grid-column: 2; font-size: 12px; color: #999; }
  .hint.warn { color: #fc6; }
  input, select { font: inherit; color: #eee; background: #2b2d31; border: 1px solid #444; border-radius: 4px;
                  padding: 4px 6px; box-sizing: border-box; }
  /* 줄의 입력 칸은 칸을 꽉 채우지 않고 왼쪽에 둔다. 숫자·선택·단축키 칸은 같은 너비(150px)에서 시작하고 긴 선택지만 넓어진다 */
  .row > input, .row > select, .row > .hk, .row > label { justify-self: start; }
  .row > input[type=number] { width: 150px; }
  .row > select { min-width: 150px; }
  input:focus, select:focus { outline: 2px solid #3a6ff7; outline-offset: -1px; }
  .hk { display: flex; gap: 6px; }
  .hk input { width: 150px; cursor: pointer; }
  .hk input.listening { outline: 2px solid #fc3; }
  .note { font-size: 12px; color: #999; margin: 14px 0 12px; white-space: pre-line; }
  .mark { color: #fc6; font-weight: 700; }
  .buttons { display: flex; gap: 6px; padding: 12px 20px 16px; border-top: 1px solid #444; flex: none; }
  .buttons .space { flex: 1; }
  button { font: inherit; color: #fff; background: #3a6ff7; border: 0; border-radius: 4px; padding: 5px 14px; cursor: pointer; }
  button.secondary { background: rgba(255,255,255,.14); }
  h3 { font-size: 13px; font-weight: 600; color: #ccc; margin: 16px 0 6px; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  h3 .hint { font-weight: 400; }
  .panel > h3:first-child { margin-top: 4px; }
  /* 사이트 한 줄: 이름 · 동작 · 지우기 칸. 기본 사이트도 지우기 칸을 비워 두어 추가한 사이트와 열이 맞는다 */
  .sites { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; }
  .sites label { display: grid; grid-template-columns: minmax(0, 1fr) 100px 22px; gap: 4px; align-items: center; min-width: 0; color: #ddd; }
  .sites label.off .name { color: #888; }
  .sites label.here { font-weight: 600; }
  .sites .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sites select { width: 100%; padding: 1px 4px; font-weight: 400; }
  .sites button.del { align-self: stretch; padding: 0; line-height: 1; font-weight: 400; }
  .add { display: flex; gap: 6px; margin: 10px 0 0; }
  .add input { flex: 1; min-width: 0; }
  .add button { flex: none; }
  .add-hint { font-size: 12px; color: #fc6; margin: 4px 0 0; }
`;

const sideLabel = (s) => `${s}p`;
const mbps = (bps) => `${+(bps / 1e6).toFixed(1)}Mbps`;

let open = null; // 이미 열린 창이 있으면 다시 열지 않는다

/** 이 프레임에 설정 창이 떠 있는지 (떠 있는 동안 영상 위 버튼을 띄우지 않는다) */
export const isSettingsOpen = () => !!open;

/**
 * 떠 있는 창에 입력 중인 값 (저장하지 않은 것 포함). 다른 프레임에 창을 옮겨 띄울 때 openSettings의 draft로 넘긴다.
 * @returns {{ values: object, siteModes: object, customSites: string[], tab: number } | null}
 */
export const settingsDraft = () => open?.draft() ?? null;

/** 떠 있는 창을 저장하지 않고 닫는다 */
export const closeSettings = () => open?.close();

/** 다른 프레임에서 받은 초안을 믿을 수 있는 모양으로: 설정 항목은 기본값과 같은 형식인 것만, 탭은 범위 안만 */
function cleanDraft(draft) {
  if (!draft || typeof draft !== 'object') return null;
  const values = {};
  for (const [k, v] of Object.entries(draft.values ?? {})) {
    if (Object.hasOwn(DEFAULTS, k) && typeof v === typeof DEFAULTS[k]) values[k] = v;
  }
  if (!SHORT_SIDES.includes(values.outputShortSide)) delete values.outputShortSide;
  const tab = Number.isInteger(draft.tab) ? draft.tab : 0;
  return {
    values,
    siteModes: draft.siteModes && typeof draft.siteModes === 'object' ? draft.siteModes : null,
    customSites: Array.isArray(draft.customSites) ? normalizeCustomSites(draft.customSites) : null,
    tab,
  };
}

/**
 * @param {{ config: object, siteModes?: object, customSites?: string[], draft?: object,
 *           onSave: (next: object, siteModes: object, customSites: string[]) => void }} opts
 *   siteModes: 사이트별 동작 { [id]: 'off' | 'manual' | 'auto' } (sites.js). onSave에 모든 사이트의 새 동작을 넘긴다
 *   customSites: 사용자가 추가한 사이트 (호스트 패턴 목록). 창에서 추가·삭제하고 onSave에 새 목록을 넘긴다
 *   draft: settingsDraft()로 받은 입력 중인 값. 있으면 그 값과 탭으로 연다 (저장은 여전히 눌러야 한다)
 */
export function openSettings({ config: saved, siteModes: savedModes = {}, customSites: savedCustom = [], draft: rawDraft, onSave }) {
  if (open) return open.focus();
  const draft = cleanDraft(rawDraft);
  const config = draft ? { ...saved, ...draft.values } : saved; // 칸의 처음 값
  const siteModes = draft?.siteModes ?? savedModes;
  const customStart = draft?.customSites ?? normalizeCustomSites(savedCustom);
  const layer = createLayer('afterclip-settings', { hostCss: 'inset:0;', css: CSS, isolate: true });

  const seconds = el('input', { type: 'number', min: MIN_BUFFER_SECONDS, max: MAX_BUFFER_SECONDS, step: 5, value: config.bufferSeconds });
  const side = el('select', {}, ...SHORT_SIDES.map((s) => el('option', { value: s, textContent: sideLabel(s) })));
  side.value = String(config.outputShortSide); // loadConfig가 지원하는 값으로 맞춰 둔다
  const sizeHint = el('div', { className: 'hint' });
  // 단축키 칸. 다른 칸과 같은 조합은 받지 않는다
  const others = (self) => keyFields.filter((f) => f !== self);
  const recKey = hotkeyField(config.recordHotkey, () => others(recKey), '녹화 시작/중단');
  const saveKey = hotkeyField(config.hotkey, () => others(saveKey), '녹화 저장');
  const editKey = hotkeyField(config.editHotkey, () => others(editKey), '편집 창');
  const shotFileKey = hotkeyField(config.screenshotFileHotkey, () => others(shotFileKey), '스크린샷 파일로 저장');
  const shotKey = hotkeyField(config.screenshotHotkey, () => others(shotKey), '스크린샷 클립보드 복사');
  const keyFields = [recKey, saveKey, editKey, shotFileKey, shotKey];
  const listening = () => keyFields.some((f) => f.listening);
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
  const saveSwap = el('input', { type: 'checkbox', checked: config.saveButtonSwap });
  const swapHint = el('div', { className: 'hint' });
  const refreshSwap = () => (swapHint.textContent = saveSwap.checked
    ? '클릭: 편집 창 · 오른쪽 클릭: 바로 저장'
    : '클릭: 바로 저장 · 오른쪽 클릭: 편집 창');
  saveSwap.addEventListener('change', refreshSwap);
  refreshSwap();

  // 사이트별 동작 (사용 안 함·수동·자동). 이 창을 띄운 페이지의 사이트는 굵게 표시한다.
  // 기본 사이트 뒤에 사용자가 추가한 사이트를 두고, 그것만 지울 수 있다 (저장을 눌러야 반영)
  const modes = normalizeSiteModes(siteModes, customStart);
  const siteGrid = el('div', { className: 'sites' });
  const siteBox = (site, mode) => {
    const box = el('select', {}, ...SITE_MODES.map((m) => el('option', { value: m, textContent: SITE_MODE_LABELS[m] })));
    box.value = mode;
    const name = el('span', { className: 'name' });
    const del = site.custom
      ? el('button', { className: 'secondary del', type: 'button', textContent: '×', title: `${site.name} 지우기` })
      : null;
    const label = el('label', { title: `${site.name}\n${site.hosts.join(', ')}` }, name, box, del ?? el('span'));
    const paint = () => label.classList.toggle('off', box.value === 'off');
    box.addEventListener('change', paint);
    paint();
    const s = { site, box, paint, label, name };
    del?.addEventListener('click', (e) => {
      e.preventDefault();
      siteBoxes.splice(siteBoxes.indexOf(s), 1);
      renderSites();
    });
    return s;
  };
  const siteBoxes = [
    ...SITES.map((site) => siteBox(site, modes[site.id])),
    ...customStart.map((p) => siteBox({ id: `custom:${p}`, name: p, hosts: [p], custom: true }, modes[`custom:${p}`])),
  ];
  const customList = () => siteBoxes.filter((s) => s.site.custom).map((s) => s.site.name);

  // 사이트 추가: 주소나 호스트('*.example.com'은 하위 도메인 포함). 이 페이지가 어느 사이트에도 없으면 바로 넣는 버튼을 띄운다
  const hostHere = location.hostname;
  const addInput = el('input', { type: 'text', placeholder: '예: example.com, *.example.com', spellcheck: false });
  const addHint = el('p', { className: 'add-hint' });
  addHint.hidden = true;
  const addHere = el('button', { className: 'secondary', type: 'button' });
  const addSite = (raw) => {
    const p = hostPattern(raw);
    const fail = (text) => {
      addHint.textContent = text;
      addHint.hidden = false;
    };
    if (!p) return fail('호스트로 볼 수 없는 주소입니다');
    const has = siteCovering(p, customList());
    if (has) return fail(`이미 목록에 있습니다: ${has.name}`);
    siteBoxes.push(siteBox({ id: `custom:${p}`, name: p, hosts: [p], custom: true }, DEFAULT_SITE_MODE));
    addInput.value = '';
    renderSites();
  };
  addInput.addEventListener('input', () => (addHint.hidden = true));
  addInput.addEventListener('keydown', (e) => {
    if (e.code !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation(); // 창의 Enter(저장)로 이어지지 않게
    addSite(addInput.value);
  });
  addHere.addEventListener('click', () => addSite(hostHere));
  const addRow = el('div', { className: 'add' }, addInput,
    el('button', { className: 'secondary', type: 'button', textContent: '사이트 추가', onclick: () => addSite(addInput.value) }), addHere);
  function renderSites() {
    const here = siteOf(hostHere, customList())?.id;
    for (const s of siteBoxes) {
      s.name.textContent = s.site.id === here ? `${s.site.name} (이 사이트)` : s.site.name;
      s.label.classList.toggle('here', s.site.id === here);
    }
    siteGrid.replaceChildren(...siteBoxes.map((s) => s.label));
    // 이 페이지 호스트가 주소로 쓸 수 있고 아직 어느 사이트에도 없을 때만
    addHere.textContent = `이 사이트 (${hostHere})`;
    addHere.hidden = !!here || !hostPattern(hostHere);
    addHint.hidden = true;
  }
  renderSites();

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

  const row = (label, control, ...hints) => el('div', { className: 'row' }, el('label', {}, ...[label].flat()), control, ...hints);
  // 바꾸면 녹화를 다시 시작하는 설정: 이름 끝과 그 설명 앞에 같은 표시를 단다
  const mark = () => el('span', { className: 'mark', textContent: '*' });

  const close = () => {
    document.removeEventListener('fullscreenchange', onFullscreen);
    layer.hide();
    open = null;
  };
  const onFullscreen = () => layer.show();
  const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const collect = () => ({
    ...saved,
    bufferSeconds: Math.round(clamp(Number(seconds.value), MIN_BUFFER_SECONDS, MAX_BUFFER_SECONDS, saved.bufferSeconds)),
    outputShortSide: Number(side.value),
    hotkey: saveKey.value,
    editHotkey: editKey.value,
    saveButtonSwap: saveSwap.checked,
    recordHotkey: recKey.value,
    screenshotFileHotkey: shotFileKey.value,
    screenshotHotkey: shotKey.value,
    audioOffsetMs: Math.round(clamp(Number(offset.value), -2000, 2000, 0)),
    showOverlay: overlay.checked,
    screenshotButtonSwap: shotSwap.checked,
    screenshotSound: shotSound.checked,
    // 배포 빌드에는 칸이 없으므로 저장된 값을 그대로 둔다
    debug: __DEBUG_BUILD__ ? debug.checked : saved.debug,
  });
  const collectSites = () => Object.fromEntries(siteBoxes.map((s) => [s.site.id, s.box.value]));
  const save = () => {
    const next = collect();
    close();
    onSave(next, collectSites(), customList());
  };
  const hint = (text) => el('div', { className: 'hint', textContent: text });
  const note = (text) => el('p', { className: 'note', textContent: text });

  // 탭: 일반·녹화·스크린샷·단축키. reset은 그 탭 항목만 기본값으로 되돌린다 (저장을 눌러야 반영)
  const tabs = [
    {
      name: '일반',
      content: [
        row('영상 위 버튼', el('label', {}, overlay, ' 항상 표시'), hint(`끄면 ${REVEAL_KEY}를 눌러야 보임`)),
        el('h3', {}, '사이트별 동작'),
        siteGrid,
        addRow,
        addHint,
        note('수동: 시작 버튼을 눌러야 녹화합니다.\n'
          + '자동: 재생하면 바로 녹화합니다 (페이지를 새로 불러온 뒤부터).\n'
          + '사용 안 함: 녹화·버튼·단축키가 동작하지 않습니다.'),
      ],
      reset() {
        overlay.checked = DEFAULTS.showOverlay;
        for (const s of siteBoxes) {
          s.box.value = DEFAULT_SITE_MODE;
          s.paint();
        }
      },
    },
    {
      name: '녹화',
      content: [
        row('저장 길이 (초)', seconds, hint(`${MIN_BUFFER_SECONDS}~${MAX_BUFFER_SECONDS}초 (최대 ${MAX_BUFFER_SECONDS / 60}분)`)),
        row(['출력 해상도 ', mark()], side, sizeHint),
        row(['소리 싱크 보정 (ms) ', mark()], offset, hint('+면 소리를 늦게, -면 빠르게')),
        row('저장 버튼', el('label', {}, saveSwap, ' 클릭·오른쪽 클릭 동작 바꾸기'), swapHint),
        // 디버그 모드는 디버그 빌드에만 있다 (배포 빌드에는 MP4 재분석 기능이 없음)
        __DEBUG_BUILD__ ? row('디버그 모드', el('label', {}, debug, ' 켜기'), hint('저장 뒤 진단 로그 복사')) : null,
        el('p', { className: 'note' }, mark(), ' 표시한 설정을 바꾸면 녹화를 처음부터 다시 시작합니다.'),
      ],
      reset() {
        seconds.value = DEFAULTS.bufferSeconds;
        side.value = String(DEFAULTS.outputShortSide);
        offset.value = DEFAULTS.audioOffsetMs;
        saveSwap.checked = DEFAULTS.saveButtonSwap;
        refreshSwap();
        debug.checked = DEFAULTS.debug;
        refreshHints();
      },
    },
    {
      name: '스크린샷',
      content: [
        row('스크린샷 버튼', el('label', {}, shotSwap, ' 클릭·오른쪽 클릭 동작 바꾸기'), shotSwapHint),
        row('셔터음', el('label', {}, shotSound, ' 켜기')),
      ],
      reset() {
        shotSwap.checked = DEFAULTS.screenshotButtonSwap;
        refreshShotSwap();
        shotSound.checked = DEFAULTS.screenshotSound;
      },
    },
    {
      name: '단축키',
      content: [
        el('h3', {}, '녹화'),
        // 설명 문구는 두지 않는다 (사용자 결정). 칸 아래에는 겹침 경고만 뜬다
        row('녹화 시작/중단', recKey.box, recKey.hint),
        row('녹화 저장', saveKey.box, saveKey.hint),
        row('편집 창', editKey.box, editKey.hint),
        el('h3', {}, '스크린샷'),
        row('파일로 저장', shotFileKey.box, shotFileKey.hint),
        row('클립보드 복사', shotKey.box, shotKey.hint),
      ],
      reset() {
        // 기본값끼리는 겹치지 않으므로 모두 함께 되돌리면 겹침이 생기지 않는다
        recKey.set(DEFAULTS.recordHotkey);
        saveKey.set(DEFAULTS.hotkey);
        editKey.set(DEFAULTS.editHotkey);
        shotFileKey.set(DEFAULTS.screenshotFileHotkey);
        shotKey.set(DEFAULTS.screenshotHotkey);
      },
    },
  ];
  let current = 0;
  for (const [i, t] of tabs.entries()) {
    t.button = el('button', { type: 'button', role: 'tab', textContent: t.name, id: `rr-tab-${i}` });
    t.panel = el('div', { className: 'panel', role: 'tabpanel', id: `rr-panel-${i}` }, ...t.content);
    t.button.setAttribute('aria-controls', t.panel.id);
    t.panel.setAttribute('aria-labelledby', t.button.id);
    t.button.addEventListener('click', () => select(i));
    t.button.addEventListener('keydown', (e) => {
      const d = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      select((i + d + tabs.length) % tabs.length);
      tabs[current].button.focus();
    });
  }
  // 숨긴 탭은 visibility: hidden이라 Tab 키 초점도 받지 않는다
  const select = (i) => {
    current = i;
    for (const [j, t] of tabs.entries()) {
      t.button.setAttribute('aria-selected', String(i === j));
      t.button.tabIndex = i === j ? 0 : -1;
      t.panel.classList.toggle('hidden', i !== j);
    }
  };
  select(draft && draft.tab >= 0 && draft.tab < tabs.length ? draft.tab : 0);

  const box = el('div', { className: 'box', role: 'dialog', ariaLabel: 'AfterClip 설정' },
    el('h2', { textContent: 'AfterClip 설정' }),
    el('div', { className: 'tabs', role: 'tablist' }, ...tabs.map((t) => t.button)),
    el('div', { className: 'panels' }, ...tabs.map((t) => t.panel)),
    el('div', { className: 'buttons' },
      el('button', { className: 'secondary', textContent: '이 탭 기본값', type: 'button', onclick: () => tabs[current].reset() }),
      el('span', { className: 'space' }),
      el('button', { className: 'secondary', textContent: '취소', type: 'button', onclick: close }),
      el('button', { textContent: '저장', type: 'button', onclick: save })));
  const back = el('div', { className: 'back' }, box);
  back.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !listening()) close();
    else if (e.code === 'Enter') {
      const t = e.composedPath()[0];
      if (t !== box && !t?.classList?.contains('hkey') && !(t instanceof HTMLButtonElement)) save();
    }
  });
  layer.root.append(back);
  refreshHints();
  layer.show();
  document.addEventListener('fullscreenchange', onFullscreen);
  // 탭이나 칸에 초점을 주지 않고 창 자체에 둔다 (Esc·Enter를 받고, 다음 Tab 키는 첫 탭부터)
  box.tabIndex = -1;
  box.focus({ preventScroll: true });
  open = {
    focus: () => { if (!box.contains(layer.root.activeElement)) box.focus({ preventScroll: true }); },
    close,
    draft: () => ({ values: collect(), siteModes: collectSites(), customSites: customList(), tab: current }),
  };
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
