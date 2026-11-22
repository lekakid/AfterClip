const START_EVENTS = ['playing'];
const STOP_EVENTS = ['pause', 'waiting', 'seeking', 'ended', 'emptied'];
const HEARTBEAT_MS = 100;
const STALL_MS = 300; // 시계를 이보다 오래 확인하지 못했으면 메인 스레드가 멈췄던 것으로 본다

/**
 * 영상과 소리가 함께 쓰는 "녹화된 시간" 시계 (단위: 마이크로초).
 *
 * performance.now()와 같은 벽시계를 쓰되, 녹화할 수 있을 때만 흐른다.
 * - 일시정지, 버퍼링(waiting), 탐색(seeking), 탭 숨김 동안은 멈춘다 → 녹화 결과에 빈 구간이 없다.
 * - 메인 스레드가 멈춘 구간(alert 창, 무거운 작업 등)은 잘라낸다.
 *   그동안은 프레임도 소리도 처리할 수 없으므로, 멈춘 시간만큼 시계를 되돌려 양쪽을 함께 이어 붙인다.
 * - 배속 재생은 사용자가 보고 들은 그대로 담긴다.
 *   (captureStream 소리는 실시간으로 나오므로, 영상도 mediaTime이 아닌 벽시계 기준이어야 싱크가 맞는다)
 */
export class PlaybackClock {
  #accumulatedMs = 0;
  #startWall = 0;
  #active = false;
  #lastCheck = performance.now();
  #timer;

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

  dispose() {
    clearInterval(this.#timer);
    for (const ev of START_EVENTS) this.video.removeEventListener(ev, this.#sync);
    for (const ev of STOP_EVENTS) this.video.removeEventListener(ev, this.#onStop);
    document.removeEventListener('visibilitychange', this.#sync);
    this.#onStop();
  }

  #checkStall = () => {
    const now = performance.now();
    const gap = now - this.#lastCheck;
    this.#lastCheck = now;
    if (this.#active && gap > STALL_MS) {
      // 멈췄던 구간(평소 확인 간격은 남김)을 잘라낸다
      const cut = gap - HEARTBEAT_MS;
      this.#accumulatedMs -= cut;
      this.stats.stalls++;
      this.stats.stallMs += Math.round(cut);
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
    this.#checkStall();
    this.#active = true;
    this.#startWall = performance.now();
  }

  #onStop = () => {
    if (!this.#active) return;
    this.#accumulatedMs += performance.now() - this.#startWall;
    this.#active = false;
  };
}
