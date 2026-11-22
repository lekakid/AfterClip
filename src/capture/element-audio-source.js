import { AudioTrackSource } from './audio-source.js';

// ScriptProcessor 조각 크기 (최대값, 48kHz에서 약 341ms). ScriptProcessor는 메인 스레드에서 두 버퍼를 번갈아 쓰므로
// 메인 스레드가 조각 길이보다 오래 멈추면 소리가 덮어써져 사라진다. 2048(43ms)이면 250ms짜리 긴 작업마다
// 소리가 빠져 삐 소리의 절반이 사라졌다. 늦게 들어오는 만큼은 위치를 playbackTime으로 정하므로 싱크와는 상관없다
const BLOCK = 16384;
const RESUME_WAIT_MS = 500;

/**
 * video마다 한 번만 만드는 Web Audio 연결 { ctx, src }.
 * createMediaElementSource는 요소마다 한 번만 부를 수 있고, 한 번 연결하면 그 요소의 소리는
 * 영원히 이 그래프를 거쳐서 나온다. 그래서 세션이 끝나도 src → destination 연결은 남겨 둔다.
 */
const graphs = new WeakMap();

/**
 * video의 소리를 AudioData로 가져온다 (Firefox 경로: MediaStreamTrackProcessor가 없는 브라우저).
 *
 * createMediaElementSource → ScriptProcessor로 소리를 받는다. 원래 소리는 src → destination으로 그대로 내보낸다.
 * - AudioWorklet은 쓰지 않는다 (YouTube 등은 CSP 때문에 blob URL 모듈을 불러올 수 없다).
 * - 공백 채우기, 형식 변환은 AudioTrackSource와 같다. 캡처 타임스탬프 대신 playbackTime을 쓴다.
 *   메인 스레드가 늦어 조각이 빠지면 playbackTime이 건너뛰므로 같은 방식으로 무음을 채운다.
 * - 조각의 녹화 시각은 도착 시각 기준이되, 메인 스레드 때문에 늦게 도착한 만큼은 playbackTime으로 걸러 낸다 (_startOf).
 *
 * 주의
 * - AudioContext가 돌지 않는 상태(자동 재생 정책으로 suspended)에서 요소를 연결하면 원래 소리가 끊긴다.
 *   그래서 컨텍스트가 실제로 돌 때만 연결하고, 아니면 사용자가 페이지를 누를 때까지 기다린다.
 * - 이 경로의 소리는 요소의 볼륨·음소거가 적용된 뒤의 소리다 (음소거하면 무음이 녹화된다).
 */
export class ElementAudioSource extends AudioTrackSource {
  static isSupported() {
    return typeof AudioContext !== 'undefined' && typeof AudioContext.prototype.createScriptProcessor === 'function'
      && typeof AudioData !== 'undefined';
  }

