import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
} from 'mediabunny';

/**
 * 인코딩된 패킷을 MP4로 묶는다.
 * - 첫 영상 패킷은 키프레임이어야 한다. 그 시각을 0으로 삼아 영상·소리 타임스탬프를 함께 옮긴다.
 * - 첫 영상 패킷보다 앞선 소리는 버린다.
 *
 * @param {{
 *   video: { packets: import('mediabunny').EncodedPacket[], decoderConfig: VideoDecoderConfig },
 *   audio?: { packets: import('mediabunny').EncodedPacket[], decoderConfig: AudioDecoderConfig, codec: string } | null,
 * }} tracks
 * @returns {Promise<ArrayBuffer>}
 */
export async function muxMp4({ video, audio = null }) {
  if (!video.packets.length) throw new Error('묶을 영상 패킷이 없음');
  if (video.packets[0].type !== 'key') throw new Error('첫 영상 패킷이 키프레임이 아님');

  const base = video.packets[0].timestamp;
  const audioPackets = audio?.decoderConfig ? audio.packets.filter((p) => p.timestamp >= base) : [];

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const videoSource = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(videoSource);
  let audioSource = null;
  if (audioPackets.length) {
    audioSource = new EncodedAudioPacketSource(audio.codec);
    output.addAudioTrack(audioSource);
  }
  await output.start();

  // 두 트랙을 타임스탬프 순서로 섞어 넣는다 (Mediabunny가 트랙 간 순서를 맞추며 기다리지 않도록)
  let vi = 0;
  let ai = 0;
  while (vi < video.packets.length || ai < audioPackets.length) {
    const v = video.packets[vi];
    const a = audioPackets[ai];
    if (v && (!a || v.timestamp <= a.timestamp)) {
      await videoSource.add(v.clone({ timestamp: v.timestamp - base }), vi === 0 ? { decoderConfig: video.decoderConfig } : undefined);
      vi++;
    } else {
      await audioSource.add(a.clone({ timestamp: a.timestamp - base }), ai === 0 ? { decoderConfig: audio.decoderConfig } : undefined);
      ai++;
    }
  }

  await output.finalize();
  return target.buffer;
}
