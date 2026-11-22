/**
 * 인코딩된 패킷을 최근 일정 시간만큼 보관하는 링 버퍼.
 *
 * 영상은 GOP(키프레임 + 뒤따르는 프레임) 단위로 묶어 통째로 버린다.
 * 그래야 남은 데이터가 항상 키프레임으로 시작해 바로 MP4로 묶을 수 있다.
 * 소리는 가장 오래된 GOP보다 앞선 패킷을 버린다.
 *
 * 타임스탬프 단위는 초다 (Mediabunny EncodedPacket 기준).
 */
export class ReplayBuffer {
  constructor({ maxSeconds, maxBytes }) {
    this.maxSeconds = maxSeconds;
    this.maxBytes = maxBytes;
    /** @type {{ start: number, end: number, bytes: number, packets: import('mediabunny').EncodedPacket[] }[]} */
    this.gops = [];
    this.audio = [];
    this.videoBytes = 0;
    this.audioBytes = 0;
  }

  get bytes() {
    return this.videoBytes + this.audioBytes;
  }

  /** 보관 중인 영상 길이(초) */
  get duration() {
    return this.gops.length ? this.gops.at(-1).end - this.gops[0].start : 0;
  }

  pushVideo(packet) {
    if (packet.type === 'key') {
      this.gops.push({ start: packet.timestamp, end: packet.timestamp, bytes: 0, packets: [] });
      this.#evict();
    }
    const gop = this.gops.at(-1);
    if (!gop) return; // 첫 키프레임 전의 프레임은 쓸 수 없음
    gop.packets.push(packet);
    gop.bytes += packet.byteLength;
    gop.end = Math.max(gop.end, packet.timestamp + packet.duration);
    this.videoBytes += packet.byteLength;
  }

  pushAudio(packet) {
    if (!this.gops.length) return;
    this.audio.push(packet);
    this.audioBytes += packet.byteLength;
  }

  /**
   * 최근 seconds초를 꺼낸다. 시작은 그 시각 이전의 마지막 키프레임이라 실제 길이는
   * seconds 이상, seconds + 키프레임 간격 이하가 된다.
   */
  snapshot(seconds = this.maxSeconds) {
    if (!this.gops.length) return null;
    const cutoff = this.gops.at(-1).end - seconds;
    let i = this.gops.length - 1;
    while (i > 0 && this.gops[i].start > cutoff) i--;
    const gops = this.gops.slice(i);
    const start = gops[0].start;
    return {
      video: gops.flatMap((g) => g.packets),
      audio: this.audio.filter((p) => p.timestamp >= start),
      duration: gops.at(-1).end - start,
    };
  }

  clear() {
    this.gops = [];
    this.audio = [];
    this.videoBytes = 0;
    this.audioBytes = 0;
  }

  #evict() {
    const latest = this.gops.at(-1).start;
    // 두 번째 GOP가 이미 기준 시각보다 앞이면 첫 GOP는 없어도 maxSeconds를 채울 수 있다
    while (this.gops.length > 2 && this.gops[1].start <= latest - this.maxSeconds) this.#dropOldest();
    while (this.gops.length > 2 && this.bytes > this.maxBytes) this.#dropOldest();

    const start = this.gops[0].start;
    let n = 0;
    while (n < this.audio.length && this.audio[n].timestamp < start) {
      this.audioBytes -= this.audio[n].byteLength;
      n++;
    }
    if (n) this.audio.splice(0, n);
  }

  #dropOldest() {
    const gop = this.gops.shift();
    this.videoBytes -= gop.bytes;
  }
}
