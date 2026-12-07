import { downloadZip } from 'client-zip';
import { makeFileName } from '../output/download.js';
import { captureFrame, convertImage, shotExt } from '../output/screenshot.js';
import { failureReason } from '../record/manager.js';
import { openBurstPicker, isBurstOpen } from '../ui/burst.js';
import { openBurstShutter } from '../ui/shutter.js';
import { toast } from '../ui/toast.js';
import { fullscreenTarget } from '../ui/layer.js';

const TAG = '[AfterClip]';
export const BURST_HOLD_MS = 300; // 버튼·파일 저장 키를 이만큼 넘게 누르고 있으면 연사
export const BURST_INTERVAL_MS = 100; // 연사 간격
export const BURST_MAX_MS = 3000; // 한 번에 찍는 최대 시간
export const BURST_MAX = BURST_MAX_MS / BURST_INTERVAL_MS; // 최대 장 수 (30)
const LOADING_MAX_MS = 30_000; // iframe 사진을 기다리는 시간 (frames.js CLIP_WAIT_MS와 같음). 넘으면 못 받은 칸을 지움
const PREVIEW_W = 960; // 고르는 창 미리보기로 줄여 둘 너비 (원본은 압축한 파일로만 들고 있음)

export { isBurstOpen };

/**
 * 연사 스크린샷 흐름 `createBursts`: 누르고 있는 동안 100ms마다 찍고(최대 3초), 다 찍으면 고르는 창을 띄워
 * 고른 사진을 파일(1장)·ZIP(2장 이상)으로 저장하거나 한 장을 클립보드에 넣는다.
 * 찍은 장은 바로 설정한 파일 유형(screenshotFormat)으로 압축해 두고, 고르는 창에는 줄인 미리보기만 그린다
 * (4K 30장을 압축 없이 들고 있으면 약 1GB).
 * @param {object} ctx
 * @param {import('../record/manager.js').ReplayManager} ctx.manager
 * @param {() => object} ctx.getConfig
 * @param {(data: Blob | ArrayBuffer, name: string) => void} ctx.download
 * @param {(shots: object[]) => Promise<boolean>} [ctx.remotePicker] (iframe) 최상위에 고르는 창을 띄워 달라고 한다. 최상위가 맡았으면 true
 */
