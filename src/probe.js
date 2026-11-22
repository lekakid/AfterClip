import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  EncodedVideoPacketSource,
  EncodedPacket,
} from 'mediabunny';
import { findTargetVideo } from './detector.js';
import { toast } from './ui/toast.js';

const TAG = '[ReplayRecorder]';

// 해상도가 높은 순서대로 시도할 H.264 코덱 문자열
const AVC_CANDIDATES = ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42e01f'];

const even = (n) => Math.max(2, Math.floor(n / 2) * 2);

/** 1. API 존재 여부 */
function checkApis() {
  return {
    VideoFrame: typeof VideoFrame !== 'undefined',
    VideoEncoder: typeof VideoEncoder !== 'undefined',
    AudioEncoder: typeof AudioEncoder !== 'undefined',
    AudioData: typeof AudioData !== 'undefined',
    AudioWorkletNode: typeof AudioWorkletNode !== 'undefined',
    OffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    requestVideoFrameCallback: 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
  };
}

/** 2. 코덱 지원 여부 */
async function checkCodecs(width = 1920, height = 1080) {
  const result = { video: {}, audio: {} };
  if (typeof VideoEncoder !== 'undefined') {
    for (const codec of AVC_CANDIDATES) {
      for (const hw of ['prefer-hardware', 'no-preference']) {
        const cfg = { codec, width, height, bitrate: 8e6, framerate: 30, hardwareAcceleration: hw, avc: { format: 'avc' } };
        result.video[`${codec} ${hw}`] = await isSupported(VideoEncoder, cfg);
      }
    }
  }
  if (typeof AudioEncoder !== 'undefined') {
    result.audio['mp4a.40.2 (AAC)'] = await isSupported(AudioEncoder, {
      codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000,
    });
    result.audio['opus'] = await isSupported(AudioEncoder, {
      codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000,
    });
  }
  return result;
}

async function isSupported(Encoder, config) {
  try {
    return (await Encoder.isConfigSupported(config)).supported === true;
  } catch (e) {
    return `오류: ${e.name}`;
  }
}

/**
 * 소리 캡처 경로 점검 (Chrome 우선 경로).
 * video.captureStream()의 오디오 트랙을 MediaStreamTrackProcessor로 읽어 AudioData가 오는지,
 * 실제로 소리가 담겨 있는지(최대 진폭)를 본다. AudioWorklet이 필요 없는 경로다.
 * createMediaElementSource는 요소당 한 번만 가능하고 되돌릴 수 없어서 여기서는 존재 여부만 본다.
 */
