/**
 * video 요소에서 실제로 표시된 프레임을 VideoFrame으로 가져온다.
 *
 * 타임스탬프는 PlaybackClock 기준이다 (소리와 같은 시계 → 싱크 유지).
 * 시계가 멈춰 있을 때(일시정지 중 탐색 등) 나온 프레임은 버린다.
 *
 * 프레임은 원본 크기 그대로 넘기고, 출력 크기로 줄이거나 키우는 것은 인코더가 한다 (WebCodecs 명세: 설정과
 * 크기가 다른 프레임은 인코더가 맞춘다. 캔버스에 그려 줄이면 Firefox에서 프레임당 약 16ms가 메인 스레드에 든다).
 * 인코더는 비율을 지키지 않고 늘리므로, 녹화 중에 원본 비율이 바뀌면 화면이 늘어난다.
 */
export class VideoFrameSource {
  constructor(video, clock, { onFrame, onError }) {
    this.video = video;
    this.clock = clock;
    this.onFrame = onFrame;
    this.onError = onError;

    this.running = false;
    this.handle = null;
    this.lastTs = -1;
    this.frameDur = 33_333; // µs, 프레임 간격 추정치
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.handle = this.video.requestVideoFrameCallback(this.#tick);
  }

  stop() {
    this.running = false;
    if (this.handle !== null) this.video.cancelVideoFrameCallback(this.handle);
    this.handle = null;
  }

  #tick = (_now, md) => {
    if (!this.running) return;
    this.handle = this.video.requestVideoFrameCallback(this.#tick);
    if (!this.clock.active) return;

    let ts = this.clock.at(md.expectedDisplayTime);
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
      this.stop();
      this.onError?.(e); // 교차 출처 영상이면 SecurityError
      return;
    }
    try {
      this.onFrame(frame);
    } finally {
      frame.close();
    }
  };
}
