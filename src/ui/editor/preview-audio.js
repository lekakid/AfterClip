const TAG = '[AfterClip]';
const LEAD = 0.12; // 재생을 누른 뒤 첫 소리까지 (그동안 디코딩해 예약한다)
const AHEAD = 1.5; // 지금 들리는 곳보다 이만큼 앞까지 디코딩해 예약해 둔다 (5분 녹화를 한꺼번에 풀면 약 115MB)
const BATCH = 0.25; // 디코딩한 조각(AAC 21ms)을 이만큼 모아 한 번에 예약한다 (조각마다 예약하면 이음매가 많다)
const WARMUP = 0.1; // 시작 위치보다 이만큼 앞 패킷부터 디코딩한다 (디코더 예열, 앞부분은 잘라 냄)

/**
 * 편집 창 미리보기 소리: 잡아 둔 소리 패킷(AAC·Opus)을 AudioDecoder로 풀어 AudioContext로 재생한다.
 * 재생할 때만 지금 위치 앞쪽을 조금씩 디코딩해 패킷 시각대로 예약한다. 영상은 now()(지금 들리는 소리의 시각)에 맞춰 그린다.
 * AudioContext는 사용자 동작(재생 버튼·Space) 안에서 만들고 깨운다 (자동 재생 정책).
 * 시각은 클립 시작(첫 영상 키프레임)을 0으로 한 초 단위다.
 */
export class ClipAudio {
  /** 이 녹화의 소리를 미리 들을 수 있는지. 안 되면 이유 */
  static async check(clip) {
    if (!clip.audioConfig || !clip.audio.length) return '녹화에 소리가 없음';
    if (typeof AudioDecoder === 'undefined' || typeof AudioContext === 'undefined') return '이 브라우저는 소리 디코딩(WebCodecs AudioDecoder)을 지원하지 않음';
    try {
      const { supported } = await AudioDecoder.isConfigSupported(decoderConfig(clip));
      return supported ? null : `이 브라우저는 ${clip.audioConfig.codec} 소리를 디코딩할 수 없음`;
    } catch (e) {
      return `소리 디코더 설정 확인 실패: ${e.message}`;
    }
  }

  /** @param {{ onError?: (e: Error) => void }} [opts] 디코딩 오류 (그 뒤로는 소리 없이 재생) */
  constructor(clip, { onError = () => {} } = {}) {
    this.config = decoderConfig(clip);
    this.packets = clip.audio;
    this.base = clip.video[0].timestamp;
    this.onError = onError;
    this.muted = false;
    this.volume = 1; // 0~1
    this.failed = null;
    this.ctx = null;
    this.out = null; // 모든 소리가 지나는 GainNode (볼륨·음소거)
    this.run = null;
    this.stats = { batches: 0, late: 0, decoded: 0 };
  }

  get usable() {
    return !this.failed;
  }

