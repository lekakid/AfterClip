import { makeFileName } from '../output/download.js';
import { captureFrame, convertImage, shotExt } from '../output/screenshot.js';
import { failureReason } from '../record/manager.js';
import { toast } from '../ui/toast.js';
import { primeShutter } from '../ui/shutter.js';

const TAG = '[AfterClip]';
export const SHOT_COPIED = '스크린샷을 클립보드에 복사함';
const SHOT_COPIED_SAVED = '클립보드에 복사하고 파일로 저장함';
const copiedText = (result) => (result === 'both' ? SHOT_COPIED_SAVED : SHOT_COPIED);
const shotError = (e) => (e.name === 'SecurityError' ? failureReason(e) : e.message);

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
 * 스크린샷 흐름: 이 프레임 영상 → 클립보드·파일, iframe·다른 탭 영상 → 이 프레임 클립보드, 다른 프레임·탭에 보낼 PNG.
 * 클립보드는 늘 PNG, 파일은 설정 screenshotFormat (PNG·JPG·WebP).
 * @param {object} ctx
 * @param {import('../record/manager.js').ReplayManager} ctx.manager
 * @param {() => object} ctx.getConfig 지금 설정 (screenshotVolume, screenshotStamp, screenshotStampSource, screenshotFormat, screenshotFileName)
 * @param {import('../ui/overlay.js').Overlay} ctx.overlay 단축키 스크린샷 결과를 버튼 줄·영상 구석에 보여 준다
 * @param {(data: ArrayBuffer, name: string) => void} ctx.download 이미지 파일 내려받기
 * @param {(blob: Blob | Promise<Blob>) => Promise<void> | null} [ctx.remoteCopy] (iframe) 권한 정책에 막혀 클립보드에
 *   쓸 수 없을 때 최상위가 대신 넣게 한다. 연결되지 않았으면 null
 */
