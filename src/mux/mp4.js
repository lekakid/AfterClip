import {
  Output,
  Mp4OutputFormat,
  StreamTarget,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
} from 'mediabunny';

/**
 * 인코딩된 패킷을 MP4로 묶는다.
 * - 첫 영상 패킷은 키프레임이어야 한다. 그 시각을 0으로 삼아 영상·소리 타임스탬프를 함께 옮긴다.
 * - 첫 영상 패킷보다 앞선 소리는 버린다.
 * - 영상 패킷은 디코딩 순서로 들어온다. B-프레임을 쓰는 인코더(Firefox)는 타임스탬프가 순서대로가 아니다.
 * - 결과는 Blob이다. 한 덩어리 ArrayBuffer로 만들지 않고 Mediabunny가 내놓는 조각을 바로 Blob으로 모은다
 *   (fastStart 'reserve': 파일 앞에 moov 자리를 비워 두고 mdat을 순서대로 흘려 쓴 뒤 마지막에 moov를 채운다).
 *   'in-memory'는 finalize 때 파일 전체를 한 번에 쓰므로 녹화 버퍼 + MP4 버퍼 + Blob 사본이 함께 남았다.
 *
 * @param {{
 *   video: { packets: import('mediabunny').EncodedPacket[], decoderConfig: VideoDecoderConfig },
 *   audio?: { packets: import('mediabunny').EncodedPacket[], decoderConfig: AudioDecoderConfig, codec: string } | null,
 * }} tracks
 * @returns {Promise<{ blob: Blob, gopFix: { gops: number, pulled: number, pushed: number, maxMs: number } }>}
 *   gopFix: GOP 경계에서 순서가 어긋난 프레임을 옮긴 통계 (alignGops)
 */
export async function muxMp4({ video, audio = null }) {
  if (!video.packets.length) throw new Error('묶을 영상 패킷이 없음');
  if (video.packets[0].type !== 'key') throw new Error('첫 영상 패킷이 키프레임이 아님');

  const base = video.packets[0].timestamp;
  const { times: videoTimes, stats: gopFix } = alignGops(video.packets, base);
  const audioPackets = audio?.decoderConfig ? audio.packets.filter((p) => p.timestamp >= base) : [];

  const sink = new BlobSink('video/mp4');
  const target = new StreamTarget(new WritableStream({ write: ({ data, position }) => sink.write(data, position) }));
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'reserve' }), target });
  const videoSource = new EncodedVideoPacketSource('avc');
  // reserve: 앞에 비워 둘 moov 크기를 패킷 수로 정한다
  output.addVideoTrack(videoSource, { maximumPacketCount: video.packets.length });
  let audioSource = null;
  if (audioPackets.length) {
    audioSource = new EncodedAudioPacketSource(audio.codec);
    output.addAudioTrack(audioSource, { maximumPacketCount: audioPackets.length });
  }
  await output.start();

  // 두 트랙을 타임스탬프 순서로 섞어 넣는다 (Mediabunny가 트랙 간 순서를 맞추며 기다리지 않도록)
  let vi = 0;
  let ai = 0;
  while (vi < video.packets.length || ai < audioPackets.length) {
    const v = video.packets[vi];
    const a = audioPackets[ai];
    if (v && (!a || videoTimes[vi] <= a.timestamp - base)) {
      await videoSource.add(v.clone({ timestamp: videoTimes[vi] }), vi === 0 ? { decoderConfig: video.decoderConfig } : undefined);
      vi++;
    } else {
      await audioSource.add(a.clone({ timestamp: a.timestamp - base }), ai === 0 ? { decoderConfig: audio.decoderConfig } : undefined);
      ai++;
    }
  }

  await output.finalize();
  return { blob: sink.finish(), gopFix };
}

const PART_BYTES = 4 * 1024 * 1024; // 이만큼 모이면 Blob으로 넘긴다 (조각 배열을 오래 들고 있지 않게)

/**
 * 위치가 붙은 쓰기({ data, position })를 Blob으로 모은다. 대부분은 끝에 덧붙는 쓰기라 조각을 모아 Blob으로 넘기고,
 * 앞쪽을 고쳐 쓰는 몇 번(마지막의 moov·mdat 크기)은 Blob을 잘라 끼워 넣는다 (Blob 자르기·잇기는 데이터를 복사하지 않음).
 */
