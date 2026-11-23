import { GM_addValueChangeListener, GM_registerMenuCommand, GM_setClipboard, GM_setValue, GM_unregisterMenuCommand } from '$';
import { DEFAULTS, loadConfig, normalizeConfig, saveConfig } from './config.js';
import { createApp } from './app.js';
import { downloadBuffer } from './exporter.js';
import { createFrameBridge, createTopBridge } from './frames.js';
import { ReplayManager } from './manager.js';
import { runProbe } from './probe.js';
import { hotkeyLabel } from './ui/hotkey.js';

const TAG = '[ReplayRecorder]';
// 빌드 시각이 붙은 버전 (vite.config.js에서 주입). 로그로 어느 빌드가 돌고 있는지 확인한다.
const VERSION = typeof __BUILD_VERSION__ !== 'undefined' ? __BUILD_VERSION__ : 'dev';
const IS_TOP = window.top === window.self;

// 프레임 사이 명령 통로 (frames.js 참고). 페이지가 읽거나 쓸 수 없는 GM 저장소를 쓴다
const bus = {
  send: (msg) => GM_setValue('frameCommand', msg),
  listen: (fn) => GM_addValueChangeListener('frameCommand', (_name, _old, value) => fn(value)),
};

console.log(TAG, `버전 ${VERSION}`, IS_TOP ? '' : `(iframe ${location.host})`);
const manager = new ReplayManager();
manager.init();

const topBridge = IS_TOP ? createTopBridge({ bus, download: downloadBuffer }) : null;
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
  onConfigApplied: () => IS_TOP && registerMenus(),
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
if (IS_TOP) registerMenus();

// 다른 탭이나 같은 탭의 다른 프레임에서 설정을 바꾸면 반영한다.
// (같은 탭의 다른 프레임에서 바꾼 경우에도 remote가 true인지 확실하지 않으므로 값을 비교한다)
if (typeof GM_addValueChangeListener === 'function') {
  GM_addValueChangeListener('config', (_name, _old, value) => {
    const next = normalizeConfig({ ...DEFAULTS, ...value });
    if (Object.keys(next).some((k) => next[k] !== app.config[k])) app.applyConfig(next);
  });
}
