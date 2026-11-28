import { captureFrame, downloadFile, makeFileName } from './exporter.js';
import { failureReason } from './manager.js';
import { inspectMp4 } from './diagnose.js';
import { Overlay } from './ui/overlay.js';
import { bindHotkey, hasTextSelection } from './ui/hotkey.js';
import { closeSettings, isSettingsOpen, openSettings, settingsDraft } from './ui/settings.js';
import { currentEditor, isEditorOpen, openEditor } from './ui/editor.js';
import { canHoldLayer, fullscreenTarget } from './ui/layer.js';
import { toast } from './ui/toast.js';
import { normalizeCustomSites, normalizeSiteModes } from './sites.js';
import { primeShutter } from './ui/shutter.js';

const TAG = '[AfterClip]';

/** 이 문서가 권한 정책상 클립보드에 쓸 수 있는지. 알 수 없으면(Firefox) true */
function clipboardAllowed() {
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  try {
    return typeof policy?.allowsFeature === 'function' ? policy.allowsFeature('clipboard-write') : true;
  } catch {
    return true;
  }
}

/**
 * 사용자 기능(녹화 시작/중단, 저장, 스크린샷, 단축키, 영상 위 버튼, 설정 창)을 녹화 관리자에 잇는다.
 * GM API는 여기서 쓰지 않고 넘겨받는다 (시험 페이지에서도 그대로 쓰기 위해).
 *
 * @param {{ manager: import('./manager.js').ReplayManager, version: string,
 *           loadConfig: () => object, saveConfig: (next: object) => object,
 *           copyText: (text: string) => void, download?: (data: Blob | ArrayBuffer, name: string) => void,
 *           onConfigApplied?: (cfg: object) => void, onSaved?: (result: object) => void,
 *           delegate?: (kind: 'save') => boolean, remoteSettings?: (draft?: object) => Promise<boolean>,
 *           settingsInFrame?: (iframe: HTMLIFrameElement, draft?: object) => boolean, passive?: boolean,
 *           hoveredFrame?: (kind: 'save' | 'toggle' | 'shot') => boolean, delegateHovered?: (kind: 'save' | 'toggle') => boolean,
           shotHovered?: () => (Promise<{ buffer: ArrayBuffer, width: number, height: number }> & { frameId: string }) | null,
           shotCopied?: (frameId: string) => boolean,
           remoteEditor?: (clip: object, onSaved: (saved: { info: object, snapshot: object | null, mp4?: object }) => void) => Promise<boolean>,
           remoteCopy?: (blob: Blob | Promise<Blob>) => Promise<void> | null,
           otherTab?: ReturnType<typeof import('./tabs.js').createTabLink>,
 *           loadPositions?: () => object, savePositions?: (map: object) => void,
 *           loadSiteModes?: () => object, saveSiteModes?: (modes: object) => void,
 *           loadCustomSites?: () => string[], saveCustomSites?: (list: string[]) => void }} deps
 *   delegate: 이 프레임에 녹화 중인 영상이 없을 때 다른 프레임(iframe)에 일을 넘긴다. 넘겼으면 true
 *   remoteSettings: (iframe) 설정 창을 최상위 프레임에 띄워 달라고 한다 (draft: 입력 중이던 값). 넘겼으면 true, 못 넘겼으면 이 프레임에 띄운다
 *   settingsInFrame: (최상위) 전체 화면인 iframe에 설정 창을 띄우라고 한다. 그 iframe에 스크립트가 있어 넘겼으면 true
 *   passive: 지원 사이트가 아니거나 사용 안 함인 프레임 (최상위는 녹화하지 않고 iframe만 돕는다). 영상 위 버튼을 띄우지 않는다.
 *     사이트별 동작이 바뀌면 setSiteOn()으로 바꾼다
 *   hoveredFrame/delegateHovered: (최상위) 마우스가 iframe의 녹화 대상 영상 위에 있는지, 그 iframe에 일을 넘긴다.
 *     'save'는 그 iframe이 녹화 중일 때만 (녹화 저장 단축키는 녹화 중일 때만 동작)
 *     단축키는 마우스가 녹화 대상 영상(이 프레임의 것이나 iframe의 것) 위에 있을 때만 가로챈다 (그 밖에는 브라우저의 Ctrl+S 그대로)
 *   shotHovered: (최상위) 마우스 아래 iframe 영상의 PNG를 받는다. 그런 iframe이 없으면 null
 *   shotCopied: (최상위) 그 iframe에 복사했다고 알려 iframe 영상 구석에 알림을 띄우게 한다. 못 알렸으면 false
 *   remoteEditor: (iframe) 편집 창을 최상위에 띄워 달라고 하고 녹화의 사본을 보낸다. 구간 저장은 최상위가 하고 onSaved로 알린다.
 *     최상위가 맡았으면 true, 아니면 이 프레임에 띄운다
 *   remoteCopy: (iframe) 권한 정책에 막혀 클립보드에 쓸 수 없을 때 최상위가 대신 넣게 한다. 연결되지 않았으면 null
 *   otherTab: (최상위) 마우스가 다른 탭(따로 띄운 창)의 영상 위면 그 탭에 저장·스크린샷을 넘긴다 (tabs.js)
 *   loadPositions/savePositions: 사이트(호스트)별 영상 위 버튼 줄 위치 { [host]: { x, y } }. 없으면 이 페이지에서만 기억
 *   loadSiteModes/saveSiteModes: 사이트별 동작 { [id]: 'off' | 'manual' | 'auto' } (sites.js). 켜고 끄기는 바로 반영(setSiteOn), 자동 녹화는 페이지를 새로 불러올 때 시작
 *   loadCustomSites/saveCustomSites: 사용자가 추가한 사이트 (호스트 패턴 목록, sites.js). saveCustomSites는 siteModes보다 먼저 부른다
 */
