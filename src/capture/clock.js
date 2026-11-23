const START_EVENTS = ['playing'];
const STOP_EVENTS = ['pause', 'waiting', 'seeking', 'ended', 'emptied'];
const HEARTBEAT_MS = 100;
const STALL_MS = 300; // 시계를 이보다 오래 확인하지 못했으면 메인 스레드가 멈췄던 것으로 본다
const HISTORY_MS = 120_000; // 지난 시각을 녹화 시간으로 바꿀 수 있게 남겨 두는 구간 기록 길이

/**
 * 영상과 소리가 함께 쓰는 "녹화된 시간" 시계 (단위: 마이크로초).
 *
 * performance.now()와 같은 벽시계를 쓰되, 녹화할 수 있을 때만 흐른다.
 * - 일시정지, 버퍼링(waiting), 탐색(seeking), 탭 숨김 동안은 멈춘다 → 녹화 결과에 빈 구간이 없다.
 * - 메인 스레드가 멈춘 구간(alert 창, 무거운 작업 등)은 잘라낸다.
 *   그동안은 프레임도 소리도 처리할 수 없으므로, 멈춘 시간만큼 시계를 되돌려 양쪽을 함께 이어 붙인다.
 * - 배속 재생은 사용자가 보고 들은 그대로 담긴다.
 *   (captureStream 소리는 실시간으로 나오므로, 영상도 mediaTime이 아닌 벽시계 기준이어야 싱크가 맞는다)
 * - 시계가 흐른 구간을 기록해 두어, 나중에 도착한 데이터(MediaRecorder 소리)의 벽시계 시각도
 *   녹화 시간으로 바꿀 수 있다 (mapWall).
 */
export class PlaybackClock {
  #accumulatedMs = 0;
  #startWall = 0;
  #active = false;
  #lastCheck = performance.now();
  #timer;
  /** 시계가 흐른 구간 { w0, w1(끝, 진행 중이면 null), r0(w0 때 녹화 시간) } (ms) */
  #segs = [];

  constructor(video) {
    this.video = video;
    this.stats = { stalls: 0, stallMs: 0 };
    for (const ev of START_EVENTS) video.addEventListener(ev, this.#sync);
    for (const ev of STOP_EVENTS) video.addEventListener(ev, this.#onStop);
    document.addEventListener('visibilitychange', this.#sync);
    this.#timer = setInterval(this.#checkStall, HEARTBEAT_MS);
    this.#sync();
  }

  get active() {
    this.#checkStall();
    return this.#active;
  }

  /** wall(performance.now 기준 ms) 시점의 녹화 시간(µs) */
  at(wall = performance.now()) {
    this.#checkStall();
    const running = this.#active ? Math.max(0, wall - this.#startWall) : 0;
    return Math.round((this.#accumulatedMs + running) * 1000);
  }

  /**
   * 지난(또는 지금) 벽시계 시각 wall(ms)의 녹화 시간(µs). 그때 시계가 멈춰 있었으면(일시정지, 잘라낸 멈춤 구간) null
   */
  mapWall(wall) {
    this.#checkStall();
    for (let i = this.#segs.length - 1; i >= 0; i--) {
      const s = this.#segs[i];
      if (wall < s.w0) continue;
      if (s.w1 !== null && wall >= s.w1) return null;
      return Math.round((s.r0 + (wall - s.w0)) * 1000);
    }
    return null;
  }

  dispose() {
    clearInterval(this.#timer);
    for (const ev of START_EVENTS) this.video.removeEventListener(ev, this.#sync);
    for (const ev of STOP_EVENTS) this.video.removeEventListener(ev, this.#onStop);
    document.removeEventListener('visibilitychange', this.#sync);
    this.#onStop();
  }

  #checkStall = () => {
    // 재생 중에 붙었는데 그때 데이터가 모자랐으면 'playing'이 다시 오지 않으므로 꺼져 있을 때는 여기서도 확인한다
    if (!this.#active) return this.#sync();
    const now = performance.now();
    const prev = this.#lastCheck;
    const gap = now - prev;
    this.#lastCheck = now;
    if (this.#active && gap > STALL_MS) {
      // 멈췄던 구간(평소 확인 간격은 남김)을 잘라낸다
      const cut = gap - HEARTBEAT_MS;
      this.#accumulatedMs -= cut;
      this.stats.stalls++;
      this.stats.stallMs += Math.round(cut);
      // 구간 기록: 멈추기 직전 + 확인 간격까지만 흐른 것으로 하고, 지금부터 새 구간
      const last = this.#segs.at(-1);
      if (last && last.w1 === null) last.w1 = prev + HEARTBEAT_MS;
      this.#pushSeg(now, this.#accumulatedMs + (now - this.#startWall));
    }
  };

  /** 지금 녹화할 수 있는 상태인지 보고 시계를 켜거나 끈다 */
  #sync = () => {
    const v = this.video;
    const canRun = !document.hidden && !v.paused && !v.ended && !v.seeking
      && v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
    if (canRun) this.#onStart();
    else this.#onStop();
  };

  #onStart() {
    if (this.#active) return;
    this.#lastCheck = performance.now();
    this.#active = true;
    this.#startWall = performance.now();
    this.#pushSeg(this.#startWall, this.#accumulatedMs);
  }

  #pushSeg(w0, r0) {
    this.#segs.push({ w0, w1: null, r0 });
    while (this.#segs.length > 1 && this.#segs[0].w1 !== null && this.#segs[0].w1 < w0 - HISTORY_MS) this.#segs.shift();
  }

  #onStop = () => {
    if (!this.#active) return;
    const now = performance.now();
    this.#accumulatedMs += now - this.#startWall;
    this.#active = false;
    const last = this.#segs.at(-1);
    if (last && last.w1 === null) last.w1 = now;
  };
}