async function checkAudioCapture(video) {
  const r = {
    muted: video.muted,
    volume: video.volume,
    captureStream: typeof video.captureStream === 'function',
    MediaStreamTrackProcessor: typeof MediaStreamTrackProcessor !== 'undefined',
    ScriptProcessorNode: typeof AudioContext !== 'undefined' && 'createScriptProcessor' in AudioContext.prototype,
  };
  if (!r.captureStream || !r.MediaStreamTrackProcessor) return r;

  let stream;
  try {
    stream = video.captureStream();
    const track = stream.getAudioTracks()[0];
    if (!track) {
      r.mstp = { ok: false, error: '오디오 트랙 없음' };
      return r;
    }
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    const timeout = new Promise((res) => setTimeout(() => res(null), 3000));
    let count = 0;
    let peak = 0;
    let first = null;
    while (count < 50) {
      const res = await Promise.race([reader.read(), timeout]);
      if (!res || res.done) break;
      const data = res.value;
      first ??= {
        format: data.format,
        sampleRate: data.sampleRate,
        numberOfChannels: data.numberOfChannels,
        numberOfFrames: data.numberOfFrames,
      };
      const buf = new Float32Array(data.numberOfFrames);
      data.copyTo(buf, { planeIndex: 0, format: 'f32-planar' });
      for (const s of buf) peak = Math.max(peak, Math.abs(s));
      data.close();
      count++;
    }
    reader.cancel().catch(() => {});
    r.mstp = count
      ? { ok: true, ...first, chunksRead: count, peak: +peak.toFixed(4), silent: peak === 0 }
      : { ok: false, error: 'AudioData가 오지 않음' };
  } catch (e) {
    r.mstp = { ok: false, error: `${e.name}: ${e.message}` };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
  return r;
}

/** 3. video 프레임 캡처 가능 여부 (교차 출처/DRM 판별) */
function checkFrameCapture(video) {
  try {
    const frame = new VideoFrame(video, { timestamp: 0 });
    const info = { ok: true, size: `${frame.displayWidth}x${frame.displayHeight}`, format: frame.format };
    frame.close();
    return info;
  } catch (e) {
    return { ok: false, error: `${e.name}: ${e.message}` };
  }
}

async function pickAvcConfig(width, height) {
  for (const codec of AVC_CANDIDATES) {
    for (const hw of ['prefer-hardware', 'no-preference']) {
      const cfg = {
        codec, width, height, bitrate: 6e6, framerate: 30,
        latencyMode: 'realtime', hardwareAcceleration: hw, avc: { format: 'avc' },
      };
      if ((await isSupported(VideoEncoder, cfg)) === true) return cfg;
    }
  }
  return null;
}

/**
 * 4. 실제 인코딩 시험: seconds초 동안 프레임을 인코딩하고 1초마다 키프레임 강제.
 *    인코딩된 조각을 Mediabunny로 MP4로 묶어 크기까지 확인한다.
 */
async function testEncodeAndMux(video, seconds = 3) {
  const width = even(video.videoWidth);
  const height = even(video.videoHeight);
  const config = await pickAvcConfig(width, height);
  if (!config) return { ok: false, error: `${width}x${height}에서 지원하는 H.264 설정 없음` };

  const chunks = []; // { chunk, meta }
  let encodeError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => chunks.push({ chunk, meta }),
    error: (e) => (encodeError = e),
  });
  encoder.configure(config);

  const stats = { frames: 0, dropped: 0, maxQueue: 0 };
  const captureError = await new Promise((resolve) => {
    let startMediaTime = null;
    let lastKeyTime = -Infinity;
    let done = false;
    const finish = (err = null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(err);
    };
    // 일시정지 상태면 콜백이 오지 않으므로 시간 제한을 둔다
    const timer = setTimeout(() => finish(stats.frames ? null : new Error('프레임이 오지 않음 (일시정지 상태?)')), (seconds + 3) * 1000);

    const onFrame = (_now, md) => {
      if (done) return;
      if (startMediaTime === null) startMediaTime = md.mediaTime;
      const t = md.mediaTime - startMediaTime;
      let frame;
      try {
        frame = new VideoFrame(video, { timestamp: Math.round(t * 1e6) });
      } catch (e) {
        return finish(e);
      }
      stats.maxQueue = Math.max(stats.maxQueue, encoder.encodeQueueSize);
      if (encoder.encodeQueueSize > 5) {
        stats.dropped++;
      } else {
        const keyFrame = t - lastKeyTime >= 1;
        if (keyFrame) lastKeyTime = t;
        encoder.encode(frame, { keyFrame });
        stats.frames++;
      }
      frame.close();
      if (t >= seconds) finish();
      else video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  });

  try {
    await encoder.flush();
  } catch (e) {
    encodeError ??= e;
  }
  encoder.close();

  const keyFrames = chunks.filter((c) => c.chunk.type === 'key').length;
  const bytes = chunks.reduce((s, c) => s + c.chunk.byteLength, 0);
  const result = {
    ok: !captureError && !encodeError && chunks.length > 0,
    config: `${config.codec} ${config.hardwareAcceleration} ${width}x${height}`,
    ...stats,
    chunks: chunks.length,
    keyFrames,
    encodedKB: Math.round(bytes / 1024),
    hasDecoderConfig: !!chunks[0]?.meta?.decoderConfig?.description,
    error: (captureError || encodeError) && `${(captureError || encodeError).name}: ${(captureError || encodeError).message}`,
  };
  if (!result.ok) return result;

  // Mediabunny로 MP4 묶기
  try {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const source = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(source);
    await output.start();
    for (let i = 0; i < chunks.length; i++) {
      const { chunk, meta } = chunks[i];
      await source.add(EncodedPacket.fromEncodedChunk(chunk), i === 0 ? meta : undefined);
    }
    await output.finalize();
    result.mp4KB = Math.round(target.buffer.byteLength / 1024);
    result.mp4Url = URL.createObjectURL(new Blob([target.buffer], { type: 'video/mp4' }));
  } catch (e) {
    result.ok = false;
    result.error = `MP4 묶기 실패 ${e.name}: ${e.message}`;
  }
  return result;
}

