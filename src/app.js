import { downloadFile } from './output/download.js';
import { createShots } from './app/shot.js';
import { createBursts, isBurstOpen, BURST_HOLD_MS } from './app/burst.js';
import { createSaver } from './app/save.js';
import { createSettingsFlow } from './app/settings-flow.js';
import { Overlay } from './ui/overlay.js';
import { trackPointer } from './ui/pointer.js';
import { bindHotkey, hasTextSelection } from './ui/hotkey.js';
import { isSettingsOpen } from './ui/settings.js';
import { currentEditor, isEditorOpen } from './ui/editor/editor.js';
import { toast } from './ui/toast.js';

/**
 * 사용자 기능(녹화 시작/중단, 저장, 스크린샷, 단축키, 영상 위 버튼, 설정 창)을 녹화 관리자에 잇는다.
 * GM API는 여기서 쓰지 않고 넘겨받는다 (시험 페이지에서도 그대로 쓰기 위해).
 * 최상위 전용·iframe 전용 인자는 설명 앞에 (최상위)·(iframe)으로 적었다. 없으면 그 일을 하지 않는다.
 *
 * @param {object} deps
 * @param {import('./record/manager.js').ReplayManager} deps.manager 녹화 관리자
 * @param {string} deps.version 스크립트 버전 (저장·진단 로그에 붙임)
 * @param {boolean} [deps.passive=false] 지원 사이트가 아니거나 사용 안 함인 프레임. 녹화·영상 위 버튼 없이
 *   iframe만 돕는다 (최상위). 사이트별 동작이 바뀌면 setSiteOn()으로 바꾼다
 *
 * @param {() => object} deps.loadConfig 설정 읽기
 * @param {(next: object) => object} deps.saveConfig 설정 저장. 보정한 설정을 돌려준다
 * @param {(cfg: object) => void} [deps.onConfigApplied] 새 설정을 반영한 뒤 부른다
 * @param {() => object} [deps.loadPositions] 사이트(호스트)별 영상 위 버튼 줄 위치 `{ [host]: { x, y } }`.
 *   세로 영상의 세로 줄 위치는 `"<host> (세로)"` 키
 *   없으면 이 페이지에서만 기억
 * @param {(map: object) => void} [deps.savePositions]
 * @param {() => object} [deps.loadSiteModes] 사이트별 동작 `{ [id]: 'off' | 'manual' | 'auto' }` (sites.js).
 *   켜고 끄기는 바로 반영(setSiteOn), 자동 녹화는 페이지를 새로 불러올 때 시작
 * @param {(modes: object) => void} [deps.saveSiteModes]
 * @param {() => string[]} [deps.loadCustomSites] 사용자가 추가한 사이트 (호스트 패턴 목록, sites.js)
 * @param {(list: string[]) => void} [deps.saveCustomSites] saveSiteModes보다 먼저 부른다
 *
 * @param {(data: Blob | ArrayBuffer, name: string) => void} [deps.download] 파일 내려받기 (기본 downloadFile)
 * @param {(text: string) => void} deps.copyText 글자를 클립보드에 (진단 로그 복사)
 * @param {(result: object) => void} [deps.onSaved] 저장 결과 (시험 페이지. 디버그 빌드에서만 부른다)
 *
 * @param {(kind: 'save') => boolean} [deps.delegate] 이 프레임에 녹화 중인 영상이 없을 때 iframe에 일을 넘긴다.
 *   넘겼으면 true
 * @param {(kind: 'save' | 'toggle' | 'shot') => boolean} [deps.hoveredFrame] (최상위) 마우스가 iframe의 녹화 대상
 *   영상 위인지. 'save'는 그 iframe이 녹화 중일 때만 (녹화 저장 단축키는 녹화 중일 때만 동작)
 * @param {(kind: 'save' | 'toggle', opts?: { edit?: boolean }) => boolean} [deps.delegateHovered] (최상위) 마우스 아래 iframe에
 *   일을 넘긴다. 'save'에 edit이면 그 iframe이 편집 창을 연다
 * @param {(opts?: { compressed?: boolean }) => (Promise<{ buffer: ArrayBuffer, width: number, height: number, pos: number | null, host: string, title: string }> & { frameId: string }) | null} [deps.shotHovered]
 *   (최상위) 마우스 아래 iframe 영상의 PNG를 받는다. 그런 iframe이 없으면 null
 * @param {(frameId: string) => boolean} [deps.shotCopied] (최상위) 그 iframe에 복사했다고 알려 iframe 영상 구석에
 *   알림을 띄우게 한다. 못 알렸으면 false
 * @param {(blob: Blob | Promise<Blob>) => Promise<void> | null} [deps.remoteCopy] (iframe) 권한 정책에 막혀 클립보드에
 *   쓸 수 없을 때 최상위가 대신 넣게 한다. 연결되지 않았으면 null
 * @param {(clip: object, onSaved: (saved: { info: object, snapshot: object | null, mp4?: object }) => void) => Promise<boolean>} [deps.remoteEditor]
 *   (iframe) 편집 창을 최상위에 띄워 달라고 하고 녹화의 사본을 보낸다. 구간 저장은 최상위가 하고 onSaved로 알린다.
 *   최상위가 맡았으면 true, 아니면 이 프레임에 띄운다
 * @param {(draft?: object) => Promise<boolean>} [deps.remoteSettings] (iframe) 설정 창을 최상위에 띄워 달라고 한다
 *   (draft: 입력 중이던 값). 넘겼으면 true, 못 넘겼으면 이 프레임에 띄운다
 * @param {(iframe: HTMLIFrameElement, draft?: object) => boolean} [deps.settingsInFrame] (최상위) 전체 화면인 iframe에
 *   설정 창을 띄우라고 한다. 그 iframe에 스크립트가 있어 넘겼으면 true
 *
 * @param {ReturnType<typeof import('./link/tabs.js').createTabLink>} [deps.otherTab] (최상위) 마우스가 다른 탭
 *   (따로 띄운 창)의 영상 위면 그 탭에 저장·스크린샷을 넘긴다 (tabs.js)
 */
