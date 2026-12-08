// 개발 서버에서만 쓰는 재현 시험 페이지. Tampermonkey 없이 녹화 모듈을 직접 불러온다.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, Input, BlobSource, ALL_FORMATS, VideoSampleSink, canEncodeAudio } from 'mediabunny';
import { ReplaySession } from '../src/record/replay-session.js';
import { ReplayManager } from '../src/record/manager.js';
import { clearPremiumCache, premiumRule } from '../src/record/guard.js';
import { inspectMp4 } from '../src/output/diagnose.js';
import { DEFAULTS } from '../src/prefs/defaults.js';
import { createApp } from '../src/app.js';
import { createFrameBridge } from '../src/link/frames.js';

const params = new URLSearchParams(location.search);
const RECORD_SEC = Number(params.get('record') ?? 45); // 녹화할 시간
const CLIP_SEC = Number(params.get('clip') ?? 90); // 시험 영상 길이 (?clip=50)
const H = Number(params.get('src') ?? 360); // 시험 영상 세로 (?src=1080·2160: 큰 영상의 스크린샷·녹화 부하)
const W = Math.round((H * 16) / 9);
const FPS = Number(params.get('fps') ?? 30); // 시험 영상 fps (?fps=60)

const $ = (id) => document.getElementById(id);
const status = (t) => ($('status').textContent = t);
const log = (o) => ($('log').textContent += (typeof o === 'string' ? o : JSON.stringify(o, null, 2)) + '\n');
$('wait').textContent = RECORD_SEC;
window.__result = null;

/** 저장된 MP4의 소리에서 삐 소리 시작 시각(초) 목록 */
async function beepStarts() {
  const buf = await (await fetch($('out').src)).arrayBuffer();
  // decodeAudioData는 소리 트랙의 시작 시각을 무시하고 0초부터 놓으므로, 그만큼 더해 MP4 시각으로 맞춘다
  const track = await new Input({ source: new BlobSource(new Blob([buf])), formats: ALL_FORMATS }).getPrimaryAudioTrack();
  const startSec = track ? await track.getFirstTimestamp() : 0;
  const ab = await new AudioContext().decodeAudioData(buf);
  const d = ab.getChannelData(0);
  // 소리 크기는 경로에 따라 다르다 (Web Audio 경로는 요소 볼륨이 적용된 소리) → 최대값의 30%를 기준으로
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const thr = Math.max(0.005, peak * 0.3);
  const on = [];
  let last = -1;
  for (let i = 0; i < d.length; i++) {
    if (Math.abs(d[i]) > thr) {
      if (last < 0 || i - last > ab.sampleRate * 0.5) on.push(+(startSec + i / ab.sampleRate).toFixed(3));
      last = i;
    }
  }
  return { ab, on, peak };
}

/** 저장된 MP4의 삐 소리 시작 시각(초) 목록 (편집 창 미리보기 소리와 비교용) */
window.__beepTimes = async () => (await beepStarts()).on;

/** 저장된 MP4의 소리를 디코딩해 삐 소리 개수와 간격을 돌려준다 */
window.__beeps = async () => {
  const { ab, on, peak } = await beepStarts();
  const iv = on.slice(1).map((t, i) => +(t - on[i]).toFixed(3));
  return { peak: +peak.toFixed(3), decodedSec: +ab.duration.toFixed(2), beeps: on.length, first: on[0], last: on.at(-1), oddIntervals: iv.filter((x) => x < 0.9 || x > 1.1) };
};

/**
 * 저장된 MP4의 영상·소리 싱크. 시험 영상은 매 정수 초에 배경색이 바뀌고 삐 소리가 시작되므로,
 * 영상에서 배경색이 바뀐 시각과 가장 가까운 삐 소리 시작의 차이를 잰다. offsetMs가 +면 소리가 늦다.
 */
