const GAP_TOL_US = 60_000; // 캡처 타임스탬프가 누적 샘플 시간보다 이만큼 앞서면 실제로 빠진 구간으로 본다
const JUMP_US = 1_000_000; // 이보다 크게 어긋나면 기준을 다시 잡는다
const MAX_FILL_US = 120_000_000; // 소리 공백을 무음으로 채우는 최대 길이. 이보다 길면 인코더를 새로 시작한다
const AHEAD_US = 1_500_000; // 소리가 녹화 시계보다 이만큼 앞서 나가면 그만큼 잘라낸다
const STUCK_MS = 1_500; // 재생 중인데 지금 트랙에서 이만큼 소리가 안 오면 다른 트랙으로 갈아탄다
const WATCHDOG_MS = 500;
// MediaStreamTrackProcessor 대기열 크기 (20ms 조각 기준 약 10초).
// 기본값(약 10조각)이면 페이지의 긴 작업(수백 ms) 동안 조각이 조용히 버려진다.
const QUEUE_CHUNKS = 500;

/**
 * video의 소리를 AudioData로 가져온다 (Chrome 경로).
 *
 * video.captureStream()의 오디오 트랙을 MediaStreamTrackProcessor로 읽는다.
 * - AudioWorklet이 필요 없어서 페이지 CSP에 막히지 않는다.
 * - createMediaElementSource와 달리 원본 소리 출력을 가로채지 않는다.
 *
 * 트랙 관리
 * - 영상 소스가 바뀌면(광고 → 본편, 다음 영상 등) Chrome은 스트림에 **새 소리 트랙을 추가**하고,
 *   이전 트랙은 끝내지 않은 채(live) 데이터만 끊는다. 그래서 새 트랙이 생기면 항상 그쪽으로 갈아탄다.
 * - 재생 중인데 지금 트랙에서 소리가 안 오면, 스트림의 다른 트랙으로 갈아탄다 (감시 타이머).
 *
 * 녹화 시각 계산
 * - 한 트랙 안에서 소리는 끊김 없이 이어진다고 보고, 위치는 **받은 샘플 수**로 이어 간다.
 * - 캡처 타임스탬프는 조각 단위 위치로 쓰지 않는다. 44.1kHz 트랙은 512샘플(11.6ms) 조각에
 *   20ms 단위로 끊긴 타임스탬프가 붙어 조각마다 ±20ms씩 흔들리기 때문이다.
 *   누적 샘플 시간보다 60ms 넘게 앞설 때만 "브라우저가 조각을 버렸다"고 보고 그만큼 무음을 채운다.
 * - 트랙을 새로 잡거나 재생이 다시 시작되면 직전 소리 바로 뒤에 이어 붙인다. 단, 소리가 끊긴 동안
 *   녹화 시계가 계속 흘러 1초 넘게 벌어졌으면 그 공백을 무음으로 채워 녹화 시계 위치까지 맞춘다.
 * - 시계가 멈춤 구간을 잘라내면(compress) 그 길이만큼 뒤이어 들어오는 소리를 버린다
 *   (멈춘 동안 대기열에 쌓였던 소리다).
 *
 * 인코더 입력
 * - Chrome AAC 인코더는 입력 타임스탬프의 점프를 무시하고 샘플 수로만 시간을 매긴다.
 *   그래서 빈 구간은 진짜 무음으로 채운다 (MP4 소리 트랙은 빈 구간을 표현하지 못한다).
 *   버퍼보다 긴 공백만 onDiscontinuity로 알려 인코더를 새로 시작하게 한다.
 * - 샘플레이트·채널 수는 첫 소리의 형식으로 고정한다. 이후 형식이 다른 소리는 변환해서 넣는다.
 *   (MP4 소리 트랙 하나는 형식을 중간에 바꿀 수 없고, 인코더도 다른 형식을 받으면 오류를 낸다)
 */
export class AudioTrackSource {
  static isSupported(video) {
    return typeof video.captureStream === 'function' && typeof MediaStreamTrackProcessor !== 'undefined';
  }

