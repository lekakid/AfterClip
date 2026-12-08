import { BURST_SHUTTERS, DEFAULTS, MAX_BUFFER_SECONDS, MIN_BUFFER_SECONDS, SHORT_SIDES, SHOT_FORMATS, STAMP_CORNERS, STAMP_SOURCES, autoBitrate } from '../prefs/defaults.js';
import { createLayer, el } from './layer.js';
import { hotkeyFromEvent, hotkeyLabel } from './hotkey.js';
import { REVEAL_KEY } from './overlay.js';
import { fileNameField } from './file-name-field.js';
import { primeShutter } from './shutter.js';
import { NAME_TOKENS } from '../output/file-name.js';
import { DEFAULT_SITE_MODE, SITES, SITE_MODES, SITE_MODE_LABELS, hostPattern, normalizeCustomSites, normalizeSiteModes, siteCovering, siteOf } from '../prefs/sites.js';
import CSS from './settings.css?inline';

/**
 * 설정 창. 화면 가운데에 뜨고, 저장하면 onSave(새 설정)를 부른다.
 * 창 안의 입력은 페이지로 전달하지 않는다 (YouTube 단축키가 입력란 글자에 반응하지 않도록).
 */
const sideLabel = (s) => `${s}p`;
const STAMP_LABELS = { '': '넣지 않음', 'top-left': '왼쪽 위', 'top-right': '오른쪽 위', 'bottom-left': '왼쪽 아래', 'bottom-right': '오른쪽 아래' };
const STAMP_SOURCE_LABELS = { video: '영상 재생 시각', clock: '캡쳐한 시각', 'clock-time': '캡쳐한 시각 (날짜 제외)' };
const BURST_SHUTTER_LABELS = { every: '매 장마다', first: '처음 한 번만', off: '내지 않음' };
const FORMAT_LABELS = { png: 'PNG', jpg: 'JPG', webp: 'WebP' };
const mbps = (bps) => `${+(bps / 1e6).toFixed(1)}Mbps`;

let open = null; // 이미 열린 창이 있으면 다시 열지 않는다

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 마우스 그림. side('left' | 'right') 버튼을 칠한다. Trusted Types 때문에 innerHTML 없이 만든다 */
export function mouseIcon(side) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'mouse');
  svg.setAttribute('viewBox', '0 0 16 22');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    svg.append(n);
  };
  // 몸통 위쪽 반원(중심 8,8 반지름 6.5)을 가운데 선으로 나눈 한쪽
  add('path', { class: 'pressed', d: side === 'left' ? 'M8 1.5A6.5 6.5 0 0 0 1.5 8H8Z' : 'M8 1.5A6.5 6.5 0 0 1 14.5 8H8Z' });
  add('rect', { class: 'body', x: 1.5, y: 1.5, width: 13, height: 19, rx: 6.5 });
  add('path', { class: 'body', d: 'M8 1.5V8M1.5 8H14.5' });
  return svg;
}

/** 맞바꾸기 단추의 위아래 화살표 그림 */
function swapIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M5 2v11M2 10l3 3 3-3M11 14V3M8 6l3-3 3 3');
  svg.append(path);
  return svg;
}

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 버튼의 클릭·오른쪽 클릭 동작 표 + 맞바꾸기 단추. 표의 왼쪽 칸은 누르는 쪽을 칠한 마우스 그림(화면 읽기 프로그램에는 글로),
 * 오른쪽 칸은 그 동작. 단추를 누르면 두 동작 글자가 서로의 칸으로 곧게 옮겨 간 뒤 맞바뀐다.
 * actions()는 [바꾸지 않았을 때의 클릭 동작, 오른쪽 클릭 동작]. value는 설정 *ButtonSwap 값(맞바꿨는지)
 */
