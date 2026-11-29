/**
 * video 요소에서 실제로 표시된 프레임을 VideoFrame으로 가져온다.
 *
 * 타임스탬프는 PlaybackClock 기준이다 (소리와 같은 시계 → 싱크 유지).
 * 시계가 멈춰 있을 때(일시정지 중 탐색 등) 나온 프레임은 버린다.
 *
 * 프레임은 원본 크기 그대로 넘기고, 출력 크기로 줄이거나 키우는 것은 인코더가 한다 (WebCodecs 명세: 설정과
 * 크기가 다른 프레임은 인코더가 맞춘다. 캔버스에 그려 줄이면 Firefox에서 프레임당 약 16ms가 메인 스레드에 든다).
 * 인코더는 비율을 지키지 않고 늘리므로, 녹화 중에 원본 비율이 바뀌면 화면이 늘어난다.
 *
 * 새 프레임을 아는 방법
 * - 기본: requestVideoFrameCallback.
 * - Firefox(mozPaintedFrames가 있는 브라우저): 매 rAF에서 mozPaintedFrames가 늘었으면 그때 잡는다.
 *   Firefox rVFC는 화면에 그린 프레임의 약 82%에서만 불려(currentTime도 같음) 30fps가 24fps로 담긴다.
 *   그린 프레임 수는 프레임마다 늘고, 그때 new VideoFrame(video)는 매번 다른 프레임이다.
 *   rAF가 멈추거나(화면 밖 iframe 등) 통계가 꺼져 있으면(media.video_stats.enabled, 늘 0) rVFC로 잡는다.
 */
const TAG = '[AfterClip]';
const RAF_STALE_MS = 250; // rAF로 이만큼 못 잡았으면 rVFC 콜백으로 잡는다

export class VideoFrameSource {
  constructor(video, clock, { onFrame, onError }) {
    this.video = video;
    this.clock = clock;
    this.onFrame = onFrame;
    this.onError = onError;

    this.running = false;
    this.handle = null;
    this.rafHandle = null;
    this.lastTs = -1;
    this.frameDur = 33_333; // µs, 프레임 간격 추정치
    // Firefox: rAF에서 그린 프레임 수로 새 프레임을 안다
    this.usePainted = typeof video.mozPaintedFrames === 'number';
    this.lastPainted = -1;
    this.lastRafGrab = -Infinity; // rAF로 마지막에 잡은 performance.now()
    this.via = { raf: 0, rvfc: 0, skipped: 0 }; // 진단용: 어느 쪽으로 잡았나, 그릴 프레임이 없어 건너뛴 수
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.handle = this.video.requestVideoFrameCallback(this.#tick);
    if (this.usePainted) {
      this.lastPainted = this.video.mozPaintedFrames;
      this.rafHandle = requestAnimationFrame(this.#raf);
    }
  }

  stop() {
    this.running = false;
    if (this.handle !== null) this.video.cancelVideoFrameCallback(this.handle);
    if (this.rafHandle !== null) cancelAnimationFrame(this.rafHandle);
    this.handle = null;
    this.rafHandle = null;
  }

  #tick = (_now, md) => {
    if (!this.running) return;
    this.handle = this.video.requestVideoFrameCallback(this.#tick);
    // rAF로 잡고 있으면 그쪽에 맡긴다 (같은 프레임을 두 번 넣지 않게)
    if (this.usePainted && performance.now() - this.lastRafGrab < RAF_STALE_MS) return;
    if (this.#grab(md.expectedDisplayTime)) this.via.rvfc++;
  };

  #raf = (now) => {
    if (!this.running) return;
    this.rafHandle = requestAnimationFrame(this.#raf);
    const painted = this.video.mozPaintedFrames;
    if (painted === this.lastPainted) return;
    this.lastPainted = painted;
    // now는 이번 화면 갱신(vsync) 시각. 프레임은 이 갱신에서 처음 보인 것이다
    if (this.#grab(now)) {
      this.lastRafGrab = performance.now();
      this.via.raf++;
    }
  };

  /** 지금 보이는 프레임을 displayTime(performance.now() 기준) 시각으로 넘긴다. 넘겼으면 true */
  #grab(displayTime) {
    if (!this.clock.active) return false;

    let ts = this.clock.at(displayTime);
    if (this.lastTs >= 0) {
      const dt = ts - this.lastTs;
      if (dt > 0 && dt < 200_000) this.frameDur = dt;
    }
    // 타임스탬프는 반드시 증가해야 한다
    if (ts <= this.lastTs) ts = this.lastTs + 1000;
    this.lastTs = ts;

    let frame;
    try {
      frame = new VideoFrame(this.video, { timestamp: ts, duration: this.frameDur });
    } catch (e) {
      // 그릴 프레임이 잠깐 없음 (Firefox YouTube: 재생 중 화질이 바뀔 때 "The video has not been initialized yet").
      // 그 프레임만 건너뛴다. 오래 이어지면 시계·버퍼 쪽에서 빈 구간이 된다
      if (e?.name === 'InvalidStateError' && this.via.raf + this.via.rvfc > 0) {
        if (this.via.skipped++ === 0) console.warn(TAG, '프레임을 가져올 수 없어 건너뜀', e.message);
        return false;
      }
      this.stop();
      this.onError?.(e); // 교차 출처 영상이면 SecurityError
      return false;
    }
    try {
      this.onFrame(frame);
    } finally {
      frame.close();
    }
    return true;
  }
}
