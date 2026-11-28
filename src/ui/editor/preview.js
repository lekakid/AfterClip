const TAG = '[AfterClip]';
const PLAY_AHEAD = 6; // 재생 중 디코딩해 들고 있을 프레임 수 (하드웨어 디코더는 닫지 않은 프레임이 많으면 멈춘다)
const DECODE_AHEAD = 3; // 디코더 대기열에 넣어 둘 패킷 수

/**
 * 편집 창 미리보기: 잡아 둔 H.264 패킷(ReplaySession.capture)을 VideoDecoder로 풀어 캔버스에 그린다.
 * 재생할 때 소리는 ClipAudio(ui/preview-audio.js)가 내고, 영상은 그 소리 시각에 맞춘다.
 * 페이지 CSP와 관계없고(blob URL을 쓰지 않음), MP4로 묶지 않아 녹화본을 한 벌 더 만들지 않는다.
 * 시각은 클립 시작(첫 키프레임)을 0으로 한 초 단위다.
 *
 * - 멈춘 채 옮기기(seek): 그 프레임이 든 GOP의 키프레임부터 그 프레임까지(디코딩 순서) 디코딩한다 (최대 키프레임 간격 1초).
 *   잇따른 요청은 마지막 것만 처리한다 (손잡이를 끄는 동안).
 * - 재생(play): 키프레임부터 이어서 디코딩하며 프레임 시각에 맞춰 그린다. 디코딩이 늦으면 늦은 프레임은 건너뛴다.
 * - 썸네일(thumbnails): 키프레임만 디코딩한다.
 * B-프레임(Firefox)이 있으면 디코딩 순서와 표시 순서가 다르다. 디코딩 순서로 그 프레임까지 넣으면 참조하는 프레임이 모두 앞에 있다.
 */
export class ClipPlayer {
  /** 이 브라우저가 이 클립을 디코딩할 수 있는지. 안 되면 이유 */
  static async check(clip) {
    if (typeof VideoDecoder === 'undefined') return '이 브라우저는 영상 디코딩(WebCodecs VideoDecoder)을 지원하지 않음';
    try {
      const { supported } = await VideoDecoder.isConfigSupported(decoderConfig(clip));
      return supported ? null : `이 브라우저는 ${clip.decoderConfig.codec} 영상을 디코딩할 수 없음`;
    } catch (e) {
      return `디코더 설정 확인 실패: ${e.message}`;
    }
  }

  /**
   * @param {import('../../record/replay-session.js').Clip} clip
   * @param {HTMLCanvasElement} canvas
   * @param {{ onTime?: (t: number) => void, onEnd?: () => void, onError?: (e: Error) => void }} [opts]
   *   onTime: 그린 프레임의 시각. onEnd: 재생이 끝까지 감
   */
  constructor(clip, canvas, { onTime = () => {}, onEnd = () => {}, onError = () => {} } = {}) {
    this.config = decoderConfig(clip);
    this.canvas = canvas;
    canvas.width = clip.width;
    canvas.height = clip.height;
    this.ctx = canvas.getContext('2d');
    this.onTime = onTime;
    this.onEnd = onEnd;
    this.onError = onError;
    this.packets = clip.video;
    this.base = clip.video[0].timestamp;
    this.times = clip.video.map((p) => p.timestamp - this.base); // 디코딩 순서
    this.order = this.times.map((_, i) => i).sort((a, b) => this.times[a] - this.times[b]); // 표시 순서 → 디코딩 위치
    this.keys = [];
    clip.video.forEach((p, i) => p.type === 'key' && this.keys.push(i));
    this.duration = clip.duration;
    this.audio = null; // 미리보기 소리 (ui/preview-audio.js ClipAudio). 편집 창이 확인한 뒤 붙인다
    this.time = 0; // 지금 그려진 프레임의 시각
    this.shown = -1; // 지금 그려진 프레임 (디코딩 위치)
    this.gen = 0; // 재생·옮기기를 새로 시작할 때마다 올려 이전 작업의 결과를 버린다
    this.playing = false;
    this.closed = false;
    this.stats = { seeks: 0, decoded: 0, drawn: 0, late: 0, errors: 0 };
  }

  /** 키프레임 시각들 (오름차순). 저장 구간의 시작은 이 중 하나다 */
  get keyTimes() {
    return this.keys.map((i) => this.times[i]);
  }