window.__sync = async (maxSec = 10) => {
  const blob = await (await fetch($('out').src)).blob();
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const sink = new VideoSampleSink(await input.getPrimaryVideoTrack());
  const canvas = new OffscreenCanvas(8, 8);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const flips = [];
  let prev = null;
  for await (const s of sink.samples(0, maxSec)) {
    s.draw(ctx, 0, 0, 8, 8);
    const [r, , b] = ctx.getImageData(0, 0, 1, 1).data; // 왼쪽 위는 배경 (#321 빨강 / #123 파랑)
    const red = r > b;
    if (prev !== null && red !== prev) flips.push(+s.timestamp.toFixed(3));
    prev = red;
    s.close();
  }
  const { on } = await beepStarts();
  const offsets = flips.map((f) => {
    const near = on.reduce((a, t) => (Math.abs(t - f) < Math.abs(a - f) ? t : a), Infinity);
    return Math.round((near - f) * 1000);
  });
  return { flips, offsetsMs: offsets, offsetMs: offsets.length ? Math.round(offsets.reduce((a, b) => a + b, 0) / offsets.length) : null };
};

/** 배경색 픽셀 → 'r'(#321, 짝수 초) | 'b'(#123, 홀수 초) */
const colorOf = ([r, , b]) => (r > b ? 'r' : 'b');

/** 저장된 MP4의 times(초)마다 배경색 (편집 창 미리보기와 비교용). 그 시각에 프레임이 없으면 null */
window.__mp4Colors = async (times) => {
  const blob = await (await fetch($('out').src)).blob();
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const sink = new VideoSampleSink(await input.getPrimaryVideoTrack());
  const ctx = new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true });
  const out = [];
  for (const t of times) {
    const s = await sink.getSample(t);
    if (!s) {
      out.push(null);
      continue;
    }
    s.draw(ctx, 0, 0, 8, 8);
    out.push(colorOf(ctx.getImageData(0, 0, 1, 1).data));
    s.close();
  }
  return out;
};

/** 편집 창 미리보기 캔버스의 지금 배경색. 편집 창이 없으면 null */
window.__previewColor = () => {
  const c = document.querySelector('afterclip-editor')?.shadowRoot.querySelector('canvas.view');
  return c ? colorOf(c.getContext('2d').getImageData(2, 2, 1, 1).data) : null;
};