function clickSwap(name, actions, initial) {
  let swapped = !!initial;
  const v1 = el('span');
  const v2 = el('span');
  const key = (side, label) => el('div', { className: 'k', title: label }, mouseIcon(side), el('span', { className: 'sr', textContent: label }));
  const table = el('div', { className: 'cm-table', role: 'group', ariaLabel: `${name} 마우스 동작` },
    key('left', '클릭'), el('div', { className: 'v' }, v1),
    key('right', '오른쪽 클릭'), el('div', { className: 'v' }, v2));
  const btn = el('button', { type: 'button', className: 'cm-swap', title: '클릭·오른쪽 클릭 동작 맞바꾸기', ariaLabel: '클릭·오른쪽 클릭 동작 맞바꾸기' }, swapIcon());
  const node = el('div', { className: 'clickmap' }, table, btn);
  const paint = () => {
    const [a, b] = actions();
    v1.textContent = swapped ? b : a;
    v2.textContent = swapped ? a : b;
    btn.ariaPressed = String(swapped);
  };
  const set = (v) => {
    for (const s of [v1, v2]) s.getAnimations().forEach((a) => a.cancel());
    table.classList.remove('crossing');
    swapped = !!v;
    paint();
  };
  let moving = false; // 옮기는 동안(0.26초)은 다시 눌러도 무시한다
  btn.addEventListener('click', async () => {
    if (moving) return;
    const next = !swapped;
    if (reduceMotion()) return set(next);
    const d = v2.parentNode.offsetTop - v1.parentNode.offsetTop;
    const opts = { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' };
    table.classList.add('crossing');
    moving = true;
    try {
      await Promise.all([v1.animate([{ transform: 'none' }, { transform: `translateY(${d}px)` }], opts).finished,
        v2.animate([{ transform: 'none' }, { transform: `translateY(${-d}px)` }], opts).finished]);
      set(next);
    } catch {
      // 옮기는 중에 set()이 취소함 (이 탭 기본값으로 등). 그 값이 맞다
    } finally {
      moving = false;
    }
  });
  paint();
  return { node, paint, get value() { return swapped; }, set value(v) { set(v); } };
}

/** 스위치(체크박스) + 옆의 상태 글자. 글자는 CSS가 data-on/off에서 골라 쓴다 (코드로 checked를 바꿔도 맞음, settings.css .state) */
const switchLabel = (input, on = '켜짐', off = '꺼짐') => el('label', {}, input, el('span', { className: 'state', dataset: { on, off } }));

// 캡쳐 시각 위치 고르기의 미리보기 글자 (기준마다)
const STAMP_SAMPLES = { video: '▶ 01:23:45', clock: '🕓 2026.12.06 21:04:10', 'clock-time': '🕓 21:04:10' };

/**
 * 접었다 펼치는 상자. open(true)면 내용 높이까지 펼치며 나타나고 false면 접히며 사라진다 (settings.css .collapse).
 * 창을 처음 그릴 때는 애니메이션 없이 그 상태로 두고, 그 뒤부터 움직인다
 */
function collapsible(content, className = '') {
  const node = el('div', { className: `collapse ${className}`.trim() }, el('div', { className: 'fold-in' }, content));
  requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('animate')));
  return { node, open: (on) => node.classList.toggle('open', on) };
}

/**
 * 하위 옵션 묶음: 부모 줄과 그 아래 접히는 하위 줄(fold)을 한 상자에 담는다. on(true)이면 상자 바탕·테두리가 보이고
 * 하위 줄 위에 점선이 그어진다 (settings.css .group). 펼치고 접는 것은 fold.open으로 따로 한다
 */
function optionGroup(parentRow, fold) {
  const node = el('div', { className: 'group' }, parentRow, fold.node);
  return { node, on: (on) => node.classList.toggle('on', on) };
}

