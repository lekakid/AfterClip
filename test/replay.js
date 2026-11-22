// 개발 서버에서만 쓰는 재현 시험 페이지. Tampermonkey 없이 녹화 모듈을 직접 불러온다.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource } from 'mediabunny';
import { ReplaySession } from '../src/replay-session.js';
import { ReplayManager } from '../src/manager.js';
import { inspectMp4 } from '../src/diagnose.js';
import { DEFAULTS } from '../src/defaults.js';
import { createApp } from '../src/app.js';

const params = new URLSearchParams(location.search);
const RECORD_SEC = Number(params.get('record') ?? 45); // 녹화할 시간
const CLIP_SEC = 90; // 시험 영상 길이
const W = 640;
const H = 360;
const FPS = 30;

const $ = (id) => document.getElementById(id);
const status = (t) => ($('status').textContent = t);
const log = (o) => ($('log').textContent += (typeof o === 'string' ? o : JSON.stringify(o, null, 2)) + '\n');
$('wait').textContent = RECORD_SEC;
window.__result = null;

/** 저장된 MP4의 소리를 디코딩해 삐 소리 시작 시각 목록을 돌려준다 */
window.__beeps = async () => {
  const buf = await (await fetch($('out').src)).arrayBuffer();
  const ab = await new AudioContext().decodeAudioData(buf);
  const d = ab.getChannelData(0);
  const on = [];
  let last = -1;
  for (let i = 0; i < d.length; i++) {
    if (Math.abs(d[i]) > 0.1) {
      if (last < 0 || i - last > ab.sampleRate * 0.5) on.push(+(i / ab.sampleRate).toFixed(3));
      last = i;
    }
  }
  const iv = on.slice(1).map((t, i) => +(t - on[i]).toFixed(3));
  return { decodedSec: +ab.duration.toFixed(2), beeps: on.length, first: on[0], last: on.at(-1), oddIntervals: iv.filter((x) => x < 0.9 || x > 1.1) };
};

/** 화면에 시간 표시 + 1초마다 0.1초 삐 소리(초마다 음 높이 다름)가 들어간 MP4 */
async function makeClip(rate = 48000, channels = 2) {
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const vs = new CanvasSource(canvas, { codec: 'avc', bitrate: 2e6 });
  const as = new AudioBufferSource({ codec: 'aac', bitrate: 128e3 });
  output.addVideoTrack(vs, { frameRate: FPS });
  output.addAudioTrack(as);
  await output.start();

  const audio = new AudioBuffer({ length: rate * CLIP_SEC, numberOfChannels: channels, sampleRate: rate });
  for (let c = 0; c < channels; c++) {
    const d = audio.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const t = i / rate;
      const sec = Math.floor(t);
      d[i] = t - sec < 0.1 ? 0.3 * Math.sin(2 * Math.PI * (440 + (sec % 10) * 40) * t) : 0;
    }
  }
  await as.add(audio);

  // ?noise=1 : 배경을 매 프레임 바뀌는 노이즈로 채움 (인코더가 비트레이트를 다 쓰게 해서 actualMbps를 볼 수 있게)
  const noise = params.has('noise') ? new OffscreenCanvas(W / 4, H / 4) : null;
  const nctx = noise?.getContext('2d');
  const nimg = noise ? nctx.createImageData(W / 4, H / 4) : null;
  if (noise) ctx.imageSmoothingEnabled = false;

  for (let i = 0; i < CLIP_SEC * FPS; i++) {
    const t = i / FPS;
    if (noise) {
      const px = new Uint32Array(nimg.data.buffer);
      for (let k = 0; k < px.length; k++) px[k] = (Math.random() * 0xffffff) | 0xff000000;
      nctx.putImageData(nimg, 0, 0);
      ctx.drawImage(noise, 0, 0, W, H);
    } else {
      ctx.fillStyle = Math.floor(t) % 2 ? '#123' : '#321';
      ctx.fillRect(0, 0, W, H);
    }
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 96px monospace';
    ctx.fillText(t.toFixed(2), 40, 200);
    await vs.add(t, 1 / FPS);
    if (i % 300 === 0) status(`시험 영상 생성 중 ${Math.round((i / (CLIP_SEC * FPS)) * 100)}%`);
  }
  await output.finalize();
  return target.buffer;
}