  /** 사용자 동작 안에서 부른다: AudioContext를 만들고 깨운다 */
  prime() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.connect(this.ctx.destination);
      this.#applyGain();
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = muted;
    this.#applyGain();
  }

  /** @param {number} volume 0~1 */
  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.#applyGain();
  }

  #applyGain() {
    if (this.out) this.out.gain.value = this.muted ? 0 : this.volume;
  }

  /** from초부터 until초 앞까지 재생을 시작한다 (prime() 뒤) */
  start(from, until) {
    this.stop();
    const ctx = this.ctx;
    const dec = new AudioDecoder({
      output: (d) => this.#onData(run, d),
      error: (e) => {
        if (this.run !== run) return;
        console.warn(TAG, '미리보기 소리 디코딩 오류', e);
        this.failed = e;
        this.stop();
        this.onError(e);
      },
    });
    dec.configure(this.config);
    const run = { from, until, startAt: ctx.currentTime + LEAD, dec, sources: new Set(), batch: null, next: 0, fed: false };
    // 시작보다 조금 앞 패킷부터
    let i = 0;
    while (i < this.packets.length && this.packets[i].timestamp - this.base < from - WARMUP) i++;
    run.next = i;
    this.run = run;
    this.feed(from);
  }

  /**
   * 지금 스피커에서 나는 소리의 클립 시각. 재생 중이 아니면 null.
   * getOutputTimestamp()는 출력 지연까지 반영한 시각이라 currentTime보다 실제로 들리는 때에 가깝다.
   * 소리가 시작되기 전(LEAD 동안)은 from보다 작은 값이다.
   */
  now() {
    const run = this.run;
    if (!run) return null;
    const ctx = this.ctx;
    let t = ctx.currentTime - (ctx.baseLatency || 0) - (ctx.outputLatency || 0);
    const ots = ctx.getOutputTimestamp?.();
    if (ots?.performanceTime > 0) t = Math.min(ctx.currentTime, ots.contextTime + (performance.now() - ots.performanceTime) / 1000);
    return run.from + (t - run.startAt);
  }

  /** 예약할 것이 남아 있지 않은지 (끝까지 디코딩해 다 재생함) */
  get idle() {
    return !this.run || (this.run.fed && !this.run.batch && !this.run.sources.size && !this.run.dec.decodeQueueSize);
  }

  /** mediaNow 앞쪽 AHEAD초까지 디코더에 넣는다 (재생 중 계속 부른다) */
  feed(mediaNow) {
    const run = this.run;
    if (!run || run.fed) return;
    try {
      while (run.next < this.packets.length) {
        const p = this.packets[run.next];
        const t = p.timestamp - this.base;
        if (t >= run.until) break;
        if (t > mediaNow + AHEAD) return;
        run.dec.decode(new EncodedAudioChunk({
          type: 'key',
          timestamp: Math.round(p.timestamp * 1e6),
          duration: Math.round(p.duration * 1e6),
          data: p.data,
        }));
        run.next++;
      }
      run.fed = true;
      run.dec.flush().then(() => {
        if (this.run === run) this.#flushBatch(run);
      }, () => {});
    } catch (e) {
      this.failed = e;
      this.stop();
      this.onError(e);
    }
  }

  #onData(run, d) {
    try {
      if (this.run !== run) return;
      this.stats.decoded++;
      const ts = d.timestamp / 1e6 - this.base;
      const b = run.batch;
      // 이어지지 않거나 형식이 다르면 모은 것을 먼저 예약한다
      if (b && (Math.abs(b.t + b.frames / b.rate - ts) > 0.002 || b.rate !== d.sampleRate || b.channels.length !== d.numberOfChannels)) this.#flushBatch(run);
      run.batch ??= { t: ts, rate: d.sampleRate, frames: 0, channels: Array.from({ length: d.numberOfChannels }, () => []) };
      const planes = planar(d);
      planes.forEach((p, c) => run.batch.channels[c].push(p));
      run.batch.frames += d.numberOfFrames;
      if (run.batch.frames / run.batch.rate >= BATCH) this.#flushBatch(run);
    } finally {
      d.close();
    }
  }

  /** 모은 소리를 패킷 시각대로 예약한다. 이미 지난 부분과 구간 밖은 잘라 낸다 */
  #flushBatch(run) {
    const b = run.batch;
    run.batch = null;
    if (!b || !b.frames) return;
    const ctx = this.ctx;
    const dur = b.frames / b.rate;
    const when = run.startAt + (b.t - run.from);
    const offset = Math.max(0, run.from - b.t, ctx.currentTime + 0.005 - when);
    const playDur = Math.min(dur, run.until - b.t) - offset;
    if (playDur <= 0) {
      if (b.t + dur > run.from && b.t < run.until) this.stats.late++;
      return;
    }
    const buf = new AudioBuffer({ length: b.frames, numberOfChannels: b.channels.length, sampleRate: b.rate });
    b.channels.forEach((parts, c) => {
      const all = buf.getChannelData(c);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
    });
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.out);
    src.onended = () => run.sources.delete(src);
    run.sources.add(src);
    src.start(when + offset, offset, playDur);
    this.stats.batches++;
  }

  stop() {
    const run = this.run;
    if (!run) return;
    this.run = null;
    for (const s of run.sources) {
      try {
        s.stop();
      } catch {
        // 이미 끝남
      }
      s.disconnect();
    }
    run.sources.clear();
    if (run.dec.state !== 'closed') run.dec.close();
  }

  close() {
    this.stop();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}

/** AudioData → 채널별 Float32Array */
function planar(d) {
  const n = d.numberOfFrames;
  const ch = d.numberOfChannels;
  try {
    return Array.from({ length: ch }, (_, c) => {
      const a = new Float32Array(n);
      d.copyTo(a, { planeIndex: c, format: 'f32-planar' });
      return a;
    });
  } catch {
    // 형식 변환을 못 하는 브라우저: 받은 형식 그대로 읽어 나눈다
    if (d.format === 'f32') {
      const all = new Float32Array(n * ch);
      d.copyTo(all, { planeIndex: 0 });
      return Array.from({ length: ch }, (_, c) => Float32Array.from({ length: n }, (_, i) => all[i * ch + c]));
    }
    if (d.format === 'f32-planar') {
      return Array.from({ length: ch }, (_, c) => {
        const a = new Float32Array(n);
        d.copyTo(a, { planeIndex: c });
        return a;
      });
    }
    throw new Error(`읽을 수 없는 소리 형식: ${d.format}`);
  }
}

function decoderConfig(clip) {
  const c = clip.audioConfig;
  return {
    codec: c.codec,
    sampleRate: c.sampleRate,
    numberOfChannels: c.numberOfChannels,
    ...(c.description ? { description: c.description } : {}),
  };
}
