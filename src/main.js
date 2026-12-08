import { GM_addValueChangeListener, GM_getValue, GM_info, GM_registerMenuCommand, GM_setClipboard, GM_setValue, GM_xmlhttpRequest } from '$';
import { DEFAULTS, loadConfig, migrateConfig, normalizeConfig, saveConfig } from './prefs/config.js';
import { createApp } from './app.js';
import { downloadFile } from './output/download.js';
import { toast } from './ui/toast.js';
import { createFrameBridge, createTopBridge } from './link/frames.js';
import { ReplayManager } from './record/manager.js';
import { createTabLink } from './link/tabs.js';
import { normalizeCustomSites, normalizeSiteModes, setCustomSites, siteModeOf, siteOf } from './prefs/sites.js';
import { premiumRule } from './record/guard.js';

const TAG = '[AfterClip]';
// package.json 버전 (vite.config.js에서 주입). 로그로 어느 빌드가 돌고 있는지 확인한다.
// 디버그 빌드는 뒤에 '-debug'를 붙여 로그에서 구별한다 (@version에는 붙이지 않음)
const VERSION = (typeof __BUILD_VERSION__ !== 'undefined' ? __BUILD_VERSION__ : 'dev') + (__DEBUG_BUILD__ ? '-debug' : '');
const IS_TOP = window.top === window.self;
// 스크립트는 모든 페이지에서 돌고, 기능은 지원 사이트(sites.js) 중 설정에서 '사용 안 함'으로 두지 않은 곳에서만 켠다.
// 사이트별 동작(사용 안 함·수동·자동) 중 켜고 끄기는 바로 반영한다 (onSiteModes). 자동 녹화는 페이지를 불러올 때만 켠다:
// 자동이 아니던 사이트를 자동으로 바꿔도 이 페이지에서는 녹화 대기로 두고, 새로 불러오면 녹화를 켠 채 시작한다
// 사용자가 추가한 사이트(GM 저장소 customSites)도 지원 사이트로 다룬다. 추가·삭제도 바로 반영한다 (onSiteModes)
setCustomSites(GM_getValue('customSites', []));
const loadSiteModes = () => normalizeSiteModes(GM_getValue('siteModes', {}));
const isOn = (mode) => !!mode && mode !== 'off';
let siteMode = siteModeOf(location.hostname, loadSiteModes());
const SUPPORTED = isOn(siteMode);

/** 스크립트 관리자 이름 (GM_info.scriptHandler. 예: 'Tampermonkey', 'AdGuard'). 알 수 없으면 '' */
const HANDLER = (() => {
  try {
    return String(GM_info?.scriptHandler ?? '');
  } catch {
    return '';
  }
})();
/**
 * AdGuard에서는 돌지 않는다: GM_addValueChangeListener가 없어 프레임·탭 연결과 다른 탭의 설정 변경 반영이 안 되고,
 * GM_xmlhttpRequest는 브라우저 밖 프록시(local.adguard.org)가 받아 와 blob URL을 읽지 못한다.
 * 지원 사이트의 최상위에만 안내를 띄운다 (@match가 모든 페이지라 그 밖에서는 조용히)
 */
const IS_ADGUARD = /adguard/i.test(HANDLER);
/**
 * GM 저장소 변경 알림. 없으면 프레임 사이 명령(bus)·다른 탭 연결·다른 탭에서 바꾼 설정 반영을 쓰지 않는다.
 * 각 프레임은 연결되지 않은 iframe처럼 혼자 동작한다 (AdGuard 말고도 이것이 없는 스크립트 관리자가 시작하다 멈추지 않게)
 */
const HAS_LISTENER = typeof GM_addValueChangeListener === 'function';

