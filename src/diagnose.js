import { Input, BufferSource, BlobSource, MP4, EncodedPacketSink } from 'mediabunny';

/**
 * 패킷 목록의 타임스탬프를 분석한다 (단위: 초, base 기준 상대값).
 * - gaps: 앞 패킷 끝과 다음 패킷 시작 사이가 gapThreshold초 이상 빈 곳
 * - overlaps: 다음 패킷이 앞 패킷 끝보다 먼저 시작하는 곳
 */
export function analyzePackets(packets, base = packets[0]?.timestamp ?? 0, gapThreshold = 0.1) {
  if (!packets.length) return { count: 0 };
  const r = {
    count: packets.length,
    start: +(packets[0].timestamp - base).toFixed(3),
    end: +(packets.at(-1).timestamp + packets.at(-1).duration - base).toFixed(3),
    keyFrames: packets.filter((p) => p.type === 'key').length,
    sumDuration: +packets.reduce((s, p) => s + p.duration, 0).toFixed(3),
    nonMonotonic: 0,
    gaps: [],
    overlaps: 0,
  };
  for (let i = 1; i < packets.length; i++) {
    const prev = packets[i - 1];
    const cur = packets[i];
    if (cur.timestamp <= prev.timestamp) r.nonMonotonic++;
    const gap = cur.timestamp - (prev.timestamp + prev.duration);
    if (gap >= gapThreshold) r.gaps.push({ at: +(prev.timestamp - base).toFixed(2), sec: +gap.toFixed(3) });
    else if (gap < -0.001) r.overlaps++;
  }
  r.gapCount = r.gaps.length;
  r.gaps = r.gaps.slice(0, 10);
  return r;
}

/** 만든 MP4를 Mediabunny로 다시 읽어 트랙별 길이와 타임스탬프를 확인한다 */
export async function inspectMp4(file) {
  const input = new Input({ source: file instanceof Blob ? new BlobSource(file) : new BufferSource(file), formats: [MP4] });
  const out = {};
  for (const [name, track] of [
    ['video', await input.getPrimaryVideoTrack()],
    ['audio', await input.getPrimaryAudioTrack()],
  ]) {
    if (!track) {
      out[name] = null;
      continue;
    }
    const sink = new EncodedPacketSink(track);
    const packets = [];
    for await (const p of sink.packets(undefined, undefined, { metadataOnly: true })) packets.push(p);
    out[name] = {
      codec: track.codec,
      ...(name === 'video' ? { size: `${track.displayWidth}x${track.displayHeight}` } : {}),
      duration: +(await track.computeDuration()).toFixed(3),
      ...analyzePackets(packets, 0),
    };
  }
  input.dispose?.();
  return out;
}