export function createShots({ manager, getConfig, overlay, download, remoteCopy }) {
  /**
   * 찍을 영상의 지금 프레임. 영상이 없거나 녹화할 수 없는 영상(DRM은 검은 화면만 담긴다)이면 던진다.
   * format: 파일로 저장할 이미지(file())의 유형. 다른 프레임·탭에 보낼 것은 PNG (받는 쪽이 바꾼다)
   */
  function grab(video, raw, format = 'png') {
    if (!video) throw new Error('영상이 없음');
    const reason = manager.blockedReason(video);
    if (reason) throw new Error(`이 영상은 녹화할 수 없음 - ${reason}`);
    const { screenshotStamp: stamp, screenshotStampSource: stampSource } = getConfig();
    const shot = captureFrame(video, { raw, format, stamp, stampSource });
    return Object.assign(shot, placeOf(video));
  }

  /** 파일 이름에 쓸 영상 시각(길이를 모르는 라이브는 null)과 호스트 */
  const placeOf = (video) => ({ pos: Number.isFinite(video.duration) ? video.currentTime : null, host: location.hostname });

  /** 스크린샷 파일 이름. shot.pos·host는 찍은 프레임의 값 (다른 프레임·탭이 찍었으면 그쪽이 보낸 값). type: 이미지 MIME */
  const shotName = (shot, title, type) => makeFileName(shotExt(type), getConfig().screenshotFileName, { title: title || shot.title, host: shot.host, pos: shot.pos });

  /**
   * 영상의 지금 화면을 원본 해상도로 클립보드(PNG)에 넣거나 파일(설정한 유형)로 저장한다 (버튼 클릭·단축키는 클립보드, 버튼 오른쪽 클릭은 파일).
   * 클립보드 쓰기는 사용자 동작 직후여야 하므로 클릭·키 처리 안에서 기다림 없이 부른다.
   * 클립보드에 넣지 못하면(권한, 초점 없음 등) 파일로 저장한다.
   * 성공하면 알림 없이 끝난다 (영상 위 버튼 모양이 바뀌어 알린다). 실패·대체 저장은 이유를 알림으로 띄운다.
   * @param {HTMLVideoElement} [video] 기본은 녹화 중인 영상
   * @param {object} [opts]
   * @param {boolean} [opts.clipboard=true] 클립보드에 넣을지. false면 파일로 저장
   * @param {string} [opts.title] 파일 이름에 쓸 제목
   * @returns {Promise<'clipboard' | 'both' | 'file' | false>} 이미지를 넣은 곳 (both: 클립보드 + 파일, 설정 screenshotAlsoFile). 실패하면 false
   */
  function screenshot(video = manager.target, opts = {}) {
    return shoot(() => grab(video, opts.clipboard !== false, getConfig().screenshotFormat), opts); // 클립보드용은 압축 없는 PNG
  }

  /**
   * 단축키 스크린샷 (이 프레임의 영상)
   * @param {{ file?: boolean }} [opts] file: 파일로 저장. 없으면 클립보드
   */
  async function hotkeyShot({ file = false } = {}) {
    shotFeedback(await screenshot(manager.target, { clipboard: !file }));
  }

  /**
   * 파일 저장 키를 누른 순간의 프레임을 잡아 둔다 (길게 누르면 연사, 짧게 떼면 이 프레임을 파일로).
   * 잡지 못하면(영상 없음 등) 저장할 때 그 오류를 알린다.
   * @returns {{ save: () => Promise<void> }} save: 잡아 둔 프레임을 파일로 저장하고 결과를 보인다 (키를 뗄 때)
   */
  function grabForFile(video = manager.target) {
    let shot = null;
    let error = null;
    try {
      shot = grab(video, false, getConfig().screenshotFormat);
    } catch (e) {
      error = e;
    }
    return {
      save: async () => shotFeedback(await shoot(() => {
        if (error) throw error;
        return shot;
      }, { clipboard: false })),
    };
  }

  /**
   * 단축키 스크린샷 결과: 버튼 줄이 보이면 버튼 모양으로, 아니면 영상 구석(버튼 줄 자리 옆)에 짧게.
   * 실패·파일로 대신 저장한 경우는 이미 알림이 떴다.
   * @param {'clipboard' | 'both' | 'file' | false} result
   */
  function shotFeedback(result) {
    if (overlay.flashShot(result !== false) || (result !== 'clipboard' && result !== 'both')) return;
    if (!overlay.notice(copiedText(result))) toast(copiedText(result));
  }

  /**
   * (최상위) 마우스 아래 iframe 영상(이나 다른 탭의 영상)의 스크린샷을 이 프레임에서 클립보드에 넣거나 파일로 저장한다.
   * 키를 받은 것은 이 프레임이라 그쪽에는 초점도 사용자 활성화도 없어 클립보드에 쓰지 못한다.
   * 그래서 여기서 바로 클립보드 쓰기를 시작하고(ClipboardItem에 Promise), 이미지는 그쪽에서 받아 채운다.
   * 파일도 이미지를 받아 여기서 내려받는다 (iframe 파일은 어차피 최상위가 내려받는다).
   * @param {() => (Promise<{ buffer: ArrayBuffer, width: number, height: number }> & object) | null | undefined} request 이미지 요청
   * @param {((pending: object) => boolean) | null} notify 복사했다고 그쪽에 알린다 (그쪽 영상 구석에 알림). 못 알렸으면 false
   * @param {{ file?: boolean }} [opts] file: 클립보드 대신 파일로 저장 (notify는 부르지 않는다)
   */
  async function frameShot(request, notify, { file = false } = {}) {
    let pending = null;
    const result = await shoot(() => {
      pending = request();
      if (!pending) throw new Error('영상이 없음');
      const shot = {
        width: 0,
        height: 0,
        blob: pending.then(({ buffer, width, height, pos = null, host = '', title = '' }) => {
          Object.assign(shot, { width, height, pos, host, title });
          return new Blob([buffer], { type: 'image/png' });
        }),
      };
      return shot;
    }, { clipboard: !file });
    // 결과는 그 iframe이 자기 영상 구석에 띄운다
    if ((result === 'clipboard' || result === 'both') && !notify?.(pending)) toast(copiedText(result));
  }

  /**
   * screenshot의 본체. capture()는 { blob: Promise<Blob>, width, height }를 바로 돌려준다
   * (iframe 영상이면 blob은 iframe에서 받을 이미지, width·height는 받은 뒤 채워진다).
   */
  async function shoot(capture, opts) {
    // 셔터음은 사용자 동작 처리 안(기다리기 전)에서 AudioContext를 깨워 두고, 이미지를 내보낸 뒤 낸다
    const volume = getConfig().screenshotVolume;
    const sound = volume > 0 ? primeShutter(volume) : null;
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

  /**
   * 파일로 저장할 이미지: 이 프레임이 찍었으면 file()(이미 설정한 유형), 다른 프레임·탭이 보낸 PNG면 여기서 바꾼다.
   * fromClipboard: 클립보드용으로 받은 PNG (압축하지 않아 4K면 약 33MB)라 PNG 파일이어도 다시 압축한다
   */
  async function fileImage(shot, fromClipboard = false) {
    if (shot.file) return shot.file();
    return convertImage(await shot.blob, getConfig().screenshotFormat, { recompress: fromClipboard });
  }

  /** 이미지를 파일로 내려받는다. image: fileImage()로 받은 것 (없으면 여기서 받는다) */
  async function saveFile(shot, title, image) {
    image ??= await fileImage(shot);
    download(await image.arrayBuffer(), shotName(shot, title, image.type));
  }

  async function deliver(capture, { clipboard = true, title } = {}) {
    try {
      const shot = capture();
      const size = () => `${shot.width}x${shot.height}`;
      if (clipboard) {
        let via;
        try {
          via = await copyImage(shot.blob);
        } catch (e) {
          // 이미지를 만들지 못한 경우(교차 출처 등)는 아래 await에서 그 오류로 바깥에 던져진다. 파일은 설정한 유형으로
          const image = await fileImage(shot, true);
          console.warn(TAG, '클립보드 복사 실패 → 파일로 저장', e);
          await saveFile(shot, title, image);
          toast(`클립보드에 넣지 못해 파일로 저장함: ${size()}
${e.message}`, { error: true });
          return 'file';
        }
        console.log(TAG, `스크린샷을 클립보드에 복사함${via}: ${size()}`);
        if (!getConfig().screenshotAlsoFile) return 'clipboard';
        // 파일로도 저장: 클립보드에는 이미 넣었으므로 파일 저장이 실패해도 복사는 성공으로 둔다
        try {
          await saveFile(shot, title, await fileImage(shot, true));
          console.log(TAG, `스크린샷을 파일로도 저장함: ${size()}`);
          return 'both';
        } catch (e) {
          console.error(TAG, '스크린샷 파일 저장 실패 (클립보드에는 복사함)', e);
          toast(`클립보드에는 복사했지만 파일로 저장하지 못함: ${shotError(e)}`, { error: true });
          return 'clipboard';
        }
      }
      await saveFile(shot, title);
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
      const { blob, width, height, pos, host } = grab(manager.target, !compressed);
      return { buffer: await (await blob).arrayBuffer(), width, height, pos, host, title: document.title };
    } catch (e) {
      console.error(TAG, '스크린샷 실패 (최상위에 보낼 이미지)', e);
      throw new Error(shotError(e));
    }
  }

  /**
   * 다른 프레임·탭이 이 프레임 영상의 스크린샷을 클립보드에 넣었다는 알림. 파일로도 저장했는지는 알려 오지 않으므로
   * 설정(screenshotAlsoFile, 모든 프레임·탭 공통)으로 문구를 고른다 (파일 저장 실패는 넣은 쪽이 오류 알림을 띄움)
   */
  const copiedByOther = () => shotFeedback(getConfig().screenshotAlsoFile ? 'both' : 'clipboard');
  const copiedByOtherText = () => copiedText(getConfig().screenshotAlsoFile ? 'both' : 'clipboard');

  return { screenshot, hotkeyShot, grabForFile, shotFeedback, frameShot, capturePng, copiedByOther, copiedByOtherText };
}