$('start').onclick = async () => {
  try {
    // ?switchAt=초&switchRate=44100&switchCh=1 : 그 시점에 소리 형식이 다른 영상으로 바꿈 (광고·다음 영상 흉내)
    const SWITCH_AT = params.has('switchAt') ? Number(params.get('switchAt')) : -1;
    const clip = await makeClip();
    const clip2 = SWITCH_AT >= 0
      ? await makeClip(Number(params.get('switchRate') ?? 44100), Number(params.get('switchCh') ?? 2))
      : null;
    const video = $('src');
    video.src = URL.createObjectURL(new Blob([clip], { type: 'video/mp4' }));
    video.volume = 0.2;
    await video.play();

    let cfg = {
      bufferSeconds: 30, maxBufferMB: 500, videoBitrate: 4e6, keyFrameInterval: 1,
      maxEncodeQueue: 5, audioBitrate: 128000, audioOffsetMs: 0,
    };
    // ?fps0=60 : 시작 fps를 재지 않고 이 값으로 시작 (틀린 framerate를 녹화 중 고치는지 확인)
    if (params.has('fps0')) cfg.initialFps = Number(params.get('fps0'));
    // ?ui=1 : 사용자 기능(영상 위 버튼, 단축키, 설정 창)까지 붙인다. 설정은 메모리에만 둔다.
    //   녹화가 끝나도 자동 저장하지 않으므로 버튼이나 단축키로 저장한다 (window.__app.save()도 됨)
    const UI = params.has('ui');
    if (UI) {
      cfg = { ...DEFAULTS, ...cfg, videoBitrate: 0 };
      params.set('manager', '1');
    }
    // ?manager=1 : 실제 스크립트처럼 ReplayManager가 대상 선택·소스 교체를 처리
    const manager = params.has('manager') ? new ReplayManager({ getConfig: () => cfg }) : null;
    let direct = null;
    if (manager) {
      manager.init();
      if (UI) {
        window.__app = createApp({
          manager,
          version: 'test',
          loadConfig: () => ({ ...cfg }),
          saveConfig: (next) => ({ ...Object.assign(cfg, next) }),
          copyText: (t) => navigator.clipboard.writeText(t).catch(() => {}),
          download: (buffer) => ($('out').src = URL.createObjectURL(new Blob([buffer], { type: 'video/mp4' }))),
          onSaved: ({ info, snapshot, mp4 }) => {
            window.__result = { info, snapshot, mp4, sourceTime: video.currentTime };
            $('log').textContent = '';
            log(window.__result);
          },
        });
      }
    } else {
      direct = new ReplaySession(video, cfg, { onFatal: (e) => log(`치명적 오류: ${e}`) });
      await direct.start();
    }
    const sess = () => (manager ? manager.session : direct);

    // ?load=ms : 50ms마다 ms만큼 메인 스레드를 바쁘게 함 (무거운 페이지 흉내, 멈춤 판정 300ms보다 짧게)
    //   &every=ms : 부하 간격 (기본 50ms). 예) load=200&every=400 → 200ms짜리 긴 작업이 400ms마다
    const LOAD_MS = Number(params.get('load') ?? 0);
    const LOAD_EVERY = Number(params.get('every') ?? 50);
    const loadTimer = LOAD_MS > 0 && setInterval(() => {
      const until = performance.now() + LOAD_MS;
      while (performance.now() < until);
    }, LOAD_EVERY);
    // ?block=초 : 그 시점에 메인 스레드를 blockMs 동안 멈춤 (alert 창이 떠 있는 상황 흉내)
    const BLOCK_AT = params.has('block') ? Number(params.get('block')) : -1;
    const BLOCK_MS = Number(params.get('blockMs') ?? 5000);
    // ?gapAt=초&gapSec=5 : 녹화 시계는 흐르는데 소리만 gapSec초 동안 끊김 (소리 트랙 교체 흉내)
    const GAP_AT = params.has('gapAt') ? Number(params.get('gapAt')) : -1;
    const GAP_SEC = Number(params.get('gapSec') ?? 5);
    for (let s = 0; s < RECORD_SEC; s++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (s === SWITCH_AT) {
        video.src = URL.createObjectURL(new Blob([clip2], { type: 'video/mp4' }));
        await video.play();
        log(`소스 교체 (녹화 ${s}초 시점)`);
      }
      if (s === GAP_AT) {
        const a = sess().audioSource;
        a.stop();
        setTimeout(() => a.start(), GAP_SEC * 1000);
        log(`소리만 ${GAP_SEC}초 끊김 (녹화 ${s}초 시점)`);
      }
      if (s === BLOCK_AT) {
        const until = performance.now() + BLOCK_MS;
        while (performance.now() < until);
        log(`메인 스레드 ${BLOCK_MS}ms 멈춤 (녹화 ${s}초 시점)`);
      }
      status(`녹화 중 ${s + 1}/${RECORD_SEC}초, 원본 위치 ${video.currentTime.toFixed(1)}초, 버퍼 ${JSON.stringify(manager ? manager.status() : direct.status())}`);
    }

    if (loadTimer) clearInterval(loadTimer);
    if (UI) {
      status('녹화 계속 중: 영상 위 버튼이나 단축키로 저장');
      return;
    }
    const { buffer, info, snapshot } = await (manager ? manager.exportMp4() : direct.exportMp4());
    if (manager) info.managerStats = manager.stats;
    const mp4 = await inspectMp4(buffer);
    window.__result = { info, snapshot, mp4, sourceTime: video.currentTime };
    log(window.__result);
    $('out').src = URL.createObjectURL(new Blob([buffer], { type: 'video/mp4' }));
    status('완료');
  } catch (e) {
    log(`오류: ${e.stack || e}`);
    status('오류');
  }
};
