import { EncodedPacket } from 'mediabunny';
import { openGraph, waitGesture } from './element-graph.js';
import { WebmOpusParser } from './webm-opus.js';

const MIME = 'audio/webm;codecs=opus';
const TIMESLICE_MS = 200;
const BITRATE = 128_000;
const WARMUP_CHUNKS = 4; // 이만큼 조각을 받아 도착 지연을 가늠한 뒤에 소리를 놓기 시작한다
const TOL_US = 40_000; // 소리 위치가 녹화 시계와 이보다 크게 어긋나면 무음을 채우거나 소리를 버려 맞춘다
const MAX_FILL_US = 120_000_000; // 이보다 긴 공백은 채우지 않고 건너뛴다
const MAX_GAIN = 20; // 볼륨 되돌리기 최대 배율 (볼륨 0.05 이하는 더 키우지 않는다)
const PEAK_MS = 250;
const DEFAULT_LATENCY_MS = 40; // 출력 지연을 알 수 없을 때 (Firefox에서 잰 outputLatency 약 40ms)

/**
 * video의 소리를 MediaRecorder로 Opus 녹음해 인코딩된 패킷으로 내놓는다 (Firefox 기본 경로).
 *
 * 왜 이 경로인가
 * - Firefox에는 MediaStreamTrackProcessor가 없다. ScriptProcessor(메인 스레드)로 받으면 페이지가 바쁠 때
 *   소리가 빠지는데, playbackTime은 출력 쪽 시각이라 빠진 것을 알려 주지 않아 싱크가 수백 ms씩 어긋났다.
 * - MediaRecorder는 오디오 스레드에서 인코딩하므로 메인 스레드가 바빠도 소리가 빠지지 않는다
 *   (250ms 긴 작업이 400ms마다 있어도 삐 소리 간격 1.000초 그대로).
 *
 * 연결
 * - 기본: 요소의 캡처 스트림(captureStream/mozCaptureStream) 소리 트랙 → MediaRecorder.
 *   볼륨·음소거가 적용되기 전 소리라 페이지가 음소거해도 원래 크기로 녹음된다 (Chrome captureStream 경로와 같게).
 *   Web Audio를 거치지 않으므로 자동 재생 정책(사용자 동작 전 AudioContext 정지)과 상관없이 바로 녹음하고,
 *   원래 소리 출력도 건드리지 않는다 (Firefox: 캡처해도 출력 크기 그대로. createMediaElementSource를 붙이면
 *   요소 볼륨이 곡선 대신 선형으로 적용돼 페이지 소리가 커진다).
 *   소스가 바뀌어 새 소리 트랙이 생기면 녹음기를 새 트랙으로 다시 시작한다.
 * - 예비(캡처 스트림을 못 쓸 때): createMediaElementSource 그래프(요소당 한 번) → GainNode → MediaStreamDestination.
 *   이 소리는 볼륨이 적용된 뒤라 GainNode로 1/볼륨만큼 되돌린다. 음소거면 무음이 녹음된다.
 * - 녹음은 재생과 상관없이 계속 흐른다. 패킷마다 도착 시각(+ 출력 지연)으로 벽시계 시각을 정하고,
 *   재생 시계의 구간 기록(clock.mapWall)으로 녹화 시간에 놓는다. 시계가 멈춰 있던 때의 패킷은 버린다.
 * - MP4 소리 트랙은 빈 구간을 표현하지 못하므로 패킷은 빈틈없이 이어 붙이고,
 *   녹화 시계와 TOL_US 넘게 벌어지면 무음 패킷을 채우거나 패킷을 버려 맞춘다.
 *
 * 세션에서는 소리 소스이자 인코더다 (encoderView()).
 */
export class RecorderAudioSource {
  static isSupported() {
    return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(MIME)
      && typeof AudioContext !== 'undefined' && typeof AudioContext.prototype.createMediaStreamDestination === 'function';
  }