class BlobSink {
  constructor(type) {
    this.type = type;
    this.blob = new Blob([], { type });
    this.parts = [];
    this.partBytes = 0;
    this.size = 0; // blob + parts 길이
  }

  write(data, position) {
    if (position === this.size) {
      this.parts.push(data);
      this.partBytes += data.byteLength;
      this.size += data.byteLength;
      if (this.partBytes >= PART_BYTES) this.#fold();
      return;
    }
    this.#fold();
    const head = position > this.size
      ? [this.blob, new Uint8Array(position - this.size)]
      : [this.blob.slice(0, position)];
    const end = position + data.byteLength;
    const tail = end < this.size ? [this.blob.slice(end)] : [];
    this.blob = new Blob([...head, data, ...tail], { type: this.type });
    this.size = Math.max(this.size, end);
  }

  finish() {
    this.#fold();
    return this.blob;
  }

  #fold() {
    if (!this.parts.length) return;
    this.blob = new Blob([this.blob, ...this.parts], { type: this.type });
    this.parts = [];
    this.partBytes = 0;
  }
}

/**
 * 0초 기준으로 옮긴 영상 타임스탬프(초)와 보정 통계를 돌려준다.
 * Mediabunny의 패킷 순서 규칙 (디코딩 순서로 넣을 때):
 * - 키 패킷은 지금까지 넣은 모든 패킷의 최대 시각보다 작으면 안 된다.
 * - 그 밖의 패킷은 자기 GOP의 키 패킷 이전까지의 최대 시각보다 작으면 안 된다.
 * Firefox H.264 인코더는 B-프레임을 쓰며, 앞 GOP의 마지막 프레임이 다음 키프레임보다 늦거나
 * 새 GOP의 프레임이 앞 GOP 끝보다 이른 시각을 갖는 일이 있다 (수 ms ~ 수십 ms, 입력은 항상 1ms 이상씩 증가).
 * 1) 다음 키프레임보다 늦은 앞 GOP 프레임은 키프레임 바로 앞(1µs 간격)으로 당기고 (pulled)
 * 2) 앞 GOP들의 최대 시각보다 이른 새 GOP 프레임은 그 바로 뒤(1µs 간격)로 민다 (pushed).
 * 해당 프레임만 옮기므로 보정이 쌓이지 않는다 (뒤 영상 전체를 밀면 5분 저장에서 0.3초 어긋났음).
 */
function alignGops(packets, base) {
  const times = packets.map((p) => p.timestamp - base);
  const stats = { gops: 0, pulled: 0, pushed: 0, maxMs: 0 };
  const keys = [];
  packets.forEach((p, i) => p.type === 'key' && keys.push(i));
  let prevMax = -Infinity; // 지금 GOP 이전 모든 패킷의 최대 시각 (보정 후)
  for (let g = 0; g < keys.length; g++) {
    const k = keys[g];
    const end = keys[g + 1] ?? packets.length;
    let fixed = false;
    // 1) 이 GOP의 키프레임보다 늦은 앞 GOP 프레임을 당긴다
    if (g > 0) {
      const key = times[k];
      const late = [];
      for (let j = keys[g - 1]; j < k; j++) if (times[j] >= key) late.push(j);
      if (late.length) {
        late.sort((a, b) => times[a] - times[b]);
        late.forEach((j, r) => {
          stats.maxMs = Math.max(stats.maxMs, (times[j] - key) * 1000);
          times[j] = key - (late.length - r) * 1e-6;
        });
        stats.pulled += late.length;
        fixed = true;
      }
      for (let j = keys[g - 1]; j < k; j++) prevMax = Math.max(prevMax, times[j]);
    }
    // 2) 앞 GOP들의 최대 시각보다 이른 이 GOP 프레임을 그 뒤로 민다
    let n = 0;
    for (let j = k; j < end; j++) {
      if (times[j] >= prevMax) continue;
      stats.maxMs = Math.max(stats.maxMs, (prevMax - times[j]) * 1000);
      times[j] = prevMax + ++n * 1e-6;
      stats.pushed++;
      fixed = true;
    }
    if (fixed) stats.gops++;
  }
  stats.maxMs = +stats.maxMs.toFixed(3);
  if (stats.gops) {
    console.warn('[ReplayRecorder]', `GOP 경계 프레임 보정: GOP ${stats.gops}개, 당김 ${stats.pulled}장, 밂 ${stats.pushed}장, 최대 ${stats.maxMs}ms`);
  }
  return { times, stats };
}
