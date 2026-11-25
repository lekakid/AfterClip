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
 */
const VOLUME = 1;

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

/** @returns {{ play: () => void, cancel: () => void }} */
export function primeShutter() {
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
        g.gain.value = VOLUME;
        src.connect(g).connect(ctx.destination);
        src.onended = close;
        src.start();
        setTimeout(close, buffer.duration * 1000 + 1000); // onended가 오지 않을 때를 대비
      }, (e) => {
        console.warn('[ReplayRecorder] 셔터음을 풀지 못함', e);
        close();
      });
    },
    cancel: close,
  };
}