/**
 * 다른 탭이 만든 blob URL을 읽는다 (다른 탭 스크린샷, tabs.js). Chrome Tampermonkey는 blob URL을 확장 쪽(offscreen 문서)에서
 * 읽어 출처가 달라도 받는다. Firefox는 확장도 다른 출처의 blob URL을 읽을 수 없고(Firefox 출처 검사), Tampermonkey는
 * 탭 안에서 읽다 실패하면 콜백 없이 멈추므로 쓰지 않는다 (base64를 GM 저장소에 싣는 원래 방법).
 * @returns {((url: string) => Promise<ArrayBuffer>) | undefined}
 */
const fetchBlob = typeof GM_xmlhttpRequest === 'function' && !/Firefox\//.test(navigator.userAgent)
  ? (url) => new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      url,
      method: 'GET',
      responseType: 'arraybuffer',
      onload: (r) => (r.response instanceof ArrayBuffer ? resolve(r.response) : reject(new Error(`blob을 받지 못함 (${r.status})`))),
      onerror: () => reject(new Error('blob을 읽지 못함')),
      ontimeout: () => reject(new Error('blob 읽기 시간 초과')),
    });
  })
  : undefined;

/**
 * 유료·멤버 전용 판별에 쓸 사이트 API를 JSON으로 받는다 (record/guard.js). 페이지의 CORS·쿠키와 상관없이 받으려고
 * GM_xmlhttpRequest를 쓴다. 쿠키는 사이트가 직접 부를 때처럼 싣는다 (Bilibili는 쿠키가 없으면 412로 거절함). 받을 주소는 머리글 @connect
 */
const fetchJson = typeof GM_xmlhttpRequest === 'function'
  ? ({ url, method = 'GET', headers, body }) => new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      url,
      method,
      headers,
      data: body,
      timeout: 10_000,
      responseType: 'json',
      onload: (r) => (r.status >= 200 && r.status < 300 && r.response && typeof r.response === 'object' ? resolve(r.response) : reject(new Error(`응답 ${r.status}`))),
      onerror: () => reject(new Error('받지 못함')),
      ontimeout: () => reject(new Error('시간 초과')),
    });
  })
  : undefined;

// 프레임 사이 명령 통로 (frames.js 참고). 페이지가 읽거나 쓸 수 없는 GM 저장소를 쓴다.
// 변경 알림이 없으면 명령을 받을 수 없어 프레임을 잇지 않는다 (postMessage만으로는 페이지가 명령을 흉내 낼 수 있음)
const bus = HAS_LISTENER && {
  send: (msg) => GM_setValue('frameCommand', msg),
  listen: (fn) => GM_addValueChangeListener('frameCommand', (_name, _old, value) => fn(value)),
};

/**
 * 모든 최상위: Tampermonkey 메뉴에 "설정"을 등록한다 (끈 사이트를 다시 켤 수 있게 사이트와 관계없이).
 * 지원 사이트: 녹화, 영상 위 버튼, 단축키, iframe이면 최상위와 연결.
 * 지원 사이트가 아니거나 사용 안 함인 최상위(passive): 녹화하지 않는다. 지원 사이트의 iframe이 연결해 오면
 *   설정 창을 띄우고 녹화본을 대신 저장한다. 단축키는 녹화 중인 iframe이 있을 때만 가로챈다.
 * 지원 사이트가 아닌 iframe: 아무것도 하지 않는다 (사용 안 함인 지원 사이트 iframe은 켜지면 시작, onSiteModes).
 */