  constructor(video, clock, { onData, onError, onDiscontinuity, offsetUs = 0 }) {
    this.video = video;
    this.clock = clock;
    this.onData = onData;
    this.onError = onError;
    this.onDiscontinuity = onDiscontinuity;
    this.offsetUs = offsetUs;
    this.gapTolUs = GAP_TOL_US; // 이보다 크게 벌어지면 빠진 구간으로 보고 무음을 채운다 (경로마다 다름)

    this.running = false;
    this.stream = null;
    this.current = null; // { track, reader }
    this.target = null; // 인코더로 보낼 형식 { sampleRate, numberOfChannels }
    this.converter = null;
    this.nextTs = null; // 다음 샘플의 녹화 시각(µs)
    this.seg = null; // 이어지는 구간의 기준 { srcBase: 첫 캡처 타임스탬프, sampleUs: 그 뒤로 받은 샘플 시간 }
    this.trimDebtUs = 0; // 앞으로 버려야 할 소리 길이 (멈춤 구간 잘라내기)
    this.lastStallMs = clock.stats.stallMs;
    this.lastDataAt = 0;
    this.recentPeak = 0;
    this.stats = {
      received: 0,
      receivedMs: 0, // 실제로 받은 소리 길이
      skipped: 0, // 녹화 시계가 멈춰 있을 때 받은 조각
      srcGaps: 0, // 브라우저가 조각을 버린 것으로 보이는 곳
      srcGapMs: 0,
      silenceMs: 0, // 채운 무음
      trimmedMs: 0, // 버린 소리 (멈춘 동안 쌓인 소리 등)
      trackSwitches: 0, // 새 트랙으로 갈아탄 횟수
      stuckSwitches: 0, // 그중 소리가 안 와서 갈아탄 횟수
      discontinuities: 0, // 인코더를 새로 시작한 횟수
      formatChanges: 0, // 형식 변환이 필요했던 트랙 수
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.stream = this.video.captureStream();
    this.stream.addEventListener('addtrack', this.#onAddTrack);
    this.stream.addEventListener('removetrack', this.#onRemoveTrack);
    const tracks = this.stream.getAudioTracks();
    if (tracks.length) this.#attach(tracks.at(-1));
    this.watchdog = setInterval(this.#checkStuck, WATCHDOG_MS);
  }

  stop() {
    this.running = false;
    clearInterval(this.watchdog);
    this.stream?.removeEventListener('addtrack', this.#onAddTrack);
    this.stream?.removeEventListener('removetrack', this.#onRemoveTrack);
    this.#detach();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  /** 진단용 현재 상태 */
  diag() {
    const t = this.current?.track;
    return {
      attached: !!t,
      track: t ? { id: t.id.slice(0, 8), readyState: t.readyState, muted: t.muted, enabled: t.enabled } : null,
      streamAudioTracks: this.stream?.getAudioTracks().map((x) => `${x.id.slice(0, 8)}:${x.readyState}`) ?? [],
      lastDataAgoMs: this.lastDataAt ? Math.round(performance.now() - this.lastDataAt) : null,
      recentPeak: +this.recentPeak.toFixed(3), // 0이면 무음이 들어오고 있음
      target: this.target,
      elementMuted: this.video.muted,
      elementVolume: this.video.volume,
    };
  }

  #onAddTrack = (e) => {
    if (e.track.kind === 'audio') this.#attach(e.track);
  };

  #onRemoveTrack = (e) => {
    if (e.track === this.current?.track) this.#detach();
  };

  /** 재생 중인데 지금 트랙이 조용하면, 스트림에 있는 다른 live 트랙으로 갈아탄다 */
  #checkStuck = () => {
    if (!this.running || !this.clock.active) return;
    const quietMs = performance.now() - this.lastDataAt;
    if (this.current && quietMs < STUCK_MS) return;
    const candidates = this.stream.getAudioTracks().filter((t) => t.readyState === 'live' && t !== this.current?.track);
    if (!candidates.length) return;
    this.stats.stuckSwitches++;
    this.#attach(candidates.at(-1));
  };

  #detach() {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    cur.reader.cancel().catch(() => {});
    cur.track.stop(); // 우리 스트림의 복사본만 멈춘다 (원본 재생에는 영향 없음)
  }

  async #attach(track) {
    if (track === this.current?.track) return;
    if (this.current) this.stats.trackSwitches++;
    this.#detach();

    let processor;
    try {
      processor = new MediaStreamTrackProcessor({ track, maxBufferSize: QUEUE_CHUNKS });
    } catch {
      processor = new MediaStreamTrackProcessor({ track });
    }
    const me = { track, reader: processor.readable.getReader() };
    this.current = me;
    this.lastDataAt = performance.now(); // 감시 타이머가 바로 다시 갈아타지 않게
    this.seg = null; // 새 트랙은 타임스탬프 기준이 다르다
    this.converter = null;

    try {
      while (this.running && this.current === me) {
        const { value, done } = await me.reader.read();
        if (done) break;
        if (this.current !== me) {
          value.close();
          break;
        }
        this._handle(value);
      }
    } catch (e) {
      if (this.running && this.current === me) this.onError?.(e);
    }
    if (this.current === me) this.current = null; // 트랙이 끝남 → 다음 addtrack이나 감시 타이머에서 다시 붙는다
  }

  /** 조각 시작의 녹화 시각(µs) 추정. 여기서는 도착 시각 - 조각 길이 (ElementAudioSource는 더 정확히 계산) */
  _startOf(_data, durUs) {
    return this.clock.at() - durUs;
  }

  /** 소리 조각 하나를 녹화 시각에 맞춰 인코더로 보낸다 (data는 여기서 닫는다). ElementAudioSource도 이걸 쓴다 */
  _handle(data) {
    try {
      const frames = data.numberOfFrames;
      const rate = data.sampleRate;
      const durUs = (frames / rate) * 1e6;
      const src = data.timestamp;
      this.lastDataAt = performance.now();

      if (!this.clock.active) {
        this.stats.skipped++;
        this.seg = null; // 다시 재생되면 직전 소리 뒤에 이어 붙인다
        return;
      }
      this.stats.received++;
      this.stats.receivedMs += durUs / 1000;

      if (!this.target) {
        this.target = { sampleRate: rate, numberOfChannels: Math.min(2, data.numberOfChannels) };
      }
      if (!this.converter) {
        this.converter = new FormatConverter(rate, data.numberOfChannels, this.target);
        if (!this.converter.identity) this.stats.formatChanges++;
      }

      // 시계가 멈춤 구간을 잘라냈으면, 그만큼 뒤이어 오는 소리(멈춘 동안 쌓인 소리)를 버린다
      const stallMs = this.clock.stats.stallMs;
      if (stallMs !== this.lastStallMs) {
        this.trimDebtUs += (stallMs - this.lastStallMs) * 1000;
        this.lastStallMs = stallMs;
      }

      // 도착 시각 ≈ 이 조각의 시작 (흔들리므로 기준을 잡을 때와 큰 어긋남을 볼 때만 쓴다)
      const arrival = this._startOf(data, durUs) + this.offsetUs;
      if (!this.seg) {
        this.#anchor(arrival);
        this.seg = { srcBase: src, sampleUs: 0 };
      } else {
        const dev = src - (this.seg.srcBase + this.seg.sampleUs);
        if (Math.abs(dev) > JUMP_US) {
          // 타임스탬프 기준이 바뀌었거나 아주 길게 빠짐 → 기준을 다시 잡는다
          this.#anchor(arrival);
          this.seg = { srcBase: src, sampleUs: 0 };
        } else if (dev > this.gapTolUs) {
          // 브라우저가 조각을 버림 → 그 길이만큼 무음 (멈춤으로 버릴 몫이 있으면 거기서 먼저 뺀다)
          this.stats.srcGaps++;
          this.stats.srcGapMs += Math.round(dev / 1000);
          let gap = dev;
          const used = Math.min(gap, this.trimDebtUs);
          this.trimDebtUs -= used;
          gap -= used;
          if (gap > 0) this.#silence(gap);
          this.seg.sampleUs += dev;
        }
      }
      this.seg.sampleUs += durUs;

      // 소리가 녹화 시계보다 크게 앞서 나가면 그만큼 버린다 (정상이면 일어나지 않음)
      if (this.nextTs - arrival > AHEAD_US && this.trimDebtUs === 0) {
        this.trimDebtUs = this.nextTs - arrival;
      }

      let skip = 0; // 앞에서 버릴 샘플 수 (원본 샘플레이트 기준)
      if (this.trimDebtUs > 0) {
        skip = Math.min(frames, Math.round((this.trimDebtUs / 1e6) * rate));
        this.trimDebtUs = Math.max(0, this.trimDebtUs - (skip / rate) * 1e6);
        this.stats.trimmedMs += Math.round((skip / rate) * 1000);
        if (skip >= frames) return;
      }

      const n = frames - skip;
      const planes = [];
      for (let c = 0; c < data.numberOfChannels; c++) {
        const p = new Float32Array(n);
        data.copyTo(p, { planeIndex: c, format: 'f32-planar', frameOffset: skip, frameCount: n });
        planes.push(p);
      }
      let peak = 0;
      for (const v of planes[0]) peak = Math.max(peak, Math.abs(v));
      this.recentPeak = Math.max(peak, this.recentPeak * 0.95);

      const out = this.converter.process(planes);
      if (out[0].length) this.#emit(out, out[0].length);
    } finally {
      data.close();
    }
  }

  /**
   * 새 트랙이나 재생 재개 직후, 소리를 어디에 이어 붙일지 정한다.
   * 원칙은 직전 소리 바로 뒤. 소리가 끊긴 동안 녹화 시계가 1초 넘게 흘렀으면 시계 위치로 옮긴다.
   */
  #anchor(arrival) {
    if (this.nextTs === null) {
      this.nextTs = arrival;
      return;
    }
    const gap = arrival - this.nextTs;
    if (gap <= JUMP_US) return;
    // MP4 소리 트랙은 빈 구간을 표현하지 못한다 (묶으면 뒤 소리가 앞당겨짐) → 진짜 무음으로 채운다.
    // 버퍼보다 긴 공백이면 공백 앞의 소리는 어차피 버퍼에서 밀려나므로 인코더를 새로 시작한다.
    if (gap <= MAX_FILL_US) this.#silence(gap);
    else this.#discontinuity(arrival);
  }

  #silence(us) {
    const { sampleRate, numberOfChannels } = this.target;
    let frames = Math.round((us / 1e6) * sampleRate);
    this.stats.silenceMs += Math.round((frames / sampleRate) * 1000);
    while (frames > 0) {
      const n = Math.min(frames, sampleRate); // 1초씩 나눠 넣는다
      this.#emit(silencePlanes(numberOfChannels, n), n);
      frames -= n;
    }
  }