  /** 표시 순서로 t초 이전(같은 시각 포함)의 마지막 프레임의 디코딩 위치. 앞에 없으면 첫 프레임 */
  frameAt(t) {
    const { order, times } = this;
    let lo = 0;
    let hi = order.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (times[order[mid]] <= t + 1e-6) lo = mid;
      else hi = mid - 1;
    }
    return order[lo];
  }

  /** 표시 순서로 이웃한 프레임의 시각 (step: -1 앞, +1 뒤) */
  stepFrom(t, step) {
    const { order, times } = this;
    const i = order.indexOf(this.frameAt(t));
    return times[order[Math.max(0, Math.min(order.length - 1, i + step))]];
  }

  /** 디코딩 위치 j 이전(같은 위치 포함)의 마지막 키프레임 위치 */
  #keyBefore(j) {
    let k = this.keys[0];
    for (const i of this.keys) {
      if (i > j) break;
      k = i;
    }
    return k;
  }

  #chunk(i) {
    const p = this.packets[i];
    this.stats.decoded++;
    return new EncodedVideoChunk({
      type: p.type,
      timestamp: Math.round(p.timestamp * 1e6),
      duration: Math.round(p.duration * 1e6),
      data: p.data,
    });
  }

  #decoder(output) {
    const dec = new VideoDecoder({
      output,
      error: (e) => {
        this.stats.errors++;
        if (this.closed) return;
        console.warn(TAG, '미리보기 디코딩 오류', e);
        this.onError(e);
      },
    });
    dec.configure(this.config);
    return dec;
  }

  #draw(frame) {
    this.ctx.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
    this.stats.drawn++;
  }

  /**
   * 멈추고 t초의 프레임을 그린다. 잇따라 부르면 마지막 요청만 그린다.
   * @returns {Promise<void>} 마지막 요청까지 그리면 풀린다
   */
  seek(t) {
    this.pause();
    this.want = Math.max(0, Math.min(this.duration, t));
    this.seeking ??= this.#seekLoop().finally(() => (this.seeking = null));
    return this.seeking;
  }

  async #seekLoop() {
    while (this.want != null && !this.closed) {
      const t = this.want;
      this.want = null;
      try {
        await this.#show(t);
      } catch (e) {
        if (e?.name === 'AbortError' || this.closed) return;
        console.warn(TAG, '미리보기 옮기기 실패', e);
        this.seekDec = null; // 오류가 난 디코더는 닫혔으므로 다음에 새로 만든다
        this.onError(e);
      }
    }
  }

  async #show(t) {
    const j = this.frameAt(t);
    if (j === this.shown) return;
    const gen = this.gen;
    this.stats.seeks++;
    const target = Math.round(this.packets[j].timestamp * 1e6);
    let best = null; // target 이전(같은 시각 포함)의 가장 늦은 프레임
    this.seekOutput = (f) => {
      if (f.timestamp <= target && (!best || f.timestamp > best.timestamp)) {
        best?.close();
        best = f;
      } else {
        f.close();
      }
    };
    if (!this.seekDec || this.seekDec.state === 'closed') this.seekDec = this.#decoder((f) => this.seekOutput(f));
    // flush() 뒤 다음 입력은 키프레임이어야 한다. 늘 키프레임부터 넣는다
    for (let i = this.#keyBefore(j); i <= j; i++) this.seekDec.decode(this.#chunk(i));
    await this.seekDec.flush();
    if (!best) return;
    if (gen === this.gen && !this.closed) {
      this.#draw(best);
      this.shown = j;
      this.time = this.times[j];
      this.onTime(this.time);
    }
    best.close();
  }

  /**
   * from초부터 until초 앞까지 재생한다. 끝까지 가면 onEnd. 사용자 동작(클릭·키) 안에서 부른다 (소리의 AudioContext를 깨움).
   * 재생 시각: 소리(this.audio)가 있으면 지금 들리는 소리의 시각에 맞추고, 없으면 첫 프레임이 나온 때부터 실제 시간으로 흐른다.
   * 디코딩이 늦어 시각이 지난 프레임은 건너뛴다 (stats.late). stats.lagMs: 그린 프레임이 재생 시각보다 늦은 정도
   */
  play(from, until = this.duration) {
    this.pause();
    this.want = null;
    const gen = this.gen;
    const j = this.frameAt(from);
    const startUs = Math.round(this.packets[j].timestamp * 1e6);
    const untilUs = Math.round((this.base + until) * 1e6);
    const queue = [];
    const dec = this.#decoder((f) => {
      if (gen !== this.gen || f.timestamp < startUs || f.timestamp >= untilUs) f.close();
      else queue.push(f); // 디코더는 표시 순서로 내놓는다
    });
    const run = { dec, queue, raf: 0 };
    this.run = run;
    this.playing = true;
    let audio = this.audio?.usable ? this.audio : null;
    if (audio) {
      try {
        audio.prime();
        audio.start(from, until);
      } catch (e) {
        console.warn(TAG, '미리보기 소리 시작 실패', e);
        audio = null;
      }
    }
    const lag = { n: 0, sum: 0, max: 0 };
    this.stats.lagMs = null;
    let next = this.#keyBefore(j);
    let drained = false;
    let wall0 = null; // 소리 없이 재생할 때: 실제 시간 기준점
    let media0 = from;
    let last = from - 1; // 마지막으로 잰 재생 시각
    const clock = (now) => {
      if (audio?.run) return audio.now();
      if (audio) {
        // 재생 중에 소리가 실패함: 거기서부터 실제 시간으로
        audio = null;
        wall0 = now;
        media0 = Math.max(from, last);
      }
      return wall0 === null ? null : media0 + (now - wall0) / 1000;
    };
    const tick = () => {
      if (gen !== this.gen || this.closed) return;
      try {
        // 디코더에 넣기: until 뒤의 첫 키프레임 앞까지
        while (next >= 0 && dec.decodeQueueSize < DECODE_AHEAD && queue.length < PLAY_AHEAD) {
          if (next >= this.packets.length || (this.packets[next].type === 'key' && this.times[next] >= until && next > j)) {
            next = -1;
            dec.flush().then(() => (drained = true), () => {});
            break;
          }
          dec.decode(this.#chunk(next++));
        }
      } catch (e) {
        this.pause();
        this.onError(e);
        return;
      }
      const now = performance.now();
      if (!audio && wall0 === null && queue.length) wall0 = now;
      const mediaNow = clock(now);
      if (mediaNow !== null) {
        last = mediaNow;
        audio?.feed(mediaNow);
      }
      if (queue.length) {
        let f = null;
        while (mediaNow !== null && queue.length && queue[0].timestamp / 1e6 - this.base <= mediaNow + 0.004) {
          if (f) {
            f.close();
            this.stats.late++;
          }
          f = queue.shift();
        }
        if (f) {
          this.#draw(f);
          this.time = f.timestamp / 1e6 - this.base;
          this.shown = this.frameAt(this.time);
          f.close();
          const l = (mediaNow - this.time) * 1000;
          lag.n++;
          lag.sum += l;
          lag.max = Math.max(lag.max, l);
          this.stats.lagMs = { avg: +(lag.sum / lag.n).toFixed(1), max: +lag.max.toFixed(1), n: lag.n };
          this.onTime(this.time);
        }
      } else if (drained && (!audio || audio.idle || mediaNow >= until - 0.02)) {
        this.pause();
        this.onEnd();
        return;
      }
      run.raf = requestAnimationFrame(tick);
    };
    run.raf = requestAnimationFrame(tick);
  }

  /** 재생을 멈춘다. 마지막에 그린 프레임은 캔버스에 남는다 */
  pause() {
    this.gen++;
    this.playing = false;
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.audio?.stop();
    cancelAnimationFrame(run.raf);
    for (const f of run.queue) f.close();
    run.queue.length = 0;
    if (run.dec.state !== 'closed') run.dec.close();
  }

  /**
   * 키프레임만 디코딩해 썸네일을 만든다. count칸으로 고르게 나눈 각 칸의 시작 시각마다 그 이전의 마지막 키프레임을 그린다
   * (첫 칸은 클립 시작).
   * @param {number} count
   * @param {(slots: number[], frame: VideoFrame) => void} draw 그 프레임을 그릴 칸들
   */
  async thumbnails(count, draw) {
    const bySlot = new Map(); // 키프레임 위치 → 칸들
    for (let s = 0; s < count; s++) {
      const k = this.#keyBefore(this.frameAt((s * this.duration) / count));
      if (!bySlot.has(k)) bySlot.set(k, []);
      bySlot.get(k).push(s);
    }
    const byUs = new Map([...bySlot].map(([k, slots]) => [Math.round(this.packets[k].timestamp * 1e6), slots]));
    const dec = this.#decoder((f) => {
      try {
        if (!this.closed) draw(byUs.get(f.timestamp) ?? [], f);
      } finally {
        f.close();
      }
    });
    this.thumbDec = dec;
    try {
      for (const k of bySlot.keys()) {
        if (dec.state === 'closed') return;
        dec.decode(this.#chunk(k));
        // 한꺼번에 넣지 않고 조금씩 (5분 녹화도 칸 수만큼만)
        while (dec.decodeQueueSize > DECODE_AHEAD) await new Promise((r) => dec.addEventListener('dequeue', r, { once: true }));
      }
      await dec.flush();
    } catch (e) {
      if (e?.name !== 'AbortError' && !this.closed) throw e;
    } finally {
      if (dec.state !== 'closed') dec.close();
    }
  }

  close() {
    this.closed = true;
    this.pause();
    this.audio?.close();
    for (const d of [this.seekDec, this.thumbDec]) if (d && d.state !== 'closed') d.close();
  }
}

/** 클립의 디코더 설정 (인코더가 알려 준 설정에서 디코더가 받는 항목만) */
function decoderConfig(clip) {
  const c = clip.decoderConfig;
  return {
    codec: c.codec,
    description: c.description,
    codedWidth: c.codedWidth ?? clip.width,
    codedHeight: c.codedHeight ?? clip.height,
    optimizeForLatency: true,
  };
}
