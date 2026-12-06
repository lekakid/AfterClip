import { SHUTTER_OGG_BASE64 } from './shutter-sound.js';

/**
 * 스크린샷 셔터음 ("찰칵"). 스크립트에 넣어 둔 녹음(Ogg Opus, shutter-sound.js)을 Web Audio로 낸다.
 *
 * - <audio>에 data URL을 넣지 않고 decodeAudioData로 푼다: 페이지 CSP(media-src)에 막히지 않는다.
 * - AudioContext는 사용자 동작(클릭·키) 처리 안에서 만들어야 자동 재생 정책에 막히지 않는다.
 *   그래서 스크린샷을 시작할 때 primeShutter()로 깨워 두고, 이미지를 넣은 뒤 play()로 낸다.
 * - 쓸 때마다 만들고 끝나면 닫는다 (열어 두면 소리 장치를 계속 붙잡는다). 풀어 둔 소리(AudioBuffer)는
 *   AudioContext에 묶이지 않으므로 한 번만 풀어 다시 쓴다.
 * - 녹화에는 섞이지 않는다: 녹화 소리는 영상 요소의 소리만 잡는다 (captureStream, 요소 그래프).
 * - 크기(설정 screenshotVolume 0~100)는 제곱해 이득으로 쓴다: 귀는 소리 크기를 로그로 느껴, 그대로 쓰면
 *   슬라이더 위쪽 절반에서는 거의 달라지지 않고 아래쪽에서 갑자기 작아진다. 100이 녹음 그대로다.
 */

/** @type {Promise<AudioBuffer> | null} */
let decoded = null;

function decode(ctx) {
  if (!decoded) {
    const bytes = Uint8Array.from(atob(SHUTTER_OGG_BASE64), (c) => c.charCodeAt(0));
    decoded = ctx.decodeAudioData(bytes.buffer).catch((e) => {
      decoded = null; // 다음에 다시 해 본다
      throw e;
    });
  }
  return decoded;
}

/**
 * @param {number} volume 크기 0~100 (설정 screenshotVolume)
 * @returns {{ play: () => void, cancel: () => void }}
 */
export function primeShutter(volume = 100) {
  const gain = (Math.min(100, Math.max(0, volume)) / 100) ** 2;
  let ctx;
  try {
    ctx = new AudioContext();
    ctx.resume().catch(() => {});
  } catch {
    return { play() {}, cancel() {} };
  }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    ctx.close().catch(() => {});
  };
  // 스크린샷을 만드는 동안 미리 풀어 둔다
  const ready = decode(ctx);
  ready.catch(() => {});
  return {
    play() {
      ready.then((buffer) => {
        if (closed) return;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const g = ctx.createGain();
        g.gain.value = gain;
        src.connect(g).connect(ctx.destination);
        src.onended = close;
        src.start();
        setTimeout(close, buffer.duration * 1000 + 1000); // onended가 오지 않을 때를 대비
      }, (e) => {
        console.warn('[AfterClip] 셔터음을 풀지 못함', e);
        close();
      });
    },
    cancel: close,
  };
}

/**
 * 연사용 셔터음: AudioContext 하나를 열어 두고 play()마다 셔터음을 낸다 (장마다 만들고 닫으면 100ms 간격을 따라가지 못함).
 * 사용자 동작 처리 안에서 연다. 다 찍으면 close()로 닫는다 (마지막 소리가 끝난 뒤 닫힘)
 * @param {number} volume 크기 0~100 (설정 screenshotVolume). 0이면 소리 없음
 * @param {'every' | 'first' | 'off'} [mode] 설정 burstShutter: 장마다 · 처음 play() 한 번만 · 내지 않음
 * @returns {{ play: () => void, close: () => void }}
 */
export function openBurstShutter(volume = 100, mode = 'every') {
  const gain = (Math.min(100, Math.max(0, volume)) / 100) ** 2;
  let ctx;
  try {
    if (gain <= 0 || mode === 'off') throw new Error('소리 끔');
    ctx = new AudioContext();
    ctx.resume().catch(() => {});
  } catch {
    return { play() {}, close() {} };
  }
  let closed = false;
  let ending = false; // close() 뒤 마지막 소리가 끝나길 기다리는 중
  let played = false;
  let buffer = null;
  const ready = decode(ctx).then((b) => (buffer = b));
  ready.catch((e) => console.warn('[AfterClip] 셔터음을 풀지 못함', e));
  const out = ctx.createGain();
  out.gain.value = gain;
  out.connect(ctx.destination);
  return {
    play() {
      if (mode === 'first' && played) return;
      played = true;
      const now = () => {
        if (closed && !ending) return;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(out);
        src.start();
      };
      if (buffer) now();
      else ready.then(now, () => {}); // 처음 푸는 중이면 풀린 뒤에 낸다
    },
    close() {
      if (closed) return;
      closed = true;
      ending = true;
      ready.finally(() => setTimeout(() => {
        ending = false;
        ctx.close().catch(() => {});
      }, (buffer?.duration ?? 0) * 1000 + 300));
    },
  };
}
