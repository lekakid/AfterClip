import { EncodedPacket } from 'mediabunny';
import { repairAvcC } from './avcc.js';

// 높은 프로필/레벨부터 시도 (42e01f는 Baseline 3.1이라 720p까지만 가능)
const AVC_CANDIDATES = ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42e01f'];

export async function isConfigSupported(Encoder, config) {
  try {
    return (await Encoder.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

/**
 * Chrome은 한동안 입력이 없는 코덱을 회수한다 (탭이 백그라운드일 때, 하드웨어 코덱은 자원이 부족할 때도).
 * 이때 error 콜백으로 QuotaExceededError("Codec reclaimed due to inactivity")가 오고 코덱은 닫힌다.
 * 녹화 시계는 일시정지·탭 숨김 중에 멈추므로 오래 멈춰 두면 생긴다. 고장이 아니므로 다음 입력 때 새로 만든다.
 * 회수와 다음 입력 사이에 시간 차가 커서, 새로 만들 때 onRevive로 알려 이전 녹화를 버리게 한다.
 */
export const isReclaimError = (e) => e?.name === 'QuotaExceededError' || /reclaimed/i.test(e?.message ?? '');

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
      // latencyMode를 모르는 환경(일부 Firefox 인코더)도 있으므로 빼고 한 번 더 본다
      for (const latencyMode of ['realtime', undefined]) {
        const config = {
          codec, width, height, bitrate, framerate, hardwareAcceleration,
          ...(latencyMode && { latencyMode }),
          avc: { format: 'avc' }, // MP4용 avcC (Annex-B 아님)
        };
        if (await isConfigSupported(VideoEncoder, config)) return config;
      }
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
  constructor({ config, keyFrameInterval = 1, maxQueue = 5, onPacket, onConfigChange, onRevive, onError }) {
    this.config = config;
    this.keyIntervalUs = keyFrameInterval * 1e6;
    this.maxQueue = maxQueue;
    this.lastKeyUs = -Infinity;
    this.forceKeyFromUs = null;
    this.decoderConfig = null;
    this.rawDescription = null; // 인코더가 준 avcC 그대로 (바뀜 판단용)
    this.stats = { encoded: 0, dropped: 0, bytes: 0, reclaims: 0 };
    this.reclaimed = false; // 회수되어 다음 encode() 때 새로 만들어야 함

    this.onPacket = onPacket;
    this.onConfigChange = onConfigChange;
    this.onRevive = onRevive;
    this.onError = onError;
    this.encoder = this.#create(config);
  }

  #create(config) {
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (encoder !== this.encoder) return; // 새로 만들며 닫은 인코더
        const packet = EncodedPacket.fromEncodedChunk(chunk);
        if (meta?.decoderConfig) {
          // 새 인코더의 avcC(SPS/PPS)가 바뀌면 이전 패킷과 한 트랙으로 묶을 수 없다 (받은 그대로끼리 비교)
          const raw = meta.decoderConfig.description;
          const changed = this.rawDescription && !sameBytes(this.rawDescription, raw);
          if (!this.decoderConfig || changed) {
            // Firefox의 깨진 avcC는 키프레임 안 SPS·PPS로 다시 만든다 (encode/avcc.js)
            const fixed = raw && chunk.type === 'key' ? repairAvcC(raw, packet.data) : null;
            this.decoderConfig = fixed ? { ...meta.decoderConfig, description: fixed } : meta.decoderConfig;
            this.rawDescription = raw;
          }
          if (changed) this.onConfigChange?.();
        }
        this.stats.bytes += chunk.byteLength;
        this.onPacket(packet);
      },
      error: (e) => {
        if (encoder !== this.encoder) return;
        if (isReclaimError(e)) {
          // 다음 프레임 때 같은 설정으로 새로 만든다
          this.reclaimed = true;
          this.stats.reclaims++;
          console.log('[ReplayRecorder] 영상 인코더가 회수됨, 다음 프레임 때 새로 만듦');
          return;
        }
        this.onError?.(e);
      },
    });
    encoder.configure(config);
    return encoder;
  }

  /** frame은 호출한 쪽에서 close() 한다 */
  encode(frame) {
    if (this.reclaimed) this.#revive();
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
    if (this.reclaimed) {
      this.config = config; // 다음 프레임 때 새 설정으로 만든다
      return;
    }
    if (this.encoder.state !== 'configured') return;
    this.config = config;
    const old = this.encoder;
    this.stats.dropped += old.encodeQueueSize;
    this.encoder = this.#create(config);
    old.close();
    this.forceKeyFromUs = -Infinity;
  }

  /** 회수된 인코더를 같은 설정으로 새로 만든다. 첫 프레임은 키프레임이고, 이전 녹화는 onRevive에서 버린다 */
  #revive() {
    this.reclaimed = false;
    this.onRevive?.();
    if (this.encoder.state !== 'closed') this.encoder.close();
    this.encoder = this.#create(this.config);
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
    this.reclaimed = false;
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}
