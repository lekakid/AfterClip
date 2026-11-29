import { closeSettings, isSettingsOpen, openSettings, settingsDraft } from '../ui/settings.js';
import { canHoldLayer, fullscreenTarget } from '../ui/layer.js';
import { toast } from '../ui/toast.js';
import { normalizeCustomSites, normalizeSiteModes } from '../prefs/sites.js';

const TAG = '[AfterClip]';

/**
 * 설정 창 띄우기: 어느 프레임에 띄울지(최상위·전체 화면 iframe·이 프레임), 저장한 설정·사이트별 동작 반영,
 * 전체 화면이 풀리면 iframe에 띄운 창을 최상위로 옮기기.
 * applyConfig 말고는 createApp(app.js)의 같은 이름 인자다.
 * @param {object} ctx
 * @param {() => object} ctx.getConfig 지금 설정
 * @param {(next: object) => boolean} ctx.applyConfig 저장한 설정을 녹화·화면에 반영한다. 녹화를 다시 시작했으면 true
 * @param {(next: object) => object} ctx.saveConfig
 * @param {() => object} ctx.loadSiteModes
 * @param {(modes: object) => void} ctx.saveSiteModes
 * @param {() => string[]} ctx.loadCustomSites
 * @param {(list: string[]) => void} ctx.saveCustomSites
 * @param {(draft?: object) => Promise<boolean>} [ctx.remoteSettings]
 * @param {(iframe: HTMLIFrameElement, draft?: object) => boolean} [ctx.settingsInFrame]
 */
export function createSettingsFlow({ getConfig, applyConfig, saveConfig, loadSiteModes, saveSiteModes, loadCustomSites, saveCustomSites, remoteSettings, settingsInFrame }) {
  // 전체 화면이라 최상위 대신 이 iframe에 띄운 창 (전체 화면이 풀리면 최상위로 옮긴다)
  let settingsMovable = false;

  /**
   * 설정 창을 연다. 창은 전체 화면 요소 안에 있어야 보이고 눌린다 (layer.js 참고).
   * - iframe에서 부르면 작은 영역 대신 최상위에 띄우게 넘긴다. 이 iframe 안이 전체 화면이면 여기서 띄운다.
   * - 최상위에서 iframe이 전체 화면이면 (iframe 안 영상 전체 화면, 페이지가 iframe을 통째로 전체 화면) 그 iframe에 넘긴다.
   * - 전체 화면 요소가 <video> 자체처럼 안에 창을 넣을 수 없는 요소면 전체 화면을 빠져나온 뒤 연다.
   * - iframe이 전체 화면이라 이 iframe에 띄운 창은, 전체 화면이 풀리면(최상위가 알림) 입력 중이던 값째 최상위로 옮긴다
   *   (settingsFullscreenExit).
   * @param {object} [opts]
   * @param {boolean} [opts.local=false] 최상위가 이 프레임에 띄우라고 보낸 요청 (다시 넘기지 않는다)
   * @param {object} [opts.draft] 다른 프레임에서 입력 중이던 값 (settings.js settingsDraft)
   */
  async function showSettings({ local = false, draft } = {}) {
    let fs = fullscreenTarget();
    if (fs instanceof HTMLIFrameElement && settingsInFrame?.(fs, draft)) return;
    if (fs && !canHoldLayer(fs)) {
      await document.exitFullscreen().catch(() => {});
      fs = null;
    }
    if (!fs && !local && (await remoteSettings?.(draft))) return;
    if (isSettingsOpen()) return openSettings({}); // 이미 떠 있는 창에 초점만
    // 전체 화면이라 최상위 대신 이 iframe에 띄우는 창
    settingsMovable = !!remoteSettings && (!!fs || local);
    const modesBefore = loadSiteModes();
    const customBefore = normalizeCustomSites(loadCustomSites());
    openSettings({
      config: getConfig(),
      siteModes: modesBefore,
      customSites: customBefore,
      draft,
      onSave: (next, siteModes, customSites) => {
        const saved = saveConfig(next);
        const restarted = applyConfig(saved);
        const custom = normalizeCustomSites(customSites);
        const customChanged = JSON.stringify(custom) !== JSON.stringify(customBefore);
        if (customChanged) saveCustomSites(custom);
        const before = normalizeSiteModes(modesBefore, customBefore);
        const after = normalizeSiteModes(siteModes, custom);
        const sitesChanged = customChanged || JSON.stringify(after) !== JSON.stringify(before);
        if (sitesChanged) saveSiteModes(after);
        console.log(TAG, '설정 저장', saved, sitesChanged ? { siteModes: after, customSites: custom } : '');
        // 켜고 끄기는 바로 반영된다 (main.js가 siteModes 변화를 듣는다). 자동으로 바꾼 사이트는 지금 녹화를 켜지 않는다
        const autoLater = Object.keys(after).some((id) => after[id] === 'auto' && before[id] !== 'auto');
        toast(`${restarted ? '설정을 저장함. 녹화를 다시 시작함' : '설정을 저장함'}${autoLater ? '\n자동 녹화는 페이지를 새로 불러온 뒤부터 시작됨' : ''}`);
      },
    });
  }

  /** (iframe) 최상위가 이 iframe의 전체 화면이 풀렸다고 알렸다. 이 iframe에 띄운 설정 창을 최상위로 옮긴다 */
  async function settingsFullscreenExit() {
    if (!settingsMovable || !isSettingsOpen()) return;
    // 이 문서의 전체 화면 해제가 최상위보다 늦게 알려질 수 있다 (다른 프로세스의 iframe)
    if (fullscreenTarget()) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 500);
        document.addEventListener('fullscreenchange', () => (clearTimeout(timer), resolve()), { once: true });
      });
      if (fullscreenTarget() || !isSettingsOpen()) return;
    }
    const draft = settingsDraft();
    settingsMovable = false;
    if (await remoteSettings(draft)) {
      closeSettings();
      console.log(TAG, '전체 화면이 풀려 설정 창을 최상위로 옮김');
    }
  }

  return { showSettings, settingsFullscreenExit };
}