export function createApp({ manager, version, loadConfig, saveConfig, copyText, download = downloadFile, onConfigApplied, onSaved, delegate, remoteSettings, settingsInFrame, passive = false, hoveredFrame, delegateHovered, shotHovered, shotCopied, remoteEditor, remoteCopy, otherTab,
  loadPositions = () => ({}), savePositions = () => {}, loadSiteModes = () => ({}), saveSiteModes = () => {},
  loadCustomSites = () => [], saveCustomSites = () => {} }) {
  let config = loadConfig();
  let saving = false;
  let positions = loadPositions();

  // 녹화를 켠 영상을 녹화할 수 없으면 한 번 알린다 (영상 위 버튼에도 "녹화 불가"로 표시됨)
  manager.onUnavailable = (_video, reason) => toast(`이 영상은 녹화할 수 없음\n${reason}`, { error: true, duration: 8000 });

  const overlay = new Overlay({
    getTarget: () => manager.target,
    getBrief: () => manager.brief(),
    getConfig: () => config,
    onToggle: (video, opts) => toggle(video, opts),
    onClearHeld: () => clearHeld(),
    onSave: (opts) => save(opts),
    onScreenshot: (video, opts) => screenshot(video, opts),
    onSettings: () => showSettings(),
    isBlocked: () => isSettingsOpen() || isEditorOpen(),
    // 사이트별 위치. 저장할 때 새로 읽어 다른 사이트의 위치(다른 탭에서 바꾼 것)를 덮어쓰지 않는다
    getPosition: () => positions[location.hostname] ?? null,
    setPosition: (pos) => {
      positions = { ...loadPositions() };
      if (pos) positions[location.hostname] = pos;
      else delete positions[location.hostname];
      savePositions(positions);
    },
  });
  // 숨김 설정이어도 Shift를 누르면 뜬다 (Tampermonkey 메뉴가 없는 환경에서도 설정 창을 열 수 있게)
  overlay.setRevealOnly(!config.showOverlay);
  overlay.setEnabled(!passive);
  const pointer = trackPointer(() => (passive ? null : manager.target), () => !passive);
  // 녹화 저장: 마우스가 녹화 중인 이 프레임의 영상 위면 여기서 저장하고, 녹화 중인 iframe 영상 위면 그 iframe에 넘긴다.
  // 녹화 중이 아니면 가로채지 않는다 (중단하고 남긴 녹화는 버튼으로만 저장). 바로 저장할지 편집 창을 열지는 설정 saveHotkeyAction.
  // 이 프레임에 편집 창이 떠 있으면 고른 구간을 저장한다. 그동안 다른 단축키는 쉰다
  // 그 밖에 마우스가 다른 탭(따로 띄운 창)의 녹화 중인 영상 위면 그 탭에 넘긴다 (tabs.js)
  const saveHere = () => pointer.onTarget() && manager.recording;
  bindHotkey(
    () => (isEditorOpen() || saveHere() || hoveredFrame?.('save') || otherTab?.hasOther('save') ? config.hotkey : ''),
    () => {
      if (isEditorOpen()) currentEditor().save();
      else if (saveHere()) save();
      else if (hoveredFrame?.('save')) delegateHovered('save');
      else {
        const host = otherTab?.saveOther();
        if (host != null) toast(`다른 창의 녹화를 저장함
${host}`);
      }
    },
  );
  // 녹화 시작/중단: 마우스 아래 영상 (iframe 영상이면 그 iframe에 넘긴다)
  bindHotkey(
    () => (!isEditorOpen() && (pointer.videoUnder() || hoveredFrame?.('toggle')) ? config.recordHotkey : ''),
    () => {
      const v = pointer.videoUnder();
      if (v) toggle(v);
      else delegateHovered?.('toggle');
    },
  );
  // 스크린샷 단축키는 항상 클립보드에 넣는다. 글자를 선택해 두었으면 원래 복사.
  // 마우스가 iframe 영상 위면 그 iframe의, 다른 탭(따로 띄운 창)의 영상 위면 그 탭의 이미지를 받아 여기서 넣는다
  bindHotkey(
    () => (!isEditorOpen() && (pointer.onTarget() || hoveredFrame?.('shot') || otherTab?.hasOther('shot')) ? config.screenshotHotkey : ''),
    () => {
      if (pointer.onTarget()) hotkeyShot();
      else if (hoveredFrame?.('shot')) frameShot(() => shotHovered?.(), (p) => shotCopied?.(p.frameId));
      else frameShot(() => otherTab?.shotOther(), (p) => (otherTab.shotCopied(p), true));
    },
    { passIf: hasTextSelection },
  );

  /** 단축키 스크린샷 (이 프레임의 영상) */
  async function hotkeyShot() {
    shotFeedback(await screenshot(manager.target, { clipboard: true }));
  }

  /**
   * 단축키 스크린샷 결과: 버튼 줄이 보이면 버튼 모양으로, 아니면 영상 구석(버튼 줄 자리 옆)에 짧게.
   * 실패·파일로 대신 저장한 경우는 이미 알림이 떴다.
   * @param {'clipboard' | 'file' | false} result
   */
  function shotFeedback(result) {
    if (overlay.flashShot(result !== false) || result !== 'clipboard') return;
    if (!overlay.notice(SHOT_COPIED)) toast(SHOT_COPIED);
  }

  /**
   * (최상위) 마우스 아래 iframe 영상(이나 다른 탭의 영상)의 스크린샷을 이 프레임에서 클립보드에 넣는다.
   * 키를 받은 것은 이 프레임이라 그쪽에는 초점도 사용자 활성화도 없어 클립보드에 쓰지 못한다.
   * 그래서 여기서 바로 클립보드 쓰기를 시작하고(ClipboardItem에 Promise), 이미지는 그쪽에서 받아 채운다.
   * @param {() => (Promise<{ buffer: ArrayBuffer, width: number, height: number }> & object) | null | undefined} request 이미지 요청
   * @param {(pending: object) => boolean} notify 복사했다고 그쪽에 알린다 (그쪽 영상 구석에 알림). 못 알렸으면 false
   */
  async function frameShot(request, notify) {
    let pending = null;
    const result = await shoot(() => {
      pending = request();
      if (!pending) throw new Error('영상이 없음');
      const shot = {
        width: 0,
        height: 0,
        blob: pending.then(({ buffer, width, height }) => {
          Object.assign(shot, { width, height });
          return new Blob([buffer], { type: 'image/png' });
        }),
      };
      return shot;
    }, { clipboard: true });
    // 결과는 그 iframe이 자기 영상 구석에 띄운다
    if (result === 'clipboard' && !notify(pending)) toast(SHOT_COPIED);
  }

  /**
   * 녹화를 켜거나 끈다. 끄면 녹화한 것을 남겨 저장할 수 있게 한다 (저장하거나 다시 켜면 비워짐).
   * @param {HTMLVideoElement} [video] 켤 때 녹화할 영상. 없으면 지금 대상
   * @param {{ discard?: boolean }} [opts] discard: 끌 때 녹화를 남기지 않고 비운다 (시작/중단 버튼 오른쪽 클릭)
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
    if (passive || saving) return;
    if (manager.clearHeld()) toast('남은 녹화를 비움');
  }

  /**
   * 녹화를 저장한다: 바로 저장(최근 저장 길이만큼)하거나 편집 창을 열어 고른 구간을 저장한다.
   * @param {{ title?: string, edit?: boolean }} [opts]
   *   title: 파일 이름에 쓸 제목 (iframe에서는 최상위 페이지 제목을 받는다)
   *   edit: 편집 창을 열지. 없으면 단축키 설정(saveHotkeyAction)을 따른다 (단축키·최상위가 넘긴 저장)
   */
  async function save({ title, edit = config.saveHotkeyAction === 'edit' } = {}) {
    if (isEditorOpen()) return currentEditor().focus();
    if (saving) return;
    if (!manager.canSave && delegate?.('save')) return; // 녹화 중인 iframe이 없으면 아래에서 이유를 알린다
    saving = true;
    overlay.setSaving(true, edit ? '준비 중…' : undefined);
    try {
      if (edit) {
        await openClipEditor(title);
        return;
      }
      await finishSave(await manager.exportMp4(), title);
    } catch (e) {
      console.error(TAG, '저장 실패', e);
      toast(`저장 실패: ${e.message}`, { error: true });
    } finally {
      saving = false;
      overlay.setSaving(false);
    }
  }

  /**
   * 녹화 전체를 잡아 편집 창을 연다 (녹화는 계속된다). iframe이면 최상위에 사본을 보내 띄우고, 구간 저장도
   * 최상위가 한다. 최상위가 맡지 못하면(연결 안 됨, iframe이 전체 화면) 이 프레임에 띄우고 이 프레임이 저장한다.
   */
  async function openClipEditor(title) {
    const clip = await manager.captureClip();
    // iframe: 최상위에 띄운다 (frames.js). 이 iframe 안이 전체 화면이면 최상위 창은 보이지 않으므로 여기에 띄운다.
    // 최상위가 맡으면 clip을 놓는다: 저장 알림 함수(savedByTop)는 clip을 참조하지 않으므로 잡아 둔 패킷이 풀린다
    if (remoteEditor && !fullscreenTarget()) {
      const summary = clipSummary(clip);
      if (await remoteEditor(clip, savedByTop(clip.markSaved))) {
        console.log(TAG, '편집 창을 최상위에 띄움', summary);
        return;
      }
    }
    showEditor(clip, async (from, to) => finishSave(await clip.export(from, to), title));
  }

  /**
   * (iframe) 최상위 편집 창이 저장했을 때 부를 함수. openClipEditor 밖에서 만들어 clip을 붙잡지 않게 한다.
   * @param {(() => void) | undefined} markSaved 남겨 둔 버퍼를 비운다 (manager.captureClip)
   */
  function savedByTop(markSaved) {
    return ({ info, snapshot, mp4 }) => {
      markSaved?.();
      console.log(TAG, '저장 (최상위 편집 창)', { version, ...info });
      if (__DEBUG_BUILD__) onSaved?.({ info, snapshot, mp4 });
    };
  }

  /**
   * 편집 창을 이 프레임에 띄운다. 전체 화면 요소가 <video> 자체처럼 안에 창을 넣을 수 없으면 전체 화면을 빠져나온 뒤 연다.
   * @param {object} clip
   * @param {(from: number, to: number) => Promise<void>} saveRange 실패하면 던진다 (알림은 여기서)
   * @param {() => void} [onClose]
   */
  async function showEditor(clip, saveRange, onClose) {
    const fs = fullscreenTarget();
    if (fs && !canHoldLayer(fs)) await document.exitFullscreen().catch(() => {});
    console.log(TAG, '편집 창', clipSummary(clip));
    openEditor({
      clip,
      onSave: async (from, to) => {
        try {
          await saveRange(from, to);
          return true;
        } catch (e) {
          console.error(TAG, '구간 저장 실패', e);
          toast(`저장 실패: ${e.message}`, { error: true });
          return false;
        }
      },
      onClose,
    });
  }

  /**
   * (최상위) iframe이 편집 창을 띄워 달라고 할 때 띄울 수 있는지 (frames.js canEdit).
   * iframe이 전체 화면이면 최상위 창은 보이지 않거나 눌리지 않으므로 iframe이 스스로 띄운다.
   */
  function frameEditorAnswer() {
    if (isEditorOpen()) {
      currentEditor().focus();
      return 'busy';
    }
    return fullscreenTarget() instanceof HTMLIFrameElement ? 'local' : 'ok';
  }

  /**
   * (최상위) iframe이 보낸 녹화 사본으로 편집 창을 띄운다. 구간 저장도 그 사본으로 여기서 한다
   * (clip.export가 묶어 내려받음). 저장하면 iframe에 알린다 (clip.saved).
   */
  function openFrameEditor(clip) {
    if (isEditorOpen()) {
      clip.release();
      currentEditor().focus();
      return;
    }
    showEditor(clip, async (from, to) => {
      const result = await clip.export(from, to);
      // 디버그 빌드는 iframe(시험 페이지의 __result)에 MP4 분석도 넘긴다
      const mp4 = await reportSave(result, { inspect: __DEBUG_BUILD__ });
      clip.saved({ info: result.info, snapshot: result.snapshot, mp4 });
    }, () => clip.release());
  }

  /** 묶은 MP4를 내려받고 결과를 알린다 */
  async function finishSave(result, title) {
    download(result.blob, makeFileName('mp4', title));
    await reportSave(result);
  }

  /**
   * 저장 결과를 알린다. 디버그 빌드에서 MP4를 다시 읽어 분석했으면 그 결과를 돌려준다.
   * @param {{ inspect?: boolean }} [opts] inspect: 디버그 모드가 아니어도 분석한다 (디버그 빌드에서만)
   */
  async function reportSave(result, { inspect = false } = {}) {
    const { info } = result;
    const summary = `저장: ${info.durationSec}초, ${info.mp4MB}MB${info.audioNote ? `\n⚠ ${info.audioNote}` : ''}`;
    // 디버그 모드(디버그 빌드에만 있음)가 아니면 MP4를 다시 읽지 않고 짧게 알린다.
    // onSaved가 있는 시험 페이지(개발 서버 = 디버그 빌드)는 분석 결과가 필요하다
    if (__DEBUG_BUILD__ && (config.debug || onSaved || inspect)) return debugReport(result, summary);
    console.log(TAG, '저장', { version, ...info });
    toast(summary, { error: !!info.audioNote, duration: info.audioNote ? 8000 : undefined });
    return undefined;
  }

  /**
   * (디버그 빌드) 저장한 MP4를 다시 읽어 분석하고 진단 로그를 남긴다. 디버그 모드면 로그 복사 알림을 띄운다.
   * 배포 빌드에서는 부르는 곳이 빠지므로 diagnose.js(Mediabunny 읽기 기능)도 함께 빠진다.
   */
  async function debugReport(result, summary) {
    const { blob, info, snapshot } = result;
    // 진단 로그는 MP4를 다시 읽어 분석한 뒤 완성된다. 복사 버튼은 그때까지 기다렸다가 복사한다.
    let analysis;
    const logReady = inspectMp4(blob)
      .catch((e) => ({ error: `${e.name}: ${e.message}` }))
      .then((mp4) => {
        analysis = mp4;
        const log = JSON.stringify({ version, info, snapshot, mp4 }, null, 2);
        console.log(TAG, '저장 (진단용 전체 결과)', log);
        onSaved?.({ ...result, mp4 });
        return log;
      });
    if (!config.debug) {
      toast(summary, { error: !!info.audioNote, duration: info.audioNote ? 8000 : undefined });
      await logReady;
      return analysis;
    }
    toast(
      `${summary}\n진단 로그를 클립보드에 복사할까요?`,
      {
        error: !!info.audioNote,
        duration: 20000,
        actions: [
          {
            label: '로그 복사',
            onClick: async () => {
              copyText(await logReady);
              toast('진단 로그를 클립보드에 복사함');
            },
          },
          { label: '닫기', secondary: true, onClick: () => {} },
        ],
      },
    );
    await logReady;
    return analysis;
  }

  /**
   * 영상의 지금 화면을 원본 해상도 PNG로 클립보드에 넣거나 파일로 저장한다 (버튼 클릭·단축키는 클립보드, 버튼 오른쪽 클릭은 파일).
   * 클립보드 쓰기는 사용자 동작 직후여야 하므로 클릭·키 처리 안에서 기다림 없이 부른다.
   * 클립보드에 넣지 못하면(권한, 초점 없음 등) 파일로 저장한다.
   * @param {HTMLVideoElement} [video] 기본은 녹화 중인 영상
   * 성공하면 알림 없이 끝난다 (영상 위 버튼 모양이 바뀌어 알린다). 실패·대체 저장은 이유를 알림으로 띄운다.
   * @param {{ clipboard?: boolean, title?: string }} [opts]
   *   clipboard: 클립보드에 넣을지 (기본 true). false면 파일로 저장
   * @returns {Promise<'clipboard' | 'file' | false>} 이미지를 넣은 곳. 실패하면 false
   */
  function screenshot(video = manager.target, opts = {}) {
    return shoot(() => {
      if (!video) throw new Error('영상이 없음');
      const reason = manager.failed.get(video);
      if (reason) throw new Error(`이 영상은 녹화할 수 없음 - ${reason}`); // DRM 영상은 검은 화면만 담긴다
      return captureFrame(video, { raw: opts.clipboard !== false }); // 클립보드용은 압축 없는 PNG
    }, opts);
  }

  /**
   * screenshot의 본체. capture()는 { blob: Promise<Blob>, width, height }를 바로 돌려준다
   * (iframe 영상이면 blob은 iframe에서 받을 이미지, width·height는 받은 뒤 채워진다).
   */
  async function shoot(capture, opts) {
    // 셔터음은 사용자 동작 처리 안(기다리기 전)에서 AudioContext를 깨워 두고, 이미지를 내보낸 뒤 낸다
    const sound = config.screenshotSound ? primeShutter() : null;
    const result = await deliver(capture, opts);
    if (result) sound?.play();
    else sound?.cancel();
    return result;
  }

  /**
   * PNG를 클립보드에 넣는다. 사용자 동작 처리 안에서 기다림 없이 부른다.
   * iframe이 권한 정책(clipboard-write)에 막혀 있으면 최상위가 대신 넣는다 (Chrome은 <iframe allow="clipboard-write">가
   * 없으면 iframe의 클립보드 쓰기를 막는다). 최상위와 연결되지 않았으면 직접 써 보고, 실패하면 던진다.
   * @returns {Promise<string>} 로그에 붙일 말
   */
  async function copyImage(blob) {
    if (remoteCopy && !clipboardAllowed()) {
      const viaTop = remoteCopy(blob);
      if (viaTop) {
        await viaTop;
        return ' (최상위가 대신 넣음)';
      }
    }
    if (!navigator.clipboard?.write || typeof ClipboardItem !== 'function') throw new Error('이 브라우저는 이미지 복사를 지원하지 않음');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return '';
  }

  async function deliver(capture, { clipboard = true, title } = {}) {
    try {
      const shot = capture();
      const size = () => `${shot.width}x${shot.height}`;
      if (clipboard) {
        try {
          const via = await copyImage(shot.blob);
          console.log(TAG, `스크린샷을 클립보드에 복사함${via}: ${size()}`);
          return 'clipboard';
        } catch (e) {
          // 이미지를 만들지 못한 경우(교차 출처 등)는 아래 await에서 그 오류로 바깥에 던져진다. 파일은 압축한 PNG로
          const buffer = await (await (shot.file?.() ?? shot.blob)).arrayBuffer();
          console.warn(TAG, '클립보드 복사 실패 → 파일로 저장', e);
          download(buffer, makeFileName('png', title));
          toast(`클립보드에 넣지 못해 파일로 저장함: ${size()}
${e.message}`, { error: true });
          return 'file';
        }
      }
      download(await (await shot.blob).arrayBuffer(), makeFileName('png', title));
      console.log(TAG, `스크린샷 저장: ${size()}`);
      return 'file';
    } catch (e) {
      console.error(TAG, '스크린샷 실패', e);
      toast(`스크린샷 실패: ${shotError(e)}`, { error: true });
      return false;
    }
  }

  /**
   * 다른 프레임·탭이 클립보드에 넣을 스크린샷 PNG. 실패하면 알릴 문구를 담은 오류를 던진다.
   * 기본은 압축 없는 PNG (iframe → 최상위 postMessage). compressed: 다른 탭에 GM 저장소(base64)로 보낼 때
   */
  async function capturePng({ compressed = false } = {}) {
    try {
      const video = manager.target;
      if (!video) throw new Error('영상이 없음');
      const reason = manager.failed.get(video);
      if (reason) throw new Error(`이 영상은 녹화할 수 없음 - ${reason}`);
      const { blob, width, height } = captureFrame(video, { raw: !compressed });
      return { buffer: await (await blob).arrayBuffer(), width, height };
    } catch (e) {
      console.error(TAG, '스크린샷 실패 (최상위에 보낼 이미지)', e);
      throw new Error(shotError(e));
    }
  }

  /** 새 설정을 녹화·화면에 반영한다 (다른 탭에서 바꾼 설정도 이걸로 받는다) */
  function applyConfig(next) {
    const prev = config;
    config = next;
    overlay.setRevealOnly(!next.showOverlay);
    const restarted = manager.applyConfig(prev, next);
    onConfigApplied?.(next);
    return restarted;
  }

  /**
   * 설정 창을 연다. 창은 전체 화면 요소 안에 있어야 보이고 눌린다 (layer.js 참고).
   * - iframe에서 부르면 작은 영역 대신 최상위에 띄우게 넘긴다. 이 iframe 안이 전체 화면이면 여기서 띄운다.
   * - 최상위에서 iframe이 전체 화면이면 (iframe 안 영상 전체 화면, 페이지가 iframe을 통째로 전체 화면) 그 iframe에 넘긴다.
   * - 전체 화면 요소가 <video> 자체처럼 안에 창을 넣을 수 없는 요소면 전체 화면을 빠져나온 뒤 연다.
   * - iframe이 전체 화면이라 이 iframe에 띄운 창은, 전체 화면이 풀리면(최상위가 알림) 입력 중이던 값째 최상위로 옮긴다
   *   (settingsFullscreenExit).
   * @param {{ local?: boolean, draft?: object }} [opts] local: 최상위가 이 프레임에 띄우라고 보낸 요청 (다시 넘기지 않는다).
   *   draft: 다른 프레임에서 입력 중이던 값 (settings.js settingsDraft)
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
      config,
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

  let settingsMovable = false;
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
     * 마우스가 녹화 중인 영상(save)·녹화 대상 영상(shot) 위인지 (이 프레임이나 iframe). 편집 창이 떠 있으면 둘 다 false.
     * 다른 탭에 알린다 (tabs.js)
     */
    hoverState() {
      if (isEditorOpen()) return { save: false, shot: false };
      return { save: saveHere() || !!hoveredFrame?.('save'), shot: pointer.onTarget() || !!hoveredFrame?.('shot') };
    },
    /**
     * 다른 탭에서 스크린샷 단축키를 눌렀다: 마우스 아래 영상의 PNG와 복사됐을 때 알림. 영상이 없으면 null.
     * compressed: GM 저장소에 base64로 실어 보낼 때(Firefox) 압축한 PNG (압축 없으면 4K 약 33MB).
     * blob URL로 넘길 때(Chrome)는 압축 없는 PNG (페이지가 바빠도 압축을 기다리지 않게. tabs.js)
     */
    remoteShot({ compressed = true } = {}) {
      if (isEditorOpen()) return null;
      if (pointer.onTarget()) return { png: capturePng({ compressed }), copied: () => shotFeedback('clipboard') };
      const pending = shotHovered?.({ compressed });
      if (!pending) return null;
      return { png: pending, copied: () => shotCopied?.(pending.frameId) || toast(SHOT_COPIED) };
    },
    /** 다른 탭에서 저장 단축키를 눌렀다: 마우스 아래 녹화 중인 영상을 저장한다 */
    remoteSave() {
      if (isEditorOpen()) return;
      if (saveHere()) save();
      else delegateHovered?.('save');
    },
    frameEditorAnswer,
    openFrameEditor,
    /** 마우스가 녹화 대상 영상 위에 있는지와 그 변화 (iframe이 최상위에 알린다) */
    pointerOnTarget: () => pointer.onTarget(),
    onPointerTargetChange: (fn) => pointer.onChange(fn),
    screenshot,
    capturePng,
    /** (iframe) 최상위가 이 프레임 영상의 스크린샷을 클립보드에 넣었다 */
    shotCopied: () => shotFeedback('clipboard'),
    showSettings,
    settingsFullscreenExit,
    applyConfig,
    /**
     * 사이트별 동작이 바뀌어 이 프레임의 사이트를 켜거나 끈다. 끄면 녹화·버퍼를 비우고 영상 위 버튼·단축키를 쉰다
     * (최상위는 iframe만 돕는 상태가 됨). 켜면 녹화 대기로 시작한다 (자동 사이트도 새로고침 전까지는 대기)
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
    /** 다른 탭에서 바꾼 버튼 위치를 받는다 */
    setPositions(map) {
      positions = map ?? {};
    },
    get config() {
      return config;
    },
  };
}