let app = null;
/** @param {boolean} [onLoad] 페이지를 불러올 때 시작하는지 (자동 사이트는 이때만 녹화를 켠 채 시작) */
function start(onLoad = true) {
  const on = isOn(siteMode);
  const passive = !on;
  const auto = onLoad && siteMode === 'auto';
  if (on) console.log(TAG, `버전 ${VERSION}`, IS_TOP ? '' : `(iframe ${location.host})`, auto ? '자동 녹화' : '수동 녹화', HANDLER, HAS_LISTENER ? '' : '(변경 알림 없음: 프레임·탭 연결 안 함)');

  // 유료·멤버 전용 판별은 이 프레임 사이트의 판별기로 (guard.js. 판별기가 없는 사이트는 막지 않음)
  const manager = new ReplayManager({ mode: auto ? 'auto' : 'manual', enabled: on, premium: premiumRule(siteOf(location.hostname)?.id, { fetchJson }) });
  manager.init();

  let connected = !passive;
  const topBridge = IS_TOP && bus
    ? createTopBridge({
      bus,
      download: downloadFile,
      onSettings: (draft) => app.showSettings({ draft }),
      canEdit: () => app.frameEditorAnswer(),
      onEdit: (clip) => app.openFrameEditor(clip),
      canBurst: (count) => app.frameBurstAnswer(count),
      onBurstShot: (m) => app.frameBurstShot(m),
      onConnect: () => {
        if (connected) return;
        connected = true;
        console.log(TAG, `버전 ${VERSION}`, '(지원 사이트의 iframe을 돕는 최상위)');
      },
    })
    : null;
  // iframe은 최상위에 저장을 맡긴다 (frames.js 참고). 최상위와 연결되지 않았으면 직접 저장한다
  let frameBridge = null;
  // 다른 탭(따로 띄운 창)의 영상을 저장·스크린샷 단축키로 다룬다 (tabs.js). 최상위끼리만 주고받는다
  const otherTab = IS_TOP && HAS_LISTENER
    ? createTabLink({
      load: () => GM_getValue('videoTabs', {}),
      store: (map) => GM_setValue('videoTabs', map),
      listen: (fn) => GM_addValueChangeListener('videoTabs', (_name, _old, value) => fn(value)),
      sendCommand: (msg) => GM_setValue('tabCommand', msg),
      listenCommand: (fn) => GM_addValueChangeListener('tabCommand', (_name, _old, value) => fn(value)),
      sendShot: (msg) => GM_setValue('tabShot', msg),
      listenShot: (fn) => GM_addValueChangeListener('tabShot', (_name, _old, value) => fn(value)),
      fetchBlob,
      isRecording: () => manager.recording || !!topBridge?.recording(),
      hover: () => app?.hoverState() ?? { save: false, shot: false },
      onSave: (opts) => app.remoteSave(opts),
      onShot: (opts) => app.remoteShot(opts),
      onBurst: (m) => app.remoteBurst(m),
    })
    : null;
  const frameDownload = (data, name) => frameBridge?.sendFile(data, name) || downloadFile(data, name);
  app = createApp({
    manager,
    version: VERSION,
    loadConfig,
    saveConfig,
    copyText: (text) => GM_setClipboard(text, 'text'),
    download: IS_TOP ? downloadFile : frameDownload,
    delegate: topBridge?.delegate,
    remoteSettings: IS_TOP ? undefined : async (draft) => !!(await frameBridge?.requestSettings(draft)),
    remoteEditor: IS_TOP ? undefined : async (clip, onSaved) => !!(await frameBridge?.requestEditor(clip, onSaved)),
    remotePicker: IS_TOP ? undefined : async (shots) => !!(await frameBridge?.requestBurst(shots)),
    remoteCopy: IS_TOP ? undefined : (blob) => frameBridge?.copyViaTop(blob) ?? null,
    settingsInFrame: topBridge?.settingsIn,
    passive,
    hoveredFrame: topBridge?.hovered,
    delegateHovered: topBridge?.delegateHovered,
    burstHovered: topBridge?.burstHovered,
    shotHovered: topBridge?.shotHovered,
    shotCopied: topBridge?.shotCopied,
    otherTab,
    // 영상 위 버튼 줄 위치: 사이트(프레임의 호스트)별
    loadPositions: () => GM_getValue('overlayPositions', {}),
    savePositions: (map) => GM_setValue('overlayPositions', map),
    // 사이트별 동작 (설정 창)
    loadSiteModes,
    saveSiteModes: (modes) => GM_setValue('siteModes', normalizeSiteModes(modes)),
    loadCustomSites: () => normalizeCustomSites(GM_getValue('customSites', [])),
    // 사이트 목록을 먼저 바꿔 두고 저장한다 (곧이어 저장하는 siteModes가 새 사이트를 빼지 않게)
    saveCustomSites: (list) => {
      setCustomSites(list);
      GM_setValue('customSites', normalizeCustomSites(list));
    },
  });
  if (!IS_TOP && bus) frameBridge = createFrameBridge({ bus, manager, app });

  // Tampermonkey 메뉴에는 "설정"만 둔다. 영상 위 버튼을 숨겼거나 사이트를 껐으면 설정 창을 열 곳이 이것뿐이라
  // 지원 사이트가 아닌 페이지에서도 등록한다. 최상위만 등록한다 (iframe마다 등록하면 메뉴가 겹친다)
  if (IS_TOP && typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('설정', () => app.showSettings());

  // 다른 탭이나 같은 탭의 다른 프레임에서 설정을 바꾸면 반영한다.
  // (같은 탭의 다른 프레임에서 바꾼 경우에도 remote가 true인지 확실하지 않으므로 값을 비교한다)
  if (HAS_LISTENER) {
    GM_addValueChangeListener('config', (_name, _old, value) => {
      const next = normalizeConfig({ ...DEFAULTS, ...migrateConfig(value) }); // 예전 버전 탭이 저장한 값일 수 있다
      if (Object.keys(next).some((k) => next[k] !== app.config[k])) app.applyConfig(next);
    });
    GM_addValueChangeListener('overlayPositions', (_name, _old, value) => app.setPositions(value));
  }
}

if (IS_ADGUARD) {
  if (IS_TOP && SUPPORTED) {
    console.warn(TAG, `버전 ${VERSION}`, 'AdGuard에서는 동작하지 않음');
    toast('AfterClip은 AdGuard에서 동작하지 않습니다\nTampermonkey에 설치해 주세요', { error: true, duration: 10_000 });
  }
} else if (SUPPORTED || IS_TOP) {
  start();
}

/**
 * 설정 창(이 탭이나 다른 탭)에서 사이트별 동작이나 사용자 사이트 목록이 바뀌었다. 이 프레임의 사이트를 바로 켜거나 끈다.
 * 사용 안 함이거나 목록에 없어 아무것도 하지 않던 iframe은 켜질 때 시작한다 (최상위와 연결).
 */
function onSiteModes(value = GM_getValue('siteModes', {})) {
  const next = siteModeOf(location.hostname, normalizeSiteModes(value));
  const was = isOn(siteMode);
  siteMode = next;
  const now = isOn(next);
  if (was === now) return;
  if (!app) {
    if (now) start(false);
    return;
  }
  app.setSiteOn(now);
  if (now) console.log(TAG, `버전 ${VERSION}`, IS_TOP ? '' : `(iframe ${location.host})`);
}
// 목록에 없는 페이지도 듣는다 (사용자가 이 사이트를 추가하면 바로 켠다)
if (HAS_LISTENER && !IS_ADGUARD) {
  GM_addValueChangeListener('siteModes', (_name, _old, value) => onSiteModes(value));
  GM_addValueChangeListener('customSites', (_name, _old, value) => {
    setCustomSites(value);
    onSiteModes();
  });
}

// 개발 서버: 코드를 고치면 모듈만 바꿔 끼우지 않고 페이지를 새로 고친다.
// 녹화 중인 인코더·captureStream 트랙·Web Audio 그래프(createMediaElementSource는 요소마다 한 번만 됨)를
// 새 코드로 옮길 수 없어서다. 빌드에서는 import.meta.hot이 없어 빠진다
if (import.meta.hot) import.meta.hot.decline();
