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

const bytesOf = (d) => (d ? new Uint8Array(d.buffer ?? d, d.byteOffset ?? 0, d.byteLength) : new Uint8Array(0));

function sameBytes(a, b) {
  const x = bytesOf(a);
  const y = bytesOf(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** 해당 해상도에서 쓸 수 있는 첫 H.264 설정을 고른다. 없으면 null */
export async function pickAvcConfig({ width, height, bitrate = 6e6, framerate = 30 }) {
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
  constructor({ config, keyFrameInterval = 1, maxQueue = 5, onPacket, onConfigChange, onError }) {
    this.config = config;
    this.keyIntervalUs = keyFrameInterval * 1e6;
    this.maxQueue = maxQueue;
    this.lastKeyUs = -Infinity;
    this.forceKeyFromUs = null;
    this.decoderConfig = null;
    this.stats = { encoded: 0, dropped: 0, bytes: 0 };

    this.onPacket = onPacket;
    this.onConfigChange = onConfigChange;
    this.onError = onError;
    this.encoder = this.#create(config);
  }

  #create(config) {
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (encoder !== this.encoder) return; // 새로 만들며 닫은 인코더
        if (meta?.decoderConfig) {
          // 새 인코더의 avcC(SPS/PPS)가 바뀌면 이전 패킷과 한 트랙으로 묶을 수 없다
          const changed = this.decoderConfig && !sameBytes(this.decoderConfig.description, meta.decoderConfig.description);
          this.decoderConfig = meta.decoderConfig;
          if (changed) this.onConfigChange?.();
        }
        this.stats.bytes += chunk.byteLength;
        this.onPacket(EncodedPacket.fromEncodedChunk(chunk));
      },
      error: (e) => {
        if (encoder === this.encoder) this.onError?.(e);
      },
    });
    encoder.configure(config);
    return encoder;
  }

  /** frame은 호출한 쪽에서 close() 한다 */
  encode(frame) {
    if (this.encoder.state !== 'configured') return;
    if (this.encoder.encodeQueueSize > this.maxQueue) {
      this.stats.dropped++;
      return;
    }
    const forced = this.forceKeyFromUs !== null && frame.timestamp >= this.forceKeyFromUs;
    const keyFrame = forced || frame.timestamp - this.lastKeyUs >= this.keyIntervalUs;
    if (keyFrame) {
      this.lastKeyUs = frame.timestamp;
      this.forceKeyFromUs = null;
    }
    this.encoder.encode(frame, { keyFrame });
    this.stats.encoded++;
  }

  /**
   * 새 설정으로 인코더를 새로 만든다 (framerate 보정용). 첫 프레임은 키프레임이 된다.
   * configure()로 다시 설정하면 Chrome 하드웨어 인코더가 바뀐 framerate를 비트 배분에 반영하지 않아서
   * (처음 설정한 framerate를 계속 씀, YouTube에서 확인) 닫고 새로 만든다.
   * 이전 인코더에 남아 있던 프레임 몇 장(최대 maxQueue)은 버려진다.
   */
  reconfigure(config) {
    if (this.encoder.state !== 'configured') return;
    this.config = config;
    const old = this.encoder;
    this.stats.dropped += old.encodeQueueSize;
    this.encoder = this.#create(config);
    old.close();
    this.forceKeyFromUs = -Infinity;
  }

  /** 타임스탬프가 tsUs 이상인 첫 프레임을 키프레임으로 만든다 */
  forceKeyFrom(tsUs) {
    this.forceKeyFromUs = tsUs;
  }

  async flush() {
    if (this.encoder.state === 'configured') await this.encoder.flush();
  }

  close() {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}
