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
    this.videoFrom = null; // alignTo() 뒤, 이 시각 이후의 키프레임이 올 때까지 영상을 받지 않는다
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
      if (this.videoFrom !== null) {
        if (packet.timestamp < this.videoFrom) return;
        this.videoFrom = null;
      }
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
    this.audio.push(packet);
    this.audioBytes += packet.byteLength;
    // 첫 키프레임 전: 영상 인코더 지연 때문에 같은 시각의 소리가 먼저 도착하므로 버리지 않고 들고 있는다.
    // 키프레임이 오면 #evict()가 그보다 앞선 소리를 버린다. 영상이 오지 않는 동안 쌓이지 않게 2초만 둔다.
    if (!this.gops.length) {
      let n = 0;
      while (n < this.audio.length && this.audio[n].timestamp < packet.timestamp - 2) {
        this.audioBytes -= this.audio[n].byteLength;
        n++;
      }
      if (n) this.audio.splice(0, n);
    }
  }

  /**
   * 최근 seconds초를 꺼낸다. 시작은 그 시각 이전의 마지막 키프레임이라 실제 길이는
   * seconds 이상, seconds + 키프레임 간격 이하가 된다.
   */
  snapshot(seconds = this.maxSeconds, until = Infinity) {
    // until 이후에 시작하는 GOP는 뺀다 (뒤쪽은 키프레임이 필요 없으니 마지막 GOP는 패킷 단위로 자른다)
    let last = this.gops.length - 1;
    while (last > 0 && this.gops[last].start >= until) last--;
    if (last < 0) return null;
    const end = Math.min(this.gops[last].end, until);
    const cutoff = end - seconds;
    let i = last;
    while (i > 0 && this.gops[i].start > cutoff) i--;
    const gops = this.gops.slice(i, last + 1);
    const start = gops[0].start;
    // 디코딩 순서로 until 이후 패킷이 처음 나오는 곳에서 자른다. 타임스탬프로 하나씩 거르면
    // B-프레임(Firefox)이 참조하는 뒤쪽 P-프레임만 빠져 끝부분이 깨질 수 있다.
    const all = gops.flatMap((g) => g.packets);
    const stop = all.findIndex((p) => p.timestamp >= until);
    return {
      video: stop < 0 ? all : all.slice(0, stop),
      audio: this.audio.filter((p) => p.timestamp >= start && p.timestamp < end),
      start,
      end,
      duration: end - start,
    };
  }

  /** 지금까지 담긴 영상의 끝 시각(초). 없으면 null */
  get videoEnd() {
    return this.gops.length ? this.gops.at(-1).end : null;
  }

  /** 지금까지 담긴 소리의 끝 시각(초). 없으면 null */
  get audioEnd() {
    const a = this.audio.at(-1);
    return a ? a.timestamp + a.duration : null;
  }

  /**
   * 지금까지의 영상을 버리고 t초 이후의 키프레임부터 다시 받는다.
   * 소리가 영상보다 늦게 시작할 때 영상 시작을 소리에 맞추려고 쓴다. 그동안 소리는 계속 받는다.
   * (pushAudio는 영상이 없을 때도 소리를 받으므로 따로 처리할 것이 없다)
   */
  alignTo(t) {
    this.gops = [];
    this.videoBytes = 0;
    this.videoFrom = t;
  }

  /** 영상만 비운다 (인코더 설정이 바뀌어 이전 패킷과 함께 묶을 수 없을 때). 앞선 소리는 다음 키프레임 때 정리된다 */
  dropVideo() {
    this.gops = [];
    this.videoBytes = 0;
  }

  /** t초 이후에 시작하는 소리를 버린다 (녹화를 끝낼 때 소리 끝을 영상 끝에 맞춘다) */
  trimAudioAfter(t) {
    let n = this.audio.length;
    while (n > 0 && this.audio[n - 1].timestamp >= t) {
      n--;
      this.audioBytes -= this.audio[n].byteLength;
    }
    this.audio.length = n;
  }

  clear() {
    this.gops = [];
    this.audio = [];
    this.videoBytes = 0;
    this.audioBytes = 0;
    this.videoFrom = null;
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

/**
 * 꺼낸 구간(ReplayBuffer.snapshot)에서 from~to초(절대 시각)만 다시 자른다 (편집 창의 구간 저장).
 * 시작은 from 이전(같은 시각 포함)의 마지막 키프레임이라 from보다 이를 수 있다. 끝은 snapshot()처럼
 * 디코딩 순서로 to 이후 패킷이 처음 나오는 곳에서 자른다 (B-프레임이 참조하는 프레임이 빠지지 않게).
 */
export function sliceSnapshot(snap, from, to) {
  const v = snap.video;
  let k = 0;
  for (let i = 0; i < v.length; i++) if (v[i].type === 'key' && v[i].timestamp <= from + 1e-6) k = i;
  const start = v[k].timestamp;
  const end = Math.min(snap.end, Math.max(to, start));
  let stop = v.findIndex((p, i) => i > k && p.timestamp >= end);
  if (stop < 0) stop = v.length;
  return {
    video: v.slice(k, stop),
    audio: snap.audio.filter((p) => p.timestamp >= start && p.timestamp < end),
    start,
    end,
    duration: end - start,
  };
}