  constructor(...args) {
    super(...args);
    // playbackTime은 캡처 트랙 타임스탬프와 달리 흔들리지 않는다. Chromium에서는 받은 샘플이 playbackTime보다
    // 조금씩(초당 약 5ms) 모자라서, 60ms 기준이면 싱크가 0 → -60ms로 톱니처럼 어긋났다. 작은 차이도 바로 채운다
    this.gapTolUs = 5_000;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.#connect().catch((e) => {
      if (this.running) this.onError?.(e);
    });
  }

  stop() {
    this.running = false;
    this.#stopWaiting();
    const n = this.node;
    this.node = null;
    if (!n) return;
    n.proc.onaudioprocess = null;
    try {
      n.graph.src.disconnect(n.proc);
    } catch {
      // 이미 끊김
    }
    n.proc.disconnect();
  }

  diag() {
    const g = graphs.get(this.video);
    return {
      path: 'element',
      attached: !!this.node,
      waitingGesture: !!this.waitHandler,
      contextState: g?.ctx.state ?? null,
      contextRate: g?.ctx.sampleRate ?? null,
      lastDataAgoMs: this.lastDataAt ? Math.round(performance.now() - this.lastDataAt) : null,
      recentPeak: +this.recentPeak.toFixed(3),
      target: this.target,
      elementMuted: this.video.muted,
      elementVolume: this.video.volume,
    };
  }

  async #connect() {
    let graph = graphs.get(this.video);
    if (!graph) {
      const ctx = new AudioContext();
      if (ctx.state !== 'running') {
        await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, RESUME_WAIT_MS))]);
      }
      if (ctx.state !== 'running') {
        // 아직 연결하지 않았으므로 원래 소리는 그대로 나온다. 사용자가 페이지를 누르면 다시 시도한다
        ctx.close().catch(() => {});
        if (this.running) this.#waitGesture();
        return;
      }
      if (!this.running) {
        ctx.close().catch(() => {});
        return;
      }
      const src = ctx.createMediaElementSource(this.video); // 페이지가 이미 연결한 요소면 InvalidStateError
      src.connect(ctx.destination); // 원래 소리는 그대로 들리게
      graph = { ctx, src };
      graphs.set(this.video, graph);
    }
    if (!this.running) return;
    if (graph.ctx.state !== 'running') graph.ctx.resume().catch(() => {});

    const proc = graph.ctx.createScriptProcessor(BLOCK, 2, 2);
    graph.src.connect(proc);
    // ScriptProcessor는 출력에 연결되어 있어야 돈다. 출력 버퍼는 건드리지 않으므로 무음이 더해질 뿐이다
    proc.connect(graph.ctx.destination);
    proc.onaudioprocess = (e) => this.#onProcess(e);
    this.node = { graph, proc };
  }

  /**
   * 조각 시작의 녹화 시각. 원칙은 AudioTrackSource와 같은 "도착 시각 - 조각 길이"지만,
   * 조각이 길어(341ms) 메인 스레드가 바쁘면 도착이 그만큼 더 늦는다. 그래서 playbackTime을 벽시계로 바꾼 값과
   * 도착 시각의 차이 중 가장 작은 값(가장 덜 늦게 도착한 때)을 기준 지연으로 삼아 흔들림을 없앤다.
   * (playbackTime과 실제 소리 시각의 관계는 브라우저 내부 버퍼링에 따라 달라서 이론값으로 맞추지 않는다:
   *  Chromium에서 [playbackTime - 2×길이]로 계산하면 소리가 0.2초 늦게 담겼다)
   */
  _startOf(data, durUs) {
    const ts = this.node?.graph.ctx.getOutputTimestamp?.();
    if (!ts?.performanceTime) return super._startOf(data, durUs);
    const now = performance.now();
    const pWall = ts.performanceTime + data.timestamp / 1000 - ts.contextTime * 1000; // playbackTime의 벽시계 시각
    this.minLagMs = Math.min(this.minLagMs ?? Infinity, now - pWall);
    return this.clock.at(pWall + this.minLagMs - durUs / 1000);
  }

  #onProcess(e) {
    if (!this.running) return;
    const input = e.inputBuffer;
    const frames = input.length;
    const channels = input.numberOfChannels;
    const buf = new Float32Array(frames * channels);
    for (let c = 0; c < channels; c++) buf.set(input.getChannelData(c), c * frames);
    let data;
    try {
      data = new AudioData({
        format: 'f32-planar',
        sampleRate: input.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round(e.playbackTime * 1e6),
        data: buf,
      });
    } catch (err) {
      this.onError?.(err);
      this.stop();
      return;
    }
    this._handle(data);
  }

  #waitGesture() {
    if (this.waitHandler) return;
    this.waitHandler = () => {
      this.#stopWaiting();
      if (this.running) this.#connect().catch((e) => this.running && this.onError?.(e));
    };
    for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, this.waitHandler, true);
  }

  #stopWaiting() {
    if (!this.waitHandler) return;
    for (const t of ['pointerdown', 'keydown']) window.removeEventListener(t, this.waitHandler, true);
    this.waitHandler = null;
  }
}