  constructor(video, clock, { onPacket, onError, offsetUs = 0 }) {
    this.video = video;
    this.clock = clock;
    this.onPacket = onPacket;
    this.onError = onError;
    this.offsetUs = offsetUs;
    this.running = false;
    this.node = null; // 기본: { kind: 'capture', stream, track, rec } / 예비: { kind: 'element', graph, gain, analyser, dest, rec }
    this.gen = 0; // 녹음기를 시작한 횟수 (이전 녹음기의 늦은 조각은 버린다)
    this.latencyMs = DEFAULT_LATENCY_MS;
    this.parser = null;
    this.codec = null;
    this.decoderConfig = null;
    this.lastError = null;
    this.failed = false;
    this.cancelWait = null;
    this.silent = null; // 공백을 채울 무음 Opus 패킷 { data, duration }
    this.recentPeak = 0;
    this.stats = {
      received: 0, // 받은 패킷
      receivedMs: 0,
      skipped: 0, // 녹화 시계가 멈춰 있던 때의 패킷 (버림)
      silenceMs: 0, // 녹화 시계보다 뒤처져 채운 무음
      trimmedMs: 0, // 녹화 시계보다 앞서 버린 소리
      chunks: 0,
      bytes: 0,
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.#connect().catch((e) => this.#fail(e));
  }

  stop() {
    this.running = false;
    this.cancelWait?.();
    this.cancelWait = null;
    clearInterval(this.peakTimer);
    const n = this.node;
    this.node = null;
    if (!n) return;
    stopRecorder(n.rec);
    if (n.kind === 'capture') {
      n.stream.removeEventListener('addtrack', this.onAddTrack);
      for (const t of n.stream.getTracks()) t.stop();
      return;
    }
    this.video.removeEventListener('volumechange', this.onVolume);
    try {
      n.graph.src.disconnect(n.gain);
    } catch {
      // 이미 끊김
    }
    n.gain.disconnect();
  }

  /** 저장 직전: 녹음기에 쌓인 소리를 바로 내보내게 한다 */
  flush() {
    try {
      if (this.node?.rec?.state === 'recording') this.node.rec.requestData();
    } catch {
      // 무시
    }
  }

  /** 세션이 소리 인코더 자리에 쓰는 모양 (AudioEncoderWrapper와 같은 이름) */
  encoderView() {
    const self = this;
    return {
      get codec() {
        return self.codec;
      },
      get decoderConfig() {
        return self.decoderConfig;
      },
      get state() {
        if (self.failed) return 'failed';
        if (self.node && !self.node.rec) return 'waiting-track';
        return self.node?.rec.state ?? (self.cancelWait ? 'waiting-gesture' : 'idle');
      },
      get stats() {
        return { chunks: self.stats.chunks, bytes: self.stats.bytes, laced: self.parser?.stats.laced ?? 0 };
      },
      get lastError() {
        return self.lastError;
      },
      restart() {}, // 타임라인은 이 클래스가 직접 맞춘다
      close: () => this.stop(),
    };
  }

  diag() {
    const n = this.node;
    const g = n?.kind === 'element' ? n.graph : null;
    return {
      path: 'recorder',
      attached: !!n,
      input: n?.kind ?? null, // capture: 캡처 스트림(볼륨·음소거 적용 전), element: Web Audio 그래프(적용 뒤)
      recorders: this.gen, // 녹음기를 시작한 횟수 (소리 트랙이 바뀌면 늘어남)
      waitingGesture: !!this.cancelWait,
      contextState: g?.ctx.state ?? null,
      recorderState: n ? (n.rec?.state ?? 'waiting-track') : null,
      lastDataAgoMs: this.lastDataAt ? Math.round(performance.now() - this.lastDataAt) : null,
      recentPeak: g ? +this.recentPeak.toFixed(3) : null, // 예비 경로에서만 잰다 (볼륨을 되돌린 뒤의 크기)
      gain: g ? +n.gain.gain.value.toFixed(2) : null,
      arrivalLagMs: this.wallBase === undefined ? null : +this.lastArrivalLag.toFixed(1), // 마지막 조각이 가장 빨랐던 조각보다 늦게 온 시간
      latencyMs: +this.latencyMs.toFixed(1), // 소리를 이만큼 늦춰 놓는다 (출력 지연)
      elementMuted: this.video.muted,
      elementVolume: this.video.volume,
    };
  }

  async #connect() {
    this.silent ??= await makeSilentPacket(2).catch(() => null);
    if (!this.running) return;
    const stream = openCapture(this.video);
    if (stream) this.#connectCapture(stream);
    else await this.#connectGraph();
  }

