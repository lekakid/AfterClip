import { EncodedPacket } from 'mediabunny';

// 높은 프로필/레벨부터 시도 (42e01f는 Baseline 3.1이라 720p까지만 가능)
const AVC_CANDIDATES = ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42e01f'];

export async function isConfigSupported(Encoder, config) {
  try {
    return (await Encoder.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

/** 해당 해상도에서 쓸 수 있는 첫 H.264 설정을 고른다. 없으면 null */
export async function pickAvcConfig({ width, height, bitrate = 6e6, framerate = 60 }) {
  for (const codec of AVC_CANDIDATES) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
      const config = {
        codec, width, height, bitrate, framerate, hardwareAcceleration,
        latencyMode: 'realtime',
        avc: { format: 'avc' }, // MP4용 avcC (Annex-B 아님)
      };
      if (await isConfigSupported(VideoEncoder, config)) return config;
    }
  }
  return null;
}

/**
 * VideoEncoder 래퍼.
 * - keyFrameInterval초마다 키프레임을 강제한다.
 * - 대기열이 maxQueue를 넘으면 프레임을 버린다 (지연 누적 방지).
 * - 출력은 Mediabunny EncodedPacket(데이터 복사본)으로 넘긴다.
 */
export class AvcEncoder {
  constructor({ config, keyFrameInterval = 1, maxQueue = 5, onPacket, onError }) {
    this.config = config;
    this.keyIntervalUs = keyFrameInterval * 1e6;
    this.maxQueue = maxQueue;
    this.lastKeyUs = -Infinity;
    this.decoderConfig = null;
    this.stats = { encoded: 0, dropped: 0, bytes: 0 };

    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig) this.decoderConfig = meta.decoderConfig;
        this.stats.bytes += chunk.byteLength;
        onPacket(EncodedPacket.fromEncodedChunk(chunk));
      },
      error: (e) => onError?.(e),
    });
    this.encoder.configure(config);
  }

  /** frame은 호출한 쪽에서 close() 한다 */
  encode(frame) {
    if (this.encoder.state !== 'configured') return;
    if (this.encoder.encodeQueueSize > this.maxQueue) {
      this.stats.dropped++;
      return;
    }
    const keyFrame = frame.timestamp - this.lastKeyUs >= this.keyIntervalUs;
    if (keyFrame) this.lastKeyUs = frame.timestamp;
    this.encoder.encode(frame, { keyFrame });
    this.stats.encoded++;
  }

  async flush() {
    if (this.encoder.state === 'configured') await this.encoder.flush();
  }

  close() {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}