export function createBursts({ manager, getConfig, download, remotePicker }) {
  let active = null; // 찍는 중인 연사

  /**
   * 연사를 시작한다. 사용자 동작(길게 누르기) 처리 안에서 부른다 (셔터음 AudioContext).
   * 영상이 없거나 녹화할 수 없는 영상이면 알리고 null.
   * @param {HTMLVideoElement} video
   * @param {{ onCount?: (n: number) => void, onEnd?: () => void, silent?: boolean }} [opts] onCount: 찍은 장 수, onEnd: 찍기가 끝남
   *   silent: 셔터음을 내지 않음 (다른 탭이 시켰을 때. 키를 받은 탭이 onCount 알림을 받아 냄)
   * @returns {{ stop: () => void } | null} stop: 손을 뗐을 때
   */
  function start(video, { onCount = () => {}, onEnd = () => {}, silent = false } = {}) {
    if (active || isBurstOpen()) return null;
    const reason = video && manager.failed.get(video);
    if (!video || reason) {
      toast(`연사 실패: ${reason ? `이 영상은 녹화할 수 없음 - ${reason}` : '영상이 없음'}`, { error: true });
      return null;
    }
    const cfg = getConfig();
    const shutter = openBurstShutter(silent ? 0 : cfg.screenshotVolume, cfg.burstShutter);
    const shots = [];
    let lastTime = NaN;
    let timer = 0;
    let limit = 0;
    let done = false;

    const take = () => {
      // 새 프레임이 없으면(일시정지 등) 같은 사진이 쌓이지 않게 건너뛴다
      if (video.currentTime === lastTime) return;
      let shot;
      try {
        shot = captureFrame(video, { format: cfg.screenshotFormat, stamp: cfg.screenshotStamp, stampSource: cfg.screenshotStampSource });
      } catch (e) {
        console.error(TAG, '연사 실패', e);
        toast(`연사 실패: ${e.name === 'SecurityError' ? failureReason(e) : e.message}`, { error: true });
        return finish();
      }
      lastTime = video.currentTime;
      const blob = shot.file();
      blob.catch(() => {}); // 실패는 저장할 때 알린다
      const scale = Math.min(1, PREVIEW_W / shot.width);
      const preview = document.createElement('canvas');
      preview.width = Math.round(shot.width * scale);
      preview.height = Math.round(shot.height * scale);
      preview.getContext('2d').drawImage(shot.canvas, 0, 0, preview.width, preview.height);
      shots.push({
        blob,
        preview,
        width: shot.width,
        height: shot.height,
        time: video.currentTime,
        pos: Number.isFinite(video.duration) ? video.currentTime : null,
        at: new Date(),
      });
      shutter.play();
      onCount(shots.length);
      if (shots.length >= BURST_MAX) finish();
    };

    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(timer);
      clearTimeout(limit);
      shutter.close();
      active = null;
      onEnd();
      console.log(TAG, `연사: ${shots.length}장`);
      if (shots.length) showPicker(shots);
    };

    active = { stop: finish };
    take();
    if (!done) {
      timer = setInterval(take, BURST_INTERVAL_MS);
      limit = setTimeout(finish, BURST_MAX_MS);
    }
    return active;
  }

  /**
   * 파일 저장 키 길게 누르기: 누른 순간 프레임을 잡아 두고(grab), BURST_HOLD_MS 안에 떼면 그 프레임을 파일로 저장,
   * 그 뒤까지 누르고 있으면 연사를 시작해 뗄 때 멈춘다.
   * @param {HTMLVideoElement} video
   * @param {{ save: () => void }} grabbed 누른 순간 잡은 프레임 (app/shot.js grabForFile)
   * @param {{ onCount?: (n: number) => void, onEnd?: () => void }} [opts] 연사 중 장 수 (영상 위 버튼에 보임)
   * @returns {{ release: () => void }} 키를 뗐을 때
   */
  function holdKey(video, grabbed, opts) {
    let burst = null;
    let timer = setTimeout(() => {
      timer = 0;
      burst = start(video, opts);
    }, BURST_HOLD_MS);
    return {
      release() {
        if (timer) {
          clearTimeout(timer);
          timer = 0;
          grabbed.save();
        } else burst?.stop();
      },
    };
  }

  /**
   * 다른 탭·iframe 영상의 파일 저장 키 길게 누르기 (키를 받은 최상위에서). BURST_HOLD_MS 안에 떼면 saveSingle(보통 파일 저장),
   * 그 뒤까지 누르고 있으면 startRemote로 그쪽에 연사를 시키고 뗄 때 멈춘다. 셔터음은 이 프레임이 연사 간격마다 낸다
   * (그쪽에는 사용자 동작이 없어 소리를 낼 수 없을 수 있음. 그쪽이 건너뛴 장(새 프레임 없음)도 소리는 남). AudioContext는 키 처리 안에서 연다
   * @param {() => ({ stop: () => void } | null)} startRemote tabs.js burstOther · frames.js burstHovered
   * @param {() => void} saveSingle 짧게 뗐을 때
   * @returns {{ release: () => void }}
   */
  function holdRemote(startRemote, saveSingle) {
    const cfg = getConfig();
    const shutter = openBurstShutter(cfg.screenshotVolume, cfg.burstShutter);
    let remote = null;
    let beat = 0;
    let limit = 0;
    const end = () => {
      clearInterval(beat);
      clearTimeout(limit);
      shutter.close();
    };
    let timer = setTimeout(() => {
      timer = 0;
      remote = startRemote();
      if (!remote) return shutter.close();
      let n = 1;
      shutter.play();
      beat = setInterval(() => (++n <= BURST_MAX ? shutter.play() : end()), BURST_INTERVAL_MS);
      limit = setTimeout(end, BURST_MAX_MS); // 그쪽도 3초에 끝남
    }, BURST_HOLD_MS);
    return {
      release() {
        if (timer) {
          clearTimeout(timer);
          timer = 0;
          shutter.close();
          saveSingle();
        } else if (remote) {
          remote.stop();
          end();
        }
      },
    };
  }

  /**
   * 고르는 창: iframe이면 편집 창처럼 최상위에 띄운다 (iframe이 전체 화면이거나 최상위가 못 맡으면 이 프레임)
   */
  async function showPicker(shots) {
    if (remotePicker && !fullscreenTarget()) {
      try {
        if (await remotePicker(shots)) return;
      } catch (e) {
        console.warn(TAG, '최상위에 고르는 창을 띄우지 못함', e);
      }
    }
    openPicker(shots);
  }

  /**
   * (최상위) iframe이 연사 고르는 창을 띄워 달라고 할 때 띄울 수 있는지. 이미 떠 있으면 'busy',
   * iframe이 전체 화면이면 'local' (최상위 창은 보이지 않거나 눌리지 않음)
   */
  function frameAnswer(count) {
    if (isBurstOpen()) return 'busy';
    if (fullscreenTarget() instanceof HTMLIFrameElement) return 'local';
    // 빈 칸으로 고르는 창을 먼저 띄우고, iframe이 한 장씩 보내는 대로 채운다 (framePut)
    const place = {};
    const shots = new Array(Math.max(1, Math.min(BURST_MAX, count | 0)));
    const timer = setTimeout(() => {
      if (waiting?.timer !== timer) return;
      waiting = null;
      const missing = shots.length - shots.filter(Boolean).length;
      if (missing) {
        for (let i = 0; i < shots.length; i++) if (!shots[i]) picker.drop(i);
        toast(`연사 사진 ${missing}장을 받지 못함`, { error: true });
      }
    }, LOADING_MAX_MS);
    const picker = openPicker(shots, place, { count: shots.length, onClose: () => waiting?.timer === timer && (waiting = null) });
    waiting = { picker, place, shots, timer };
    return 'ok';
  }
  let waiting = null; // iframe 사진을 받는 고르는 창 { picker, place, shots, timer }

  /**
   * (최상위) iframe이 보낸 연사 사진 한 장 (순서대로 온다). 고르는 창을 닫았으면 버린다.
   * @param {{ i: number, shot?: object, error?: string, title?: string, host?: string }} m shot이 없으면 그 장은 받지 못함
   */
  function framePut({ i, shot, error, title, host }) {
    if (!waiting) return;
    if (title) waiting.place.title = title;
    if (host) waiting.place.host = host;
    if (shot) waiting.picker.put(i, shot);
    else {
      console.warn(TAG, `iframe 연사 ${i + 1}번 사진을 받지 못함`, error);
      waiting.picker.drop(i);
    }
    if (waiting.shots.filter(Boolean).length >= waiting.shots.length) {
      clearTimeout(waiting.timer);
      waiting = null;
    }
  }

  /**
   * 고르는 창
   * @param {object[]} shots
   * @param {{ title?: string, host?: string }} [place] 파일 이름의 제목·사이트 (iframe이 보낸 사진이면 그 iframe의 것)
   */
  function openPicker(shots, place = {}, { count, onClose } = {}) {
    // place는 iframe 사진이면 받는 대로 채워지므로 이름을 지을 때 읽는다
    const title = () => place.title || document.title;
    const host = () => place.host || location.hostname;
    const template = () => getConfig().screenshotFileName;
    const nameOf = (shot, blob, n) => {
      const name = makeFileName(shotExt(blob.type), template(), { title: title(), host: host(), pos: shot.pos });
      return n == null ? name : name.replace(/(\.\w+)$/, `_${String(n).padStart(2, '0')}$1`);
    };
    return openBurstPicker({
      shots,
      count,
      onClose,
      async onSave(indices) {
        try {
          if (indices.length === 1) {
            const shot = shots[indices[0]];
            const blob = await shot.blob;
            download(await blob.arrayBuffer(), nameOf(shot, blob)); // 스크린샷처럼 ArrayBuffer (iframe이면 최상위로 넘김)
            console.log(TAG, `연사 1장 저장: ${shot.width}x${shot.height}`);
            return true;
          }
          const files = await Promise.all(indices.map(async (i, k) => {
            const blob = await shots[i].blob;
            return { name: nameOf(shots[i], blob, k + 1), input: blob, lastModified: shots[i].at };
          }));
          const zip = await downloadZip(files).blob();
          download(new Blob([zip], { type: 'application/zip' }), makeFileName('zip', template(), { title: title(), host: host(), pos: shots[indices[0]].pos }));
          console.log(TAG, `연사 ${indices.length}장을 ZIP으로 저장: ${(zip.size / 1048576).toFixed(1)}MB`);
          return true;
        } catch (e) {
          console.error(TAG, '연사 저장 실패', e);
          toast(`연사 저장 실패: ${e.message}`, { error: true });
          return false;
        }
      },
      // 사용자 동작(클릭·키) 처리 안에서 기다림 없이 부른다 (클립보드 쓰기).
      // 원본이 아직 오지 않은 장은 올 때까지 기다리지 않고 바로 실패로 둔다
      async onCopy(index, ready) {
        try {
          if (!ready) throw new Error(`${index + 1}번 사진의 원본을 아직 받지 못함`);
          if (!navigator.clipboard?.write || typeof ClipboardItem !== 'function') throw new Error('이 브라우저는 이미지 복사를 지원하지 않음');
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': shots[index].blob.then((b) => convertImage(b, 'png')) })]);
          toast(`${index + 1}번 사진을 클립보드에 복사함`);
          return true;
        } catch (e) {
          console.error(TAG, '연사 사진 복사 실패', e);
          toast(`클립보드에 넣지 못함: ${e.message}`, { error: true });
          return false;
        }
      },
    });
  }

  return { start, holdKey, holdRemote, frameAnswer, framePut, openPicker, get active() { return !!active; } };
}