  /** 기본: 캡처 스트림 소리 트랙을 바로 녹음한다 */
  #connectCapture(stream) {
    const n = { kind: 'capture', stream, track: null, rec: null };
    this.node = n;
    const use = (track) => {
      if (this.node !== n || track === n.track || track.readyState !== 'live') return;
      stopRecorder(n.rec);
      n.track = track;
      n.rec = this.#startRecorder(new MediaStream([track]));
    };
    this.onAddTrack = (e) => {
      if (e.track.kind === 'audio') use(e.track);
    };
    stream.addEventListener('addtrack', this.onAddTrack);
    const first = stream.getAudioTracks().find((t) => t.readyState === 'live');
    if (first) use(first); // 없으면(메타데이터 전, 소리 없는 영상) 트랙이 생길 때 시작
    outputLatencyMs().then((ms) => {
      if (ms !== null) this.latencyMs = ms;
    });
  }

  /** 예비: Web Audio 그래프의 소리(볼륨 적용 뒤)를 1/볼륨만큼 되돌려 녹음한다 */
  async #connectGraph() {
    const graph = await openGraph(this.video, () => this.running);
    if (!this.running) return;
    if (!graph) {
      // 아직 연결하지 않았으므로 원래 소리는 그대로 나온다. 사용자가 페이지를 누르면 다시 시도한다
      this.cancelWait ??= waitGesture(() => {
        this.cancelWait = null;
        if (this.running) this.#connectGraph().catch((e) => this.#fail(e));
      });
      return;
    }
    const { ctx } = graph;
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    const dest = ctx.createMediaStreamDestination();
    dest.channelCount = 2;
    graph.src.connect(gain);
    gain.connect(dest);
    gain.connect(analyser);
    this.onVolume = () => {
      gain.gain.value = this.video.muted ? 1 : Math.min(MAX_GAIN, 1 / Math.max(this.video.volume, 1 / MAX_GAIN));
    };
    this.onVolume();
    this.video.addEventListener('volumechange', this.onVolume);
    // 그래프에서 나온 소리는 outputLatency 뒤에 들린다
    this.latencyMs = ((ctx.outputLatency ?? 0) + (ctx.baseLatency ?? 0)) * 1000 || DEFAULT_LATENCY_MS;
    const rec = this.#startRecorder(dest.stream);
    this.node = { kind: 'element', graph, gain, analyser, dest, rec };

    const buf = new Float32Array(analyser.fftSize);
    this.peakTimer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      this.recentPeak = Math.max(peak, this.recentPeak * 0.9);
    }, PEAK_MS);
  }

  /**
   * 녹음기를 시작한다. 새 녹음기는 녹음 시각이 0초부터 다시 시작하므로 도착 지연 가늠부터 다시 하고,
   * 다음 패킷은 녹화 시계 위치에 맞춘다 (nextTs는 이어 간다).
   */
  #startRecorder(stream) {
    const gen = ++this.gen;
    const rec = new MediaRecorder(stream, { mimeType: MIME, audioBitsPerSecond: BITRATE });
    this.parser = new WebmOpusParser();
    this.pending = []; // 도착 지연을 가늠하는 동안 모아 두는 패킷
    this.warmup = 0;
    this.wallBase = undefined; // 녹음 시각 0초의 벽시계 시각 추정 (ms, 가장 덜 늦게 도착한 조각 기준)
    this.broken = true; // 시계가 멈췄다가 다시 흐르는 중 (다음 패킷은 녹화 시계 위치로 맞춘다)
    this.nextTs ??= null; // 다음 패킷을 놓을 녹화 시각 (µs)
    rec.ondataavailable = (e) => {
      const arrival = performance.now();
      e.data.arrayBuffer().then((ab) => {
        if (gen === this.gen) this.#onChunk(new Uint8Array(ab), arrival);
      }).catch((err) => this.#fail(err));
    };
    rec.onerror = (e) => this.#fail(e.error ?? new Error('MediaRecorder 오류'));
    rec.start(TIMESLICE_MS);
    return rec;
  }

  #onChunk(bytes, arrival) {
    if (!this.running) return;
    this.lastDataAt = arrival;
    this.stats.chunks++;
    this.stats.bytes += bytes.length;
    const packets = this.parser.push(bytes);
    if (!this.decoderConfig && this.parser.codecPrivate) {
      this.codec = 'opus';
      this.decoderConfig = {
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: this.parser.channels ?? 2,
        description: this.parser.codecPrivate,
      };
    }
    if (!packets.length) return;
    // 이 조각의 끝(녹음 시각)이 arrival에 도착했다 → 녹음 0초의 벽시계 시각은 arrival - 끝 이하.
    // 가장 작은 값(가장 덜 늦게 도착한 때)을 기준으로 삼아 메인 스레드 지연에 흔들리지 않게 한다
    const end = packets.at(-1).time + packets.at(-1).duration;
    const cand = arrival - end * 1000;
    this.lastArrivalLag = this.wallBase === undefined ? 0 : cand - this.wallBase;
    this.wallBase = Math.min(this.wallBase ?? Infinity, cand);

    if (this.pending) {
      this.pending.push(...packets);
      if (++this.warmup < WARMUP_CHUNKS) return;
      const held = this.pending;
      this.pending = null;
      for (const p of held) this.#place(p);
      return;
    }
    for (const p of packets) this.#place(p);
  }

  /** 패킷 하나를 녹화 시간에 놓는다 */
  #place(p) {
    this.stats.received++;
    this.stats.receivedMs += p.duration * 1000;
    // 소리는 출력 지연 뒤에 들린다. 영상은 화면에 보인 시각 기준이므로 들린 시각에 맞춘다
    const r = this.clock.mapWall(this.wallBase + p.time * 1000 + this.latencyMs);
    if (r === null) {
      // 녹화 시계가 멈춰 있던 때 (일시정지, 탐색, 탭 숨김, 잘라낸 멈춤 구간)
      this.stats.skipped++;
      this.broken = true;
      return;
    }
    const at = r + this.offsetUs;
    const durUs = p.duration * 1e6;
    if (this.nextTs === null) this.nextTs = at;
    const dev = at - this.nextTs;
    if (dev > TOL_US || (this.broken && dev > 0)) {
      // 녹화 시계보다 뒤처짐 → 무음으로 채운다 (다시 흐르기 시작한 직후에는 작은 차이도 바로 맞춘다)
      if (dev <= MAX_FILL_US) this.#fillSilence(dev);
      else this.nextTs = at;
    } else if (dev < -TOL_US || (this.broken && dev < -durUs)) {
      // 녹화 시계보다 앞섬 → 이 패킷을 버린다
      this.stats.trimmedMs += Math.round(durUs / 1000);
      return;
    }
    this.broken = false;
    this.#emit(p.data, p.duration);
  }

  #fillSilence(us) {
    const s = this.silent;
    if (!s) {
      this.nextTs += us; // 무음 패킷이 없으면 빈 구간으로 둔다 (묶을 때 앞당겨질 수 있음)
      return;
    }
    let left = us;
    while (left >= s.duration * 1e6 / 2) {
      this.#emit(s.data, s.duration);
      this.stats.silenceMs += Math.round(s.duration * 1000);
      left -= s.duration * 1e6;
    }
  }

  #emit(data, duration) {
    const packet = new EncodedPacket(data, 'key', this.nextTs / 1e6, duration);
    this.nextTs += duration * 1e6;
    this.onPacket(packet);
  }

  #fail(e) {
    if (this.failed || !this.running) return;
    this.failed = true;
    this.lastError = e;
    this.stop();
    this.onError?.(e);
  }
}