  /** 소리 타임라인이 크게 점프한다 → 인코더를 새로 시작하게 하고 그 위치부터 이어 간다 */
  #discontinuity(ts) {
    this.stats.discontinuities++;
    this.onDiscontinuity?.();
    this.nextTs = ts;
    this.converter?.reset();
  }

  #emit(planes, frames) {
    const { sampleRate, numberOfChannels } = this.target;
    const buf = new Float32Array(frames * numberOfChannels);
    for (let c = 0; c < numberOfChannels; c++) buf.set(planes[c], c * frames);
    const out = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: frames,
      numberOfChannels,
      timestamp: Math.round(this.nextTs),
      data: buf,
    });
    this.nextTs += (frames / sampleRate) * 1e6;
    try {
      this.onData(out);
    } finally {
      out.close();
    }
  }
}

function silencePlanes(channels, frames) {
  return Array.from({ length: channels }, () => new Float32Array(frames));
}

/**
 * 채널 수와 샘플레이트를 목표 형식으로 바꾼다.
 * 채널: 모노 → 스테레오는 복제, 3채널 이상 → 앞의 두 채널, 목표가 모노면 평균.
 * 샘플레이트: 조각 사이에 상태를 이어 가는 선형 보간 (리플레이 용도로는 충분한 품질).
 */
