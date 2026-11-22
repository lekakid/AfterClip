import { GM_addValueChangeListener, GM_registerMenuCommand, GM_setClipboard, GM_unregisterMenuCommand } from '$';
import { DEFAULTS, loadConfig, saveConfig } from './config.js';
import { createApp } from './app.js';
import { ReplayManager } from './manager.js';
import { runProbe } from './probe.js';
import { hotkeyLabel } from './ui/hotkey.js';
import { toast } from './ui/toast.js';

const TAG = '[ReplayRecorder]';
// 빌드 시각이 붙은 버전 (vite.config.js에서 주입). 로그로 어느 빌드가 돌고 있는지 확인한다.
const VERSION = typeof __BUILD_VERSION__ !== 'undefined' ? __BUILD_VERSION__ : 'dev';

// 지금은 최상위 프레임만 처리한다. (iframe 속 video는 6단계에서)
if (window.top === window.self) {
  console.log(TAG, `버전 ${VERSION}`);
  const manager = new ReplayManager();
  manager.init();

  const app = createApp({
    manager,
    version: VERSION,
    loadConfig,
    saveConfig,
    copyText: (text) => GM_setClipboard(text, 'text'),
    onConfigApplied: () => registerMenus(),
  });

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
      GM_registerMenuCommand('녹화 상태 보기', () => {
        const s = { version: VERSION, ...manager.status() };
        console.log(TAG, '상태', s);
        toast(
          Object.entries(s)
            .map(([k, v]) => `${k}: ${typeof v === 'object' && v ? JSON.stringify(v) : v}`)
            .join('\n'),
          { duration: 8000 },
        );
      }),
      GM_registerMenuCommand('환경 점검 (WebCodecs/MP4)', () => {
        runProbe().catch((e) => console.error(TAG, '점검 실패', e));
      }),
    ];
  }
  registerMenus();

  // 다른 탭에서 설정을 바꾸면 이 탭에도 반영한다
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener('config', (_name, _old, value, remote) => {
      if (remote) app.applyConfig({ ...DEFAULTS, ...value });
    });
  }
}