/** 요소의 캡처 스트림. 쓸 수 없으면 null */
function openCapture(video) {
  const fn = video.captureStream ?? video.mozCaptureStream;
  if (typeof fn !== 'function') return null;
  try {
    return fn.call(video);
  } catch {
    return null;
  }
}

function stopRecorder(rec) {
  if (!rec) return;
  rec.ondataavailable = null;
  rec.onerror = null;
  try {
    if (rec.state !== 'inactive') rec.stop();
  } catch {
    // 이미 멈춤
  }
}

let latencyPromise = null;
/**
 * 기기의 소리 출력 지연(ms). 잠깐 AudioContext를 열어 outputLatency를 읽고 닫는다 (아무것도 연결하지 않음).
 * 자동 재생 정책으로 컨텍스트가 돌지 않으면 알 수 없어 null (다음 세션에서 다시 시도).
 */
function outputLatencyMs() {
  latencyPromise ??= (async () => {
    if (typeof AudioContext === 'undefined') return null;
    const ctx = new AudioContext();
    try {
      if (ctx.state !== 'running') {
        await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
      }
      if (ctx.state !== 'running') return null;
      await new Promise((r) => setTimeout(r, 200)); // 출력이 열린 뒤에 값이 정해진다
      const ms = ((ctx.outputLatency ?? 0) + (ctx.baseLatency ?? 0)) * 1000;
      return ms > 0 ? ms : null;
    } finally {
      ctx.close().catch(() => {});
    }
  })().catch(() => null);
  return latencyPromise.then((ms) => {
    if (ms === null) latencyPromise = null;
    return ms;
  });
}

/** 공백을 채울 무음 Opus 패킷 하나 (WebCodecs로 무음을 인코딩해 안정된 뒤쪽 패킷을 쓴다) */
async function makeSilentPacket(channels) {
  if (typeof AudioEncoder === 'undefined') return null;
  const packets = [];
  const enc = new AudioEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({ data, duration: (chunk.duration ?? 20_000) / 1e6 });
    },
    error: () => {},
  });
  enc.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: channels, bitrate: 32_000 });
  const frames = 48000 / 2;
  enc.encode(new AudioData({
    format: 'f32-planar',
    sampleRate: 48000,
    numberOfFrames: frames,
    numberOfChannels: channels,
    timestamp: 0,
    data: new Float32Array(frames * channels),
  }));
  await enc.flush();
  enc.close();
  return packets.at(-2) ?? packets.at(-1) ?? null;
}