export function createApp({
  manager, version, passive = false,
  loadConfig, saveConfig, onConfigApplied,
  loadPositions = () => ({}), savePositions = () => {},
  loadSiteModes = () => ({}), saveSiteModes = () => {},
  loadCustomSites = () => [], saveCustomSites = () => {},
  download = downloadFile, copyText, onSaved,
  delegate, hoveredFrame, delegateHovered, burstHovered, remotePicker, shotHovered, shotCopied, remoteCopy, remoteEditor, remoteSettings, settingsInFrame,
  otherTab,
}) {
  let config = loadConfig();
  const getConfig = () => config;
  let positions = loadPositions();
  // 버튼 줄 위치 키: 호스트. 같은 호스트라도 다른 페이지에 끼워 넣은 iframe(YouTube embed 등)은 따로 기억한다.
  // 세로 영상의 세로 줄 위치는 뒤에 " (세로)"를 붙인 키로 따로 기억한다
  const hostKey = window.top === window ? location.hostname : `${location.hostname} (iframe)`;
  const positionKey = (vertical) => (vertical ? `${hostKey} (세로)` : hostKey);

  // 녹화를 켠 영상을 녹화할 수 없으면 한 번 알린다 (영상 위 버튼에도 "녹화 불가"로 표시됨)
  manager.onUnavailable = (_video, reason) => toast(`이 영상은 녹화할 수 없음\n${reason}`, { error: true, duration: 8000 });
  // 유료·멤버 전용으로 바뀌면 띄워 둔 편집 창(그 영상의 녹화)도 닫는다
  manager.onPremium = () => {
    if (isEditorOpen()) currentEditor().close();
  };

  const overlay = new Overlay({
    getTarget: () => manager.target,
    getBrief: () => manager.brief(),
    getConfig,
    onToggle: (video, opts) => toggle(video, opts),
    onClearHeld: () => clearHeld(),
    onSave: (opts) => save(opts),
    onScreenshot: (video, opts) => screenshot(video, opts),
    onBurst: (video, opts) => {
      if (!config.burstEnabled) return null; // 연사를 껐으면 뗄 때 보통 클릭
      if (!config.burstWhileRecording && manager.recording && video === manager.target) {
        toast(BURST_OFF);
        return null; // 버튼은 보통 클릭으로 처리된다
      }
      return bursts.start(video, opts);
    },
    onSettings: () => showSettings(),
    isBlocked: () => isSettingsOpen() || isEditorOpen() || isBurstOpen(),
    // 사이트별 위치. 저장할 때 새로 읽어 다른 사이트의 위치(다른 탭에서 바꾼 것)를 덮어쓰지 않는다
    getPosition: (vertical) => positions[positionKey(vertical)] ?? null,
    setPosition: (pos, vertical) => {
      positions = { ...loadPositions() };
      if (pos) positions[positionKey(vertical)] = pos;
      else delete positions[positionKey(vertical)];
      savePositions(positions);
    },
  });
  // 숨김 설정이어도 Shift를 누르면 뜬다 (Tampermonkey 메뉴가 없는 환경에서도 설정 창을 열 수 있게)
  overlay.setRevealOnly(!config.showOverlay);
  overlay.setGripHidden(!config.showGrip);
  overlay.setEnabled(!passive);
  const { screenshot, hotkeyShot, grabForFile, frameShot, capturePng, copiedByOther, copiedByOtherText } = createShots({ manager, getConfig, overlay, download, remoteCopy });
  const bursts = createBursts({ manager, getConfig, download, remotePicker });
  const saver = createSaver({ manager, version, getConfig, overlay, download, copyText, onSaved, delegate, remoteEditor });
  const { save, frameEditorAnswer, openFrameEditor } = saver;
  const { showSettings, settingsFullscreenExit } = createSettingsFlow({ getConfig, applyConfig, saveConfig, loadSiteModes, saveSiteModes, loadCustomSites, saveCustomSites, remoteSettings, settingsInFrame });
  const pointer = trackPointer(() => (passive ? null : manager.target), () => !passive);
  // 단축키는 설정 창 순서대로: 녹화 시작/중단 · 녹화 저장 · 편집 창 · 스크린샷 파일로 저장 · 클립보드 복사.
  // 녹화 시작/중단: 마우스 아래 영상 (iframe 영상이면 그 iframe에 넘긴다)
  bindHotkey(
    () => (!isEditorOpen() && (pointer.videoUnder() || hoveredFrame?.('toggle')) ? config.recordHotkey : ''),
    () => {
      const v = pointer.videoUnder();
      if (v) toggle(v);
      else delegateHovered?.('toggle');
    },
  );
  // 녹화 저장(바로 저장)·편집 창: 마우스가 녹화 중인 이 프레임의 영상 위면 여기서, 녹화 중인 iframe 영상 위면 그 iframe에 넘긴다.
  // 녹화 중이 아니면 가로채지 않는다 (중단하고 남긴 녹화는 버튼으로만 저장).
  // 이 프레임에 편집 창이 떠 있으면 둘 다 고른 구간을 저장한다. 그동안 다른 단축키는 쉰다
  // 그 밖에 마우스가 다른 탭(따로 띄운 창)의 녹화 중인 영상 위면 그 탭에 넘긴다 (tabs.js)
  const saveHere = () => pointer.onTarget() && manager.recording;
  const saveKey = (hotkey, edit) => bindHotkey(
    () => (isEditorOpen() || saveHere() || hoveredFrame?.('save') || otherTab?.hasOther('save') ? hotkey() : ''),
    () => {
      if (isEditorOpen()) currentEditor().save();
      else if (saveHere()) save({ edit });
      else if (hoveredFrame?.('save')) delegateHovered('save', { edit });
      else {
        const host = otherTab?.saveOther({ edit });
        if (host != null) toast(`${edit ? '다른 창의 녹화를 편집 창으로 엶' : '다른 창의 녹화를 저장함'}
${host}`);
      }
    },
  );
  saveKey(() => config.hotkey, false);
  saveKey(() => config.editHotkey, true);
  // 스크린샷: 파일로 저장·클립보드 복사. 클립보드는 글자를 선택해 두었으면 원래 복사.
  // 마우스가 iframe 영상 위면 그 iframe의, 다른 탭(따로 띄운 창)의 영상 위면 그 탭의 이미지를 받아 여기서 넣거나 내려받는다
  // 파일 저장 키를 이 프레임 영상 위에서 길게 누르면 연사 (짧게 떼면 누른 순간의 프레임을 파일로)
  let keyHold = null;
  const remoteBursts = new Map(); // 다른 탭이 시킨 연사 n → { stop }
  // 녹화 중인 영상은 설정(burstWhileRecording)을 켜야 연사한다. 마우스 아래 영상이 녹화 중인지:
  // 이 프레임 영상이면 녹화 중인지, iframe·다른 탭 영상이면 녹화 중인 영상 위라고 알려 왔는지(save)
  const burstBlocked = () => !config.burstWhileRecording
    && (pointer.onTarget() ? manager.recording : hoveredFrame?.('shot') ? !!hoveredFrame('save') : !!otherTab?.hasOther('save'));
  const BURST_OFF = '녹화 중에는 연사하지 않음 (설정 → 스크린샷 "녹화 중 연사"로 켤 수 있음)';
  const shotKey = (hotkey, file, opts) => bindHotkey(
    () => (!isEditorOpen() && !isBurstOpen() && (pointer.onTarget() || hoveredFrame?.('shot') || otherTab?.hasOther('shot')) ? hotkey() : ''),
    () => {
      // 연사를 껐으면 파일 저장 키도 누르자마자 한 장 (아래 마지막 분기들)
      const burst = file && config.burstEnabled;
      if (burst && burstBlocked()) {
        // 녹화 중: 연사하지 않고 바로 한 장 (길게 누르고 있으면 알림)
        const timer = setTimeout(() => toast(BURST_OFF), BURST_HOLD_MS);
        keyHold = { release: () => clearTimeout(timer) };
        if (pointer.onTarget()) hotkeyShot({ file });
        else frameShot(() => (hoveredFrame?.('shot') ? shotHovered?.({ compressed: true }) : otherTab?.shotOther({ compressed: true })), null, { file });
      } else if (burst && pointer.onTarget() && !bursts.active) {
        keyHold = bursts.holdKey(manager.target, grabForFile(manager.target), {
          onCount: (n) => overlay.burstLook(n),
          onEnd: () => overlay.burstLook(null),
        });
      } else if (burst && !pointer.onTarget() && hoveredFrame?.('shot') && burstHovered) {
        // iframe 영상: 길게 누르면 그 iframe이 연사하고 고르는 창도 그 iframe에 뜬다
        keyHold = bursts.holdRemote(
          () => burstHovered(),
          () => frameShot(() => (hoveredFrame?.('shot') ? shotHovered?.({ compressed: true }) : null), null, { file: true }),
        );
      } else if (burst && !pointer.onTarget() && !hoveredFrame?.('shot') && otherTab?.hasOther('shot')) {
        // 다른 탭(따로 띄운 창) 영상: 길게 누르면 그 탭이 연사하고 고르는 창도 그 탭에 뜬다
        keyHold = bursts.holdRemote(
          () => otherTab.burstOther(),
          () => frameShot(() => otherTab?.shotOther({ compressed: true }), null, { file: true }),
        );
      } else if (pointer.onTarget()) hotkeyShot({ file });
      else if (file) frameShot(() => (hoveredFrame?.('shot') ? shotHovered?.({ compressed: true }) : otherTab?.shotOther({ compressed: true })), null, { file });
      else if (hoveredFrame?.('shot')) frameShot(() => shotHovered?.(), (p) => shotCopied?.(p.frameId));
      else frameShot(() => otherTab?.shotOther(), (p) => (otherTab.shotCopied(p), true));
    },
    opts,
  );
  shotKey(() => config.screenshotFileHotkey, true, {
    onRelease: () => {
      keyHold?.release();
      keyHold = null;
    },
  });
  shotKey(() => config.screenshotHotkey, false, { passIf: hasTextSelection });

  /**
   * 녹화를 켜거나 끈다. 끄면 녹화한 것을 남겨 저장할 수 있게 한다 (저장하거나 다시 켜면 비워짐).
   * @param {HTMLVideoElement} [video] 켤 때 녹화할 영상. 없으면 지금 대상
   * @param {object} [opts]
   * @param {boolean} [opts.discard=false] 끌 때 녹화를 남기지 않고 비운다 (시작/중단 버튼 오른쪽 클릭)
   */
  function toggle(video = manager.target, { discard = false } = {}) {
    if (passive) return;
    if (manager.armed) {
      const kept = manager.disarm({ discard });
      toast(discard ? '녹화를 중단하고 비움' : kept ? '녹화를 중단함\n남은 녹화는 저장 버튼으로 저장할 수 있음' : '녹화를 중단함');
    } else if (manager.arm(video ?? undefined)) {
      toast('녹화를 시작함');
    } else {
      toast(`이 영상은 녹화할 수 없음\n${manager.unavailableReason ?? ''}`, { error: true });
    }
  }

  /** 중단하고 남긴 녹화를 비운다 (녹화가 꺼진 시작/중단 버튼 오른쪽 클릭). 저장 중이면 비우지 않는다 */
  function clearHeld() {
    if (passive || saver.saving) return;
    if (manager.clearHeld()) toast('남은 녹화를 비움');
  }

  /**
   * 새 설정을 녹화·화면에 반영한다 (다른 탭에서 바꾼 설정도 이걸로 받는다).
   * @param {object} next 보정한 설정
   * @returns {boolean} 녹화를 다시 시작했는지
   */
  function applyConfig(next) {
    const prev = config;
    config = next;
    overlay.setRevealOnly(!next.showOverlay);
    overlay.setGripHidden(!next.showGrip);
    const restarted = manager.applyConfig(prev, next);
    onConfigApplied?.(next);
    return restarted;
  }

  return {
    save,
    /** 편집 창을 연다 (시험·외부 호출용, 저장 버튼과 같음) */
    edit: (opts = {}) => save({ ...opts, edit: true }),
    /** 열린 편집 창 조작 (시험용). 없으면 null */
    get editor() {
      return currentEditor();
    },
    toggle,
    /**
     * 마우스가 녹화 중인 영상(save)·녹화 대상 영상(shot) 위인지 (이 프레임이나 iframe). 다른 탭에 알린다 (tabs.js).
     * @returns {{ save: boolean, shot: boolean }} 편집 창·연사 고르는 창이 떠 있으면 둘 다 false
     */
    hoverState() {
      if (isEditorOpen() || isBurstOpen()) return { save: false, shot: false };
      return { save: saveHere() || !!hoveredFrame?.('save'), shot: pointer.onTarget() || !!hoveredFrame?.('shot') };
    },
    /**
     * 다른 탭에서 스크린샷 단축키를 눌렀다: 마우스 아래 영상의 PNG와 복사됐을 때 알림.
     * @param {object} [opts]
     * @param {boolean} [opts.compressed=true] 압축한 PNG. GM 저장소에 base64로 실어 보낼 때(Firefox)는 true
     *   (압축 없으면 4K 약 33MB), blob URL로 넘길 때(Chrome)는 false (페이지가 바빠도 압축을 기다리지 않게. tabs.js)
     * @returns {{ png: Promise<{ buffer: ArrayBuffer, width: number, height: number, pos: number | null, host: string, title: string }>, copied: () => void } | null}
     *   영상이 없거나 편집 창이 떠 있으면 null
     */
    remoteShot({ compressed = true } = {}) {
      if (isEditorOpen()) return null;
      if (pointer.onTarget()) return { png: capturePng({ compressed }), copied: copiedByOther };
      const pending = shotHovered?.({ compressed });
      if (!pending) return null;
      return { png: pending, copied: () => shotCopied?.(pending.frameId) || toast(copiedByOtherText()) };
    },
    /**
     * 다른 탭에서 녹화 저장·편집 창 단축키를 눌렀다: 마우스 아래 녹화 중인 영상을 저장하거나 편집 창을 연다.
     * @param {{ edit?: boolean }} [opts]
     */
    remoteSave({ edit = false } = {}) {
      if (isEditorOpen()) return;
      if (saveHere()) save({ edit });
      else delegateHovered?.('save', { edit });
    },
    /**
     * 다른 탭이나 (iframe이면) 최상위에서 파일 저장 키를 길게 눌렀다: 마우스 아래 이 프레임 영상을 연사한다
     * (셔터음은 키를 받은 쪽이 냄). 마우스가 이 프레임의 iframe 영상 위면 그 iframe에 넘긴다. stop은 키를 뗐을 때
     * @param {{ action: 'start' | 'stop', n: string }} m
     */
    remoteBurst({ action, n }) {
      if (action === 'stop') {
        remoteBursts.get(n)?.stop();
        remoteBursts.delete(n);
        return;
      }
      if (!config.burstEnabled) return console.log('[AfterClip]', '연사를 시작하지 않음 (설정에서 꺼 둠)');
      if (isEditorOpen() || isBurstOpen() || bursts.active) return console.log('[AfterClip]', '연사를 시작하지 않음 (편집 창·고르는 창이 떠 있거나 찍는 중)');
      if (!config.burstWhileRecording && pointer.onTarget() && manager.recording) return console.log('[AfterClip]', '연사를 시작하지 않음 (녹화 중)');
      if (!pointer.onTarget()) {
        const fb = hoveredFrame?.('shot') ? burstHovered?.() : null;
        if (fb) remoteBursts.set(n, fb);
        else console.log('[AfterClip]', '연사를 시작하지 않음 (마우스가 영상 위가 아님)');
        return;
      }
      const b = bursts.start(manager.target, {
        silent: true,
        onCount: (c) => overlay.burstLook(c),
        onEnd: () => {
          overlay.burstLook(null);
          remoteBursts.delete(n);
        },
      });
      if (b) remoteBursts.set(n, b);
    },
    frameEditorAnswer,
    openFrameEditor,
    /** (최상위) iframe이 연사 고르는 창을 띄워 달라고 할 때 띄울 수 있는지 (frames.js canBurst) */
    frameBurstAnswer: (count) => bursts.frameAnswer(count),
    /** (최상위) iframe이 보낸 연사 사진 한 장을 고르는 창에 채운다 (frameBurstAnswer가 빈 칸으로 띄워 둠). 저장·복사는 여기서 */
    frameBurstShot: (m) => bursts.framePut(m),
    /** 마우스가 녹화 대상 영상 위에 있는지와 그 변화 (iframe이 최상위에 알린다) */
    pointerOnTarget: () => pointer.onTarget(),
    onPointerTargetChange: (fn) => pointer.onChange(fn),
    screenshot,
    capturePng,
    /** (iframe) 최상위가 이 프레임 영상의 스크린샷을 클립보드에 넣었다 */
    shotCopied: copiedByOther,
    showSettings,
    settingsFullscreenExit,
    applyConfig,
    /**
     * 사이트별 동작이 바뀌어 이 프레임의 사이트를 켜거나 끈다.
     * @param {boolean} on 끄면 녹화·버퍼를 비우고 영상 위 버튼·단축키를 쉰다 (최상위는 iframe만 돕는 상태가 됨).
     *   켜면 녹화 대기로 시작한다 (자동 사이트도 새로고침 전까지는 대기)
     */
    setSiteOn(on) {
      if (on === !passive) return;
      passive = !on;
      manager.setEnabled(on);
      overlay.setEnabled(on);
    },
    get siteOn() {
      return !passive;
    },
    /**
     * 다른 탭에서 바꾼 버튼 위치를 받는다.
     * @param {object | null} map 사이트(호스트)별 위치 `{ [host]: { x, y } }`
     */
    setPositions(map) {
      positions = map ?? {};
    },
    get config() {
      return config;
    },
  };
}