/** 5. AudioWorklet을 blob URL로 불러올 수 있는지 (페이지 CSP 영향 확인) */
async function checkAudioWorklet() {
  if (typeof AudioContext === 'undefined') return { ok: false, error: 'AudioContext 없음' };
  const ctx = new AudioContext();
  const code = `registerProcessor('rr-probe', class extends AudioWorkletProcessor { process() { return false; } });`;
  const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `${e.name}: ${e.message}` };
  } finally {
    URL.revokeObjectURL(url);
    ctx.close();
  }
}

export async function runProbe() {
  console.group(`${TAG} 환경 점검`);
  const report = { url: location.href, userAgent: navigator.userAgent };

  report.apis = checkApis();
  console.log('API 지원', report.apis);

  report.codecs = await checkCodecs();
  console.log('코덱 지원 (1920x1080 기준)');
  console.table(report.codecs.video);
  console.table(report.codecs.audio);

  report.audioWorklet = await checkAudioWorklet();
  console.log('AudioWorklet(blob URL)', report.audioWorklet);

  const video = findTargetVideo();
  if (!video) {
    report.video = { error: '재생 가능한 video 요소가 없음' };
  } else {
    report.video = {
      src: video.currentSrc.slice(0, 120),
      size: `${video.videoWidth}x${video.videoHeight}`,
      paused: video.paused,
      crossOrigin: video.crossOrigin,
      capture: checkFrameCapture(video),
    };
    if (report.video.capture.ok) {
      console.log('3초 인코딩 + MP4 묶기 시험 중... (영상이 재생 중이어야 함)');
      report.video.encode = await testEncodeAndMux(video);
    }
    console.log('소리 캡처 점검 중...');
    report.video.audio = await checkAudioCapture(video);
  }
  console.log('video', report.video);
  if (report.video.encode?.mp4Url) {
    console.log(`시험 MP4 (새 탭에서 열어 재생 확인): ${report.video.encode.mp4Url}`);
  }
  console.log('전체 결과 (복사용)', JSON.stringify(report, null, 2));
  console.groupEnd();

  const enc = report.video.encode;
  toast(
    [
      'ReplayRecorder 환경 점검 결과 (자세한 내용은 콘솔)',
      `VideoEncoder: ${report.apis.VideoEncoder ? 'O' : 'X'} / AudioEncoder: ${report.apis.AudioEncoder ? 'O' : 'X'}`,
      `AAC 인코딩: ${report.codecs.audio['mp4a.40.2 (AAC)'] === true ? 'O' : 'X'} / Opus: ${report.codecs.audio.opus === true ? 'O' : 'X'}`,
      `AudioWorklet(blob): ${report.audioWorklet.ok ? 'O' : 'X'}`,
      `프레임 캡처: ${report.video.capture ? (report.video.capture.ok ? 'O' : 'X ' + report.video.capture.error) : report.video.error}`,
      enc ? `인코딩/MP4: ${enc.ok ? `O (${enc.frames}프레임, 키프레임 ${enc.keyFrames}, ${enc.mp4KB}KB)` : 'X ' + enc.error}` : '',
      report.video.audio?.mstp
        ? `소리(captureStream+MSTP): ${report.video.audio.mstp.ok ? `O (${report.video.audio.mstp.sampleRate}Hz ${report.video.audio.mstp.numberOfChannels}ch, ${report.video.audio.mstp.silent ? '무음!' : '소리 있음'})` : 'X ' + report.video.audio.mstp.error}`
        : '',
    ].filter(Boolean).join('\n'),
    { duration: 15000 },
  );
  return report;
}