class FormatConverter {
  constructor(inRate, inChannels, target) {
    this.inChannels = inChannels;
    this.outChannels = target.numberOfChannels;
    this.ratio = inRate / target.sampleRate;
    this.identity = inRate === target.sampleRate && inChannels === target.numberOfChannels;
    this.reset();
  }

  reset() {
    this.pos = 0; // 다음 출력 샘플의 입력 위치 (이번 조각 기준, -1 이상)
    this.prev = null; // 직전 조각의 마지막 샘플 (채널별)
  }

  process(planes) {
    const mapped = this.#mapChannels(planes);
    if (this.ratio === 1) return mapped;

    const n = mapped[0].length;
    if (!n) return mapped;
    const prev = this.prev ?? mapped.map((p) => p[0]);
    const at = (c, i) => (i < 0 ? prev[c] : mapped[c][i]);
    const count = this.pos <= n - 1 ? Math.floor((n - 1 - this.pos) / this.ratio) + 1 : 0;
    const out = mapped.map(() => new Float32Array(count));
    for (let k = 0; k < count; k++) {
      const p = this.pos + k * this.ratio;
      const i = Math.floor(p);
      const f = p - i;
      for (let c = 0; c < out.length; c++) out[c][k] = at(c, i) * (1 - f) + at(c, i + 1) * f;
    }
    this.pos = this.pos + count * this.ratio - n;
    this.prev = mapped.map((p) => p[n - 1]);
    return out;
  }

  #mapChannels(planes) {
    if (this.inChannels === this.outChannels) return planes;
    if (this.outChannels === 2) return this.inChannels === 1 ? [planes[0], planes[0]] : [planes[0], planes[1]];
    // 목표가 모노: 평균
    const n = planes[0].length;
    const mono = new Float32Array(n);
    for (const p of planes) for (let i = 0; i < n; i++) mono[i] += p[i] / planes.length;
    return [mono];
  }
}