/**
 * 문서에서 마지막 마우스 위치를 기억해, 그 위치가 영상(getVideo) 위인지 알려 준다.
 * 마우스가 창(또는 iframe) 밖으로 나가면 pointermove가 더 오지 않으므로 위치를 지운다.
 * @param {() => HTMLVideoElement | null} getVideo
 * @param {() => boolean} anyVideo videoUnder()가 녹화 대상이 아닌 영상도 찾을지 (passive 프레임은 false)
 */
function trackPointer(getVideo, anyVideo) {
  let pos = null;
  let last = false;
  const listeners = new Set();
  const onTarget = () => {
    const v = getVideo();
    if (!pos || !v?.isConnected) return false;
    const r = v.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && pos.x >= r.left && pos.x <= r.right && pos.y >= r.top && pos.y <= r.bottom;
  };
  const notify = () => {
    if (!listeners.size) return;
    const now = onTarget();
    if (now === last) return;
    last = now;
    for (const fn of listeners) fn(now);
  };
  document.addEventListener('pointermove', (e) => {
    pos = { x: e.clientX, y: e.clientY };
    notify();
  }, { capture: true, passive: true });
  document.addEventListener('mouseout', (e) => {
    if (e.relatedTarget) return;
    pos = null;
    notify();
  }, { capture: true, passive: true });
  /** 마우스 아래 영상. 녹화 대상을 먼저 보고, 없으면 보이는 영상 중 가장 작은 것 (위에 얹힌 쪽일 가능성이 큼) */
  const videoUnder = () => {
    if (onTarget()) return getVideo();
    if (!pos || !anyVideo()) return null;
    let best = null;
    let bestArea = Infinity;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (r.width < MIN_VIDEO_W || r.height <= 0) continue;
      if (pos.x < r.left || pos.x > r.right || pos.y < r.top || pos.y > r.bottom) continue;
      if (r.width * r.height < bestArea) [best, bestArea] = [v, r.width * r.height];
    }
    return best;
  };
  return {
    onTarget,
    videoUnder,
    onChange(fn) {
      listeners.add(fn);
      last = onTarget();
    },
  };
}

const clipSummary = (clip) => ({ durationSec: +clip.duration.toFixed(2), packets: clip.video.length, keys: clip.video.filter((p) => p.type === 'key').length });
const SHOT_COPIED = '스크린샷을 클립보드에 복사함';
const MIN_VIDEO_W = 240; // 영상 위 버튼을 띄우는 가장 작은 폭 (ui/overlay.js)과 같게
const shotError = (e) => (e.name === 'SecurityError' ? failureReason(e) : e.message);