/** 화면에 시간 표시 + 1초마다 0.1초 삐 소리(초마다 음 높이 다름)가 들어간 MP4 */
async function makeClip(rate = 48000, channels = 2) {
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const vs = new CanvasSource(canvas, { codec: 'avc', bitrate: 2e6 });
  // Firefox는 AAC 인코딩을 지원하지 않으므로 그때는 Opus로 만든다
  const audioCodec = (await canEncodeAudio('aac', { numberOfChannels: channels, sampleRate: rate, bitrate: 128e3 })) ? 'aac' : 'opus';
  const as = new AudioBufferSource({ codec: audioCodec, bitrate: 128e3 });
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
    // ?drm=1 : Clear Key MediaKeys를 붙여 DRM 영상처럼 만든다 (녹화 불가 표시 확인)
    if (params.has('drm')) {
      const access = await navigator.requestMediaKeySystemAccess('org.w3.clearkey', [{
        initDataTypes: ['cenc'],
        videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }],
      }]);
      await video.setMediaKeys(await access.createMediaKeys());
    }
    // ?premium=1 : 영상을 YouTube 시청 페이지 구조(ytd-watch-flexy > #movie_player, 제목 줄 ytd-watch-metadata)에 넣고
    //   멤버 전용 배지를 단다 (guard.js의 YouTube 판별을 그대로 씀). window.__premium(false)로 배지를 떼고 true로 다시 단다
    //   (영상을 바꾸지 않고 배지만 바뀌는 SPA 이동 흉내). premium=0이면 배지 없이 시작
    if (params.has('premium')) {
      const flexy = document.createElement('ytd-watch-flexy');
      const player = Object.assign(document.createElement('div'), { id: 'movie_player' });
      const meta = document.createElement('ytd-watch-metadata');
      video.replaceWith(flexy);
      player.append(video);
      flexy.append(player, meta);
      window.__premium = (on) => {
        meta.replaceChildren();
        if (on) meta.append(Object.assign(document.createElement('badge-shape'), { className: 'ytBadgeShapeHost ytBadgeShapeMembership', textContent: '회원 전용' }));
      };
      window.__premium(params.get('premium') !== '0');
    }
    if (params.has('cross')) {
      // ?cross=1 : 개발 서버(/__clip)에 올린 뒤 다른 출처(localhost ↔ 127.0.0.1)에서 불러온다 → 교차 출처 영상
      await fetch('/__clip', { method: 'PUT', body: clip });
      const other = location.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
      video.src = `${location.protocol}//${other}:${location.port}/__clip?${Date.now()}`;
    } else {
      video.src = URL.createObjectURL(new Blob([clip], { type: 'video/mp4' }));
    }
    video.volume = 0.2;
    // ?muted=1 : 요소를 음소거한 채 녹화 (페이지가 음소거해도 원래 소리가 녹음되는지)
    if (params.has('muted')) video.muted = true;
    await video.play();

    let cfg = {
      bufferSeconds: 30, maxBufferMB: 500, keyFrameInterval: 1,
      maxEncodeQueue: 5, audioBitrate: 128000, audioOffsetMs: 0,
    };
    // ?short=1080 : 출력 해상도(짧은 변), ?buffer=120 : 저장 길이(초). 긴 녹화의 메모리·저장 시간을 잴 때
    if (params.has('short')) cfg.outputShortSide = Number(params.get('short'));
    if (params.has('buffer')) cfg.bufferSeconds = Number(params.get('buffer'));
    // ?loop=1 : 시험 영상(90초)을 반복 재생 (더 길게 녹화할 때)
    if (params.has('loop')) video.loop = true;
    // ?fps0=60 : 시작 fps를 재지 않고 이 값으로 시작 (틀린 framerate를 녹화 중 고치는지 확인)
    if (params.has('fps0')) cfg.initialFps = Number(params.get('fps0'));
    // ?audio=recorder|element : Firefox용 소리 경로를 강제 (recorder: 캡처 트랙 → MediaRecorder, element: Web Audio → ScriptProcessor)
    if (params.has('audio')) cfg.audioPath = params.get('audio');
    // ?child=1 : iframe 안에서 돌고, 최상위(test/frame.html)의 명령을 받는다 (ui=1 포함)
    if (params.has('child')) params.set('ui', '1');
    // ?ui=1 : 사용자 기능(영상 위 버튼, 단축키, 설정 창)까지 붙인다. 설정은 메모리에만 둔다.
    //   녹화가 끝나도 자동 저장하지 않으므로 버튼이나 단축키로 저장한다 (window.__app.save()도 됨)
    const UI = params.has('ui');
    if (UI) {
      cfg = { ...DEFAULTS, ...cfg };
      params.set('manager', '1');
    }
    // ?manager=1 : 실제 스크립트처럼 ReplayManager가 대상 선택·소스 교체를 처리
    //   &mode=manual : 수동 사이트처럼 녹화 대기로 시작 (영상 위 시작 버튼이나 window.__app.toggle()로 켬). 기본은 자동
    // ?premiumApi=MEMBER_ONLY : 사이트 API로 판별하는 사이트 흉내 (치지직 다시보기 주소로 판별, API 응답은 흉내 냄. 300ms 뒤 응답).
    //   window.__premiumApi('NONE')로 응답 값을 바꾸고 받아 둔 결과를 비운다 (다음 판별 때 다시 받음). window.__premiumApiCalls: 받은 횟수
    let premium = params.has('premium') ? premiumRule('youtube') : null;
    if (params.has('premiumApi')) {
      let type = params.get('premiumApi');
      window.__premiumApiCalls = 0;
      window.__premiumApi = (next) => {
        type = next;
        clearPremiumCache();
      };
      const fetchJson = () => new Promise((resolve) => {
        window.__premiumApiCalls++;
        setTimeout(() => resolve({ content: { membershipBenefitType: type, paidProduct: null } }), 300);
      });
      const rule = premiumRule('naver', { fetchJson });
      const at = new URL('https://chzzk.naver.com/video/1');
      premium = (v) => rule(v, at);
    }
    const manager = params.has('manager') ? new ReplayManager({ getConfig: () => cfg, mode: params.get('mode') ?? 'auto', premium }) : null;
    let direct = null;
    let frameBridge = null;
    if (manager) {
      window.__manager = manager; // 시험에서 세션을 직접 건드릴 때 (저장 중 소스 교체 등)
      manager.init();
      if (UI) {
        window.__app = createApp({
          manager,
          version: 'test',
          loadConfig: () => ({ ...cfg }),
          saveConfig: (next) => ({ ...Object.assign(cfg, next) }),
          copyText: (t) => navigator.clipboard.writeText(t).catch(() => {}),
          download: (data, name) => {
            if (/\.(png|jpg|webp)$/.test(name)) {
              // 스크린샷(ArrayBuffer): 내려받지 않고 기록만 (iframe 시험이면 최상위에 맡기고 최상위의 __topDownloads에도 남음).
              // magic: 첫 12바이트 (PNG 89504e47, JPG ffd8ff, WebP 52494646…57454250)
              const magic = [...new Uint8Array(data, 0, Math.min(12, data.byteLength))].map((b) => b.toString(16).padStart(2, '0')).join('');
              (window.__shots ??= []).push({ name, bytes: data.byteLength, magic, sentToTop: frameBridge?.sendFile(data, name) ?? null });
              return;
            }
            if (/\.zip$/.test(name)) {
              // 연사 ZIP(Blob): 내려받지 않고 기록만 (blob으로 안의 파일을 확인, iframe 시험이면 최상위에도 맡김)
              (window.__zips ??= []).push({ name, bytes: data.size, blob: data, sentToTop: frameBridge?.sendFile(data, name) ?? null });
              return;
            }
            // MP4는 Blob. 파일 이름은 window.__savedNames에 남긴다
            (window.__savedNames ??= []).push(name);
            $('out').src = URL.createObjectURL(data);
            // iframe 시험: 실제 스크립트처럼 최상위에 저장을 맡긴다 (최상위의 window.__topDownloads에 남음)
            window.__sentToTop = frameBridge?.sendFile(data, name) ?? null;
          },
          remoteSettings: async (draft) => !!(await frameBridge?.requestSettings(draft)),
          remoteEditor: async (clip, onSaved) => !!(await frameBridge?.requestEditor(clip, onSaved)),
          remotePicker: async (shots) => !!(await frameBridge?.requestBurst(shots)),
          remoteCopy: (blob) => frameBridge?.copyViaTop(blob) ?? null,
          // 버튼 줄 위치는 localStorage에 (실제 스크립트는 GM 저장소)
          loadPositions: () => JSON.parse(localStorage.getItem('rr-overlayPositions') ?? '{}'),
          savePositions: (map) => localStorage.setItem('rr-overlayPositions', JSON.stringify(map)),
          // 사이트별 동작도 localStorage에 (실제 스크립트는 GM 저장소 siteModes. 시험 페이지는 mode 파라미터를 따름)
          loadSiteModes: () => JSON.parse(localStorage.getItem('rr-siteModes') ?? '{}'),
          saveSiteModes: (modes) => localStorage.setItem('rr-siteModes', JSON.stringify(modes)),
          loadCustomSites: () => JSON.parse(localStorage.getItem('rr-customSites') ?? '[]'),
          saveCustomSites: (list) => localStorage.setItem('rr-customSites', JSON.stringify(list)),
          onSaved: ({ info, snapshot, mp4 }) => {
            window.__result = { info, snapshot, mp4, sourceTime: video.currentTime };
            $('log').textContent = '';
            log(window.__result);
          },
        });
        if (params.has('child')) {
          // 실제 스크립트는 GM 저장소를 쓰지만, 시험 페이지에서는 같은 출처 BroadcastChannel로 흉내 낸다
          const bc = new BroadcastChannel('afterclip-bus');
          const bus = { send: (m) => bc.postMessage(m), listen: (fn) => bc.addEventListener('message', (e) => fn(e.data)) };
          frameBridge = createFrameBridge({ bus, manager, app: window.__app });
        }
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
    const { blob, info, snapshot } = await (manager ? manager.exportMp4() : direct.exportMp4());
    if (manager) info.managerStats = manager.stats;
    const mp4 = await inspectMp4(blob);
    window.__result = { info, snapshot, mp4, sourceTime: video.currentTime };
    log(window.__result);
    $('out').src = URL.createObjectURL(blob);
    status('완료');
  } catch (e) {
    log(`오류: ${e.stack || e}`);
    status('오류');
  }
};