/**
 * 캡쳐 시각 넣기: 켜고 끄는 스위치(toggle, "캡쳐 시각 넣기" 줄)와 위치를 고르는 영상 틀(picker, 하위 줄 "캡쳐 시각 위치")을 따로 돌려준다.
 * 틀의 4분의 1 칸이 각각 그 구석을 고르는 단추이고, 구석마다 카메라 화면 같은 ㄱ자 표시를 둔다 (고른 구석은 굵고 강조색).
 * 고른 구석에 기준(source())에 맞는 시각을 미리 찍는다. 다시 켜면 마지막으로 고른 구석(처음이면 오른쪽 아래)으로 돌아간다.
 * 틀을 접고 펼치는 것은 하위 줄 묶음이 한다. value는 '' 또는 STAMP_CORNERS 중 하나. 사용자가 바꾸면 onChange를 부른다 (value를 코드로 바꾸면 부르지 않음)
 */
function stampPicker(initial, source, onChange) {
  let value = '';
  let last = 'bottom-right';
  const state = el('span');
  const toggle = el('button', { type: 'button', className: 'switch', role: 'switch', ariaLabel: '캡쳐 시각 넣기' }, el('span', { className: 'track' }), state);
  const quads = STAMP_CORNERS.map((c) => el('button', { type: 'button', className: 'quad', dataset: { corner: c }, title: STAMP_LABELS[c], ariaLabel: STAMP_LABELS[c] },
    el('span', { className: 'stamp' })));
  const frame = el('div', { className: 'frame' }, el('span', { className: 'play' }), ...quads);
  const where = el('span', { className: 'where' });
  const picker = el('div', { className: 'corner-pick' }, frame, where);
  const paint = () => {
    toggle.ariaChecked = String(!!value);
    state.textContent = value ? '켜짐' : '꺼짐';
    where.textContent = value ? STAMP_LABELS[value] : '';
    const text = STAMP_SAMPLES[source()] ?? '';
    for (const q of quads) {
      q.ariaPressed = String(q.dataset.corner === value);
      q.disabled = !value;
      q.firstChild.textContent = text;
    }
  };
  const set = (v) => {
    value = STAMP_CORNERS.includes(v) ? v : '';
    if (value) last = value;
    paint();
  };
  const pick = (v) => {
    set(v);
    onChange();
  };
  toggle.addEventListener('click', () => pick(value ? '' : last));
  for (const q of quads) q.addEventListener('click', () => pick(q.dataset.corner));
  set(initial);
  return { toggle, picker, paint, get value() { return value; }, set value(v) { set(v); } };
}

/** 이 프레임에 설정 창이 떠 있는지 (떠 있는 동안 영상 위 버튼을 띄우지 않는다) */
export const isSettingsOpen = () => !!open;

/**
 * 떠 있는 창에 입력 중인 값 (저장하지 않은 것 포함). 다른 프레임에 창을 옮겨 띄울 때 openSettings의 draft로 넘긴다.
 * @returns {{ values: object, siteModes: object, customSites: string[], tab: number } | null}
 */
export const settingsDraft = () => open?.draft() ?? null;

/** 떠 있는 창을 저장하지 않고 닫는다 */
export const closeSettings = () => open?.close();

/**
 * 셔터음 크기 슬라이더 (0~100, 5 단위). 옆에 크기 글자(0이면 "꺼짐")를 보이고, 놓으면(change) 고른 크기로 셔터음을 들려준다.
 * 채운 부분은 --fill(0~100%)로 그린다. value를 코드로 바꿔도 글자와 채움이 맞는다.
 */
function volumeSlider(initial) {
  const input = el('input', { type: 'range', min: 0, max: 100, step: 5, value: initial, 'aria-label': '셔터음 크기' });
  const label = el('span', { className: 'vol-value' });
  const paint = () => {
    const v = Number(input.value);
    label.textContent = v ? `${v}%` : '꺼짐';
    input.style.setProperty('--fill', `${v}%`);
    input.setAttribute('aria-valuetext', label.textContent);
  };
  input.addEventListener('input', paint);
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (v > 0) primeShutter(v).play();
  });
  paint();
  return {
    node: el('div', { className: 'volume' }, input, label),
    get value() { return Number(input.value); },
    set value(v) {
      input.value = v;
      paint();
    },
  };
}

