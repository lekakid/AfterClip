/**
 * video 요소에서 실제로 표시된 프레임을 VideoFrame으로 가져온다.
 *
 * 타임스탬프는 PlaybackClock 기준이다 (소리와 같은 시계 → 싱크 유지).
 * 시계가 멈춰 있을 때(일시정지 중 탐색 등) 나온 프레임은 버린다.
 *
 * 출력 크기는 생성 시 고정한다. 소스 해상도가 바뀌면 캔버스에 비율을 유지해 맞춰 그린다.
 */
export class VideoFrameSource {
  constructor(video, clock, { width, height }, { onFrame, onError }) {
    this.video = video;
    this.clock = clock;
    this.width = width;
    this.height = height;
    this.onFrame = onFrame;
    this.onError = onError;

    this.running = false;
    this.handle = null;
    this.lastTs = -1;
    this.frameDur = 33_333; // µs, 프레임 간격 추정치
    this.canvas = null;
    this.ctx = null;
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
      frame = this.#grab(ts, this.frameDur);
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

  #grab(timestamp, duration) {
    const { video, width, height } = this;
    if (video.videoWidth === width && video.videoHeight === height) {
      return new VideoFrame(video, { timestamp, duration });
    }
    // 원본과 출력 크기가 다르면(확대·축소, 녹화 중 화질 변경) 고정 크기 캔버스에 맞춰 그린다.
    // 비율이 같으면 꽉 차게, 다르면(세로 ↔ 가로 전환 등) 남는 곳을 검게 둔다.
    if (!this.canvas) {
      this.canvas = new OffscreenCanvas(width, height);
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.ctx.imageSmoothingEnabled = true;
      this.ctx.imageSmoothingQuality = 'high';
    }
    const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const x = Math.floor((width - w) / 2);
    const y = Math.floor((height - h) / 2);
    if (w < width || h < height) {
      this.ctx.fillStyle = '#000';
      this.ctx.fillRect(0, 0, width, height);
    }
    this.ctx.drawImage(video, x, y, w, h);
    return new VideoFrame(this.canvas, { timestamp, duration });
  }
}
