import { GM_addValueChangeListener, GM_getValue, GM_registerMenuCommand, GM_setClipboard, GM_setValue, GM_unregisterMenuCommand } from '$';
import { DEFAULTS, loadConfig, normalizeConfig, saveConfig } from './config.js';
import { createApp } from './app.js';
import { downloadBuffer } from './exporter.js';
import { createFrameBridge, createTopBridge } from './frames.js';
import { ReplayManager } from './manager.js';
import { runProbe } from './probe.js';
import { isSupportedHost } from './sites.js';
import { hotkeyLabel } from './ui/hotkey.js';

const TAG = '[ReplayRecorder]';
// 빌드 시각이 붙은 버전 (vite.config.js에서 주입). 로그로 어느 빌드가 돌고 있는지 확인한다.
const VERSION = typeof __BUILD_VERSION__ !== 'undefined' ? __BUILD_VERSION__ : 'dev';
const IS_TOP = window.top === window.self;
// 스크립트는 모든 페이지에서 돌고, 기능은 지원 사이트(sites.js)에서만 켠다
const SUPPORTED = isSupportedHost(location.hostname);

// 프레임 사이 명령 통로 (frames.js 참고). 페이지가 읽거나 쓸 수 없는 GM 저장소를 쓴다
const bus = {
  send: (msg) => GM_setValue('frameCommand', msg),
  listen: (fn) => GM_addValueChangeListener('frameCommand', (_name, _old, value) => fn(value)),
};

/**
 * 지원 사이트: 녹화, 영상 위 버튼, 단축키, 메뉴(최상위), iframe이면 최상위와 연결.
 * 지원 사이트가 아닌 최상위(passive): 녹화하지 않는다. 지원 사이트의 iframe이 연결해 오면 그때 메뉴를 등록하고,
 *   설정 창을 띄우고 녹화본을 대신 저장한다. 단축키는 녹화 중인 iframe이 있을 때만 가로챈다.
 * 지원 사이트가 아닌 iframe: 아무것도 하지 않는다.
 */
function start() {
  const passive = !SUPPORTED;
  if (SUPPORTED) console.log(TAG, `버전 ${VERSION}`, IS_TOP ? '' : `(iframe ${location.host})`);

  const manager = new ReplayManager();
  if (!passive) manager.init();

  let menusOn = !passive;
  const topBridge = IS_TOP
    ? createTopBridge({
      bus,
      download: downloadBuffer,
      onSettings: () => app.showSettings(),
      onConnect: () => {
        if (menusOn) return;
        console.log(TAG, `버전 ${VERSION}`, '(지원 사이트의 iframe을 돕는 최상위)');
        menusOn = true;
        registerMenus();
      },
    })
    : null;
  // iframe은 최상위에 저장을 맡긴다 (frames.js 참고). 최상위와 연결되지 않았으면 직접 저장한다
  let frameBridge = null;
  const frameDownload = (buffer, name) => frameBridge?.sendFile(buffer, name) || downloadBuffer(buffer, name);
  const app = createApp({
    manager,
    version: VERSION,
    loadConfig,
    saveConfig,
    copyText: (text) => GM_setClipboard(text, 'text'),
    download: IS_TOP ? downloadBuffer : frameDownload,
    delegate: topBridge?.delegate,
    remoteSettings: IS_TOP ? undefined : async () => !!(await frameBridge?.requestSettings()),
    settingsInFrame: topBridge?.settingsIn,
    passive,
    hasRecordingFrame: topBridge?.hasRecording,
    // 영상 위 버튼 줄 위치: 사이트(프레임의 호스트)별
    loadPositions: () => GM_getValue('overlayPositions', {}),
    savePositions: (map) => GM_setValue('overlayPositions', map),
    onConfigApplied: () => IS_TOP && menusOn && registerMenus(),
  });
  if (!IS_TOP) frameBridge = createFrameBridge({ bus, manager, app });

  // 메뉴는 최상위 프레임만 등록한다 (iframe마다 등록하면 메뉴가 겹친다).
  // 메뉴 이름에 저장 길이와 단축키가 들어가므로 설정이 바뀌면 지우고 다시 등록한다 (순서 유지)
  let menuIds = [];
  function registerMenus() {
    if (typeof GM_unregisterMenuCommand === 'function') {
      for (const id of menuIds) GM_unregisterMenuCommand(id);
    } else if (menuIds.length) {
      return; // 메뉴를 지울 수 없는 환경: 처음 이름 그대로 둔다
    }
    const cfg = app.config;
    const hk = hotkeyLabel(cfg.hotkey);
    menuIds = [
      GM_registerMenuCommand(`최근 ${cfg.bufferSeconds}초 저장${hk ? ` (${hk})` : ''}`, () => app.save()),
      GM_registerMenuCommand('설정', () => app.showSettings()),
      GM_registerMenuCommand('녹화 상태 보기', () => app.showStatus()),
      GM_registerMenuCommand('환경 점검 (WebCodecs/MP4)', () => {
        runProbe().catch((e) => console.error(TAG, '점검 실패', e));
      }),
    ];
  }
  if (IS_TOP && menusOn) registerMenus();

  // 다른 탭이나 같은 탭의 다른 프레임에서 설정을 바꾸면 반영한다.
  // (같은 탭의 다른 프레임에서 바꾼 경우에도 remote가 true인지 확실하지 않으므로 값을 비교한다)
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener('config', (_name, _old, value) => {
      const next = normalizeConfig({ ...DEFAULTS, ...value });
      if (Object.keys(next).some((k) => next[k] !== app.config[k])) app.applyConfig(next);
    });
    GM_addValueChangeListener('overlayPositions', (_name, _old, value) => app.setPositions(value));
  }
}

if (SUPPORTED || IS_TOP) start();