/** 다른 프레임에서 받은 초안을 믿을 수 있는 모양으로: 설정 항목은 기본값과 같은 형식인 것만, 탭은 범위 안만 */
function cleanDraft(draft) {
  if (!draft || typeof draft !== 'object') return null;
  const values = {};
  for (const [k, v] of Object.entries(draft.values ?? {})) {
    if (Object.hasOwn(DEFAULTS, k) && typeof v === typeof DEFAULTS[k]) values[k] = v;
  }
  if (!SHORT_SIDES.includes(values.outputShortSide)) delete values.outputShortSide;
  if ('burstShutter' in values && !BURST_SHUTTERS.includes(values.burstShutter)) delete values.burstShutter;
  if ('screenshotFormat' in values && !SHOT_FORMATS.includes(values.screenshotFormat)) delete values.screenshotFormat;
  if ('screenshotStamp' in values && values.screenshotStamp !== '' && !STAMP_CORNERS.includes(values.screenshotStamp)) delete values.screenshotStamp;
  if ('screenshotStampSource' in values && !STAMP_SOURCES.includes(values.screenshotStampSource)) delete values.screenshotStampSource;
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
  // 파일 이름 칸이 contenteditable이라 <body>에 붙인다 (layer.js layerParent)
  const layer = createLayer('afterclip-settings', { hostCss: 'inset:0;', css: CSS, isolate: true, inBody: true });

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
  const overlay = el('input', { type: 'checkbox', role: 'switch', checked: config.showOverlay });
  const grip = el('input', { type: 'checkbox', role: 'switch', checked: config.showGrip });
  const premium = el('input', { type: 'checkbox', role: 'switch', checked: config.blockPremium });
  const shotVolume = volumeSlider(config.screenshotVolume);
  const burstSound = el('select', {}, ...BURST_SHUTTERS.map((m) => el('option', { value: m, textContent: BURST_SHUTTER_LABELS[m] })));
  burstSound.value = config.burstShutter;
  const alsoFile = el('input', { type: 'checkbox', role: 'switch', checked: config.screenshotAlsoFile });
  const burstOn = el('input', { type: 'checkbox', role: 'switch', checked: config.burstEnabled });
  const burstRec = el('input', { type: 'checkbox', role: 'switch', checked: config.burstWhileRecording });
  // 켰을 때만 보이는 경고: 연사하는 동안 페이지가 바빠 녹화 프레임이 빠질 수 있다 (고르는 창을 처음 띄울 때 0.2초 등, TESTLOG 2026-12-07)
  const burstRecWarn = collapsible(el('div', { className: 'hint warn', textContent: '⚠️ 녹화 영상이 일부 누락될 수 있습니다.' }), 'burst-warn'); // ⚠(U+26A0)은 기본 표시가 글자라 U+FE0F를 붙여야 컬러 이모지로 그려진다
  // 켜고 끌 때 부드럽게 펼치고 접는다 (캡쳐 시각 틀과 같은 collapsible)
  const refreshBurstRec = () => burstRecWarn.open(burstRec.checked);
  burstRec.addEventListener('change', refreshBurstRec);
  refreshBurstRec();
  const stampSource = el('select', {}, ...STAMP_SOURCES.map((s) => el('option', { value: s, textContent: STAMP_SOURCE_LABELS[s] })));
  stampSource.value = config.screenshotStampSource;
  // 넣지 않으면 위치·기준은 고를 필요가 없어 하위 줄째 접는다 (줄은 row를 정의한 뒤에 만든다)
  let stampFold = null;
  let stampGroup = null;
  const refreshStamp = () => {
    stampSource.disabled = !stamp.value;
    stampFold?.open(!!stamp.value);
    stampGroup?.on(!!stamp.value);
    stamp.paint();
  };
  const stamp = stampPicker(config.screenshotStamp, () => stampSource.value, refreshStamp);
  stampSource.addEventListener('change', refreshStamp);
  refreshStamp();
  const debug = el('input', { type: 'checkbox', role: 'switch', checked: config.debug });
  const shotFormat = el('select', {}, ...SHOT_FORMATS.map((f) => el('option', { value: f, textContent: FORMAT_LABELS[f] })));
  shotFormat.value = config.screenshotFormat;
  // 파일로도 저장을 켜면 복사 칸이 '클립보드 + PNG'가 되어 두 설정이 이어져 보인다
  const shotSwap = clickSwap('스크린샷 버튼', () => [alsoFile.checked ? `클립보드 + ${FORMAT_LABELS[shotFormat.value]}` : '클립보드', `${FORMAT_LABELS[shotFormat.value]} 파일`], config.screenshotButtonSwap);
  const saveSwap = clickSwap('저장 버튼', () => ['바로 저장', '편집 창'], config.saveButtonSwap);
  // 파일 이름 틀 (녹화·스크린샷 따로)
  const recName = fileNameField({ value: config.recordFileName, tokens: NAME_TOKENS.record, ext: 'mp4', root: layer.root });
  const shotName = fileNameField({ value: config.screenshotFileName, tokens: NAME_TOKENS.screenshot, ext: shotFormat.value, root: layer.root });
  // 파일 유형을 바꾸면 버튼 동작 안내와 파일 이름 미리보기의 확장자도 바꾼다
  const refreshShotFormat = () => {
    shotSwap.paint();
    shotName.setExt(shotFormat.value);
  };
  shotFormat.addEventListener('change', refreshShotFormat);
  alsoFile.addEventListener('change', () => shotSwap.paint());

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
  stampFold = collapsible(el('div', { className: 'sub' }, row('캡쳐 시각 위치', stamp.picker), row('캡쳐 시각 기준', stampSource)));
  stampGroup = optionGroup(row('캡쳐 시각 넣기', stamp.toggle), stampFold);
  refreshStamp();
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
    saveButtonSwap: saveSwap.value,
    recordFileName: recName.value,
    screenshotFormat: shotFormat.value,
    screenshotFileName: shotName.value,
    recordHotkey: recKey.value,
    screenshotFileHotkey: shotFileKey.value,
    screenshotHotkey: shotKey.value,
    audioOffsetMs: Math.round(clamp(Number(offset.value), -2000, 2000, 0)),
    showOverlay: overlay.checked,
    showGrip: grip.checked,
    blockPremium: premium.checked,
    screenshotButtonSwap: shotSwap.value,
    screenshotVolume: shotVolume.value,
    burstShutter: burstSound.value,
    screenshotAlsoFile: alsoFile.checked,
    burstEnabled: burstOn.checked,
    burstWhileRecording: burstRec.checked,
    screenshotStamp: stamp.value,
    screenshotStampSource: stampSource.value,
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
  // 연사를 끄면 연사에만 쓰는 줄(녹화 중 연사·연사 셔터음)은 고를 필요가 없어 접는다
  const burstFold = collapsible(el('div', { className: 'sub' },
    row('녹화 중 연사', switchLabel(burstRec), hint('녹화 중에도 연사 기능을 사용합니다.'), burstRecWarn.node),
    row('연사 셔터음', burstSound, hint('연사로 찍을 때 셔터음을 내는 방식')),
  ));
  const burstGroup = optionGroup(row('연사', switchLabel(burstOn), hint('스크린샷 버튼이나 파일 저장 단축키를 길게 누르면 연사합니다.')), burstFold);
  const refreshBurstOn = () => {
    burstFold.open(burstOn.checked);
    burstGroup.on(burstOn.checked);
  };
  burstOn.addEventListener('change', refreshBurstOn);
  refreshBurstOn();
  const note = (text) => el('p', { className: 'note', textContent: text });

  // 탭: 일반·녹화·스크린샷·단축키. reset은 그 탭 항목만 기본값으로 되돌린다 (저장을 눌러야 반영)
  const tabs = [
    {
      name: '일반',
      content: [
        el('h3', {}, '표시 설정'),
        row('영상 위 버튼', switchLabel(overlay, '표시', '표시 안 함'), hint(`끄면 ${REVEAL_KEY}를 누른 동안만 보임`)),
        row('위치 손잡이', switchLabel(grip, '표시', '표시 안 함'), hint(`끄면 ${REVEAL_KEY}를 누른 동안만 보임`)),
        el('h3', {}, '콘텐츠 보호'),
        row('유료 콘텐츠 보호', switchLabel(premium), hint('(실험적) 멤버십·유료 영상은 녹화·스크린샷을 막음')),
        el('h3', {}, '사이트별 동작'),
        siteGrid,
        addRow,
        addHint,
        note('수동: 시작 버튼을 눌러야 녹화합니다.\n'
          + '자동: 재생하면 바로 녹화합니다.\n'
          + '사용 안 함: 녹화·버튼·단축키가 동작하지 않습니다.'),
      ],
      reset() {
        overlay.checked = DEFAULTS.showOverlay;
        grip.checked = DEFAULTS.showGrip;
        premium.checked = DEFAULTS.blockPremium;
        for (const s of siteBoxes) {
          s.box.value = DEFAULT_SITE_MODE;
          s.paint();
        }
      },
    },
    {
      name: '녹화',
      content: [
        el('h3', {}, '동작 설정'),
        row('저장 버튼', saveSwap.node),
        // 디버그 모드는 디버그 빌드에만 있다 (배포 빌드에는 MP4 재분석 기능이 없음)
        __DEBUG_BUILD__ ? row('디버그 모드', switchLabel(debug), hint('저장 뒤 진단 로그 복사')) : null,
        el('h3', {}, '저장 설정'),
        row('저장 길이 (초)', seconds, hint(`${MIN_BUFFER_SECONDS}~${MAX_BUFFER_SECONDS}초 (최대 ${MAX_BUFFER_SECONDS / 60}분)`)),
        row(['출력 해상도 ', mark()], side, sizeHint),
        row(['소리 싱크 보정 (ms) ', mark()], offset, hint('+면 소리를 늦게, -면 빠르게')),
        row('파일 이름', recName.field, recName.tokenBar),
        row('미리보기', recName.preview),
        el('p', { className: 'note' }, mark(), ' 표시한 설정을 바꾸면 녹화를 처음부터 다시 시작합니다.'),
      ],
      reset() {
        seconds.value = DEFAULTS.bufferSeconds;
        side.value = String(DEFAULTS.outputShortSide);
        offset.value = DEFAULTS.audioOffsetMs;
        saveSwap.value = DEFAULTS.saveButtonSwap;
        debug.checked = DEFAULTS.debug;
        recName.set(DEFAULTS.recordFileName);
        refreshHints();
      },
    },
    {
      name: '스크린샷',
      content: [
        el('h3', {}, '동작 설정'),
        row('스크린샷 버튼', shotSwap.node),
        row('파일로도 저장', switchLabel(alsoFile), hint('클립보드에 복사할 때 같은 이미지를 파일로도 저장')),
        row('셔터음 크기', shotVolume.node),
        burstGroup.node,
        el('h3', {}, '저장 설정'),
        stampGroup.node,
        row('파일 유형', shotFormat),
        row('파일 이름', shotName.field, shotName.tokenBar),
        row('미리보기', shotName.preview),
      ],
      reset() {
        alsoFile.checked = DEFAULTS.screenshotAlsoFile;
        burstOn.checked = DEFAULTS.burstEnabled;
        refreshBurstOn();
        burstRec.checked = DEFAULTS.burstWhileRecording;
        refreshBurstRec();
        shotSwap.value = DEFAULTS.screenshotButtonSwap;
        shotFormat.value = DEFAULTS.screenshotFormat;
        refreshShotFormat();
        shotVolume.value = DEFAULTS.screenshotVolume;
        burstSound.value = DEFAULTS.burstShutter;
        stamp.value = DEFAULTS.screenshotStamp;
        stampSource.value = DEFAULTS.screenshotStampSource;
        refreshStamp();
        shotName.set(DEFAULTS.screenshotFileName);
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
