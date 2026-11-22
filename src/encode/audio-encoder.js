import { EncodedPacket } from 'mediabunny';
import { isConfigSupported } from './video-encoder.js';

// [WebCodecs 코덱 문자열, Mediabunny 코덱 이름] — AAC 우선, 안 되면 Opus
const CANDIDATES = [
  ['mp4a.40.2', 'aac'],
  ['opus', 'opus'],
];
const MAX_AUTO_RESTARTS = 5; // 인코더 오류 시 자동으로 다시 시작하는 최대 횟수

/**
 * AudioEncoder 래퍼.
 * - 샘플레이트·채널 수는 첫 AudioData를 보고 정한다. 설정이 끝날 때까지 들어온 데이터는 복제해 두었다가 넣는다.
 * - restart(): 같은 설정으로 인코더를 새로 만든다. Chrome AAC 인코더는 첫 입력 타임스탬프부터
 *   샘플 수로 시간을 매기므로, 소리 타임라인이 점프할 때는 새 인코더로 시작해야 위치가 맞는다.
 * - 인코더 오류가 나면 몇 번까지는 스스로 다시 시작하고, 그래도 안 되면 onError로 알린다.
 */
export class AudioEncoderWrapper {
  constructor({ bitrate = 128_000, onPacket, onError }) {
    this.bitrate = bitrate;
    this.onPacket = onPacket;
    this.onError = onError;
    this.encoder = null;
    this.chosen = null; // { config, name }
    this.codec = null; // Mediabunny 코덱 이름
    this.decoderConfig = null;
    this.pending = null; // 설정 중일 때 쌓아 두는 AudioData 복제본
    this.failed = false;
    this.lastError = null;
    this.stats = { encoded: 0, bytes: 0, restarts: 0, errors: 0 };
  }

  get state() {
    if (this.failed) return 'failed';
    if (this.pending) return 'configuring';
    return this.encoder?.state ?? 'idle';
  }

  /** data는 호출한 쪽에서 close() 한다 */
  encode(data) {
    if (this.encoder?.state === 'configured') {
      this.encoder.encode(data);
      this.stats.encoded++;
      return;
    }
    if (this.failed || this.encoder?.state === 'closed') return;
    if (!this.pending) {
      this.pending = [];
      this.#configure(data.sampleRate, data.numberOfChannels);
    }
    this.pending.push(data.clone());
  }

  /** 같은 설정으로 인코더를 새로 만든다 (아직 인코딩되지 않은 조각은 버려진다) */
  restart() {
    if (!this.chosen || this.failed) return;
    this.stats.restarts++;
    if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
    this.#create();
  }

  async #configure(sampleRate, numberOfChannels) {
    try {
      for (const [codec, name] of CANDIDATES) {
        const config = { codec, sampleRate, numberOfChannels, bitrate: this.bitrate };
        if (await isConfigSupported(AudioEncoder, config)) {
          this.chosen = { config, name };
          break;
        }
      }
      if (!this.chosen) throw new Error(`${sampleRate}Hz ${numberOfChannels}ch 소리를 인코딩할 수 없음`);
      this.codec = this.chosen.name;
      this.#create();
      for (const d of this.pending) {
        this.encoder.encode(d);
        this.stats.encoded++;
        d.close();
      }
    } catch (e) {
      this.failed = true;
      this.lastError = e;
      this.pending?.forEach((d) => d.close());
      this.onError?.(e);
    } finally {
      this.pending = null;
    }
  }

  #create() {
    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig) this.decoderConfig = meta.decoderConfig;
        this.stats.bytes += chunk.byteLength;
        this.onPacket(EncodedPacket.fromEncodedChunk(chunk));
      },
      error: (e) => {
        if (this.encoder !== encoder) return; // 이미 교체된 인코더
        this.stats.errors++;
        this.lastError = e;
        console.warn('[ReplayRecorder] 소리 인코더 오류', e);
        if (this.stats.errors <= MAX_AUTO_RESTARTS) {
          this.restart();
        } else {
          this.failed = true;
          this.onError?.(e);
        }
      },
    });
    encoder.configure(this.chosen.config);
    this.encoder = encoder;
  }

  async flush() {
    if (this.encoder?.state === 'configured') await this.encoder.flush();
  }

  close() {
    this.pending?.forEach((d) => d.close());
    this.pending = null;
    if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
  }
}
