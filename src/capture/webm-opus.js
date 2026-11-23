/**
 * MediaRecorder가 내놓는 WebM(Opus) 조각을 이어 받아 Opus 패킷을 꺼내는 작은 스트리밍 파서.
 * MediaRecorder의 WebM은 Segment·Cluster 크기가 "모름"으로 적혀 끝을 알 수 없으므로,
 * 필요한 상위 요소는 안으로 들어가기만 하고 나머지는 크기만큼 건너뛰며 순서대로 읽는다.
 */

// 안으로 들어가 읽는 상위 요소
const SEGMENT = 0x18538067;
const CLUSTER = 0x1f43b675;
const TRACKS = 0x1654ae6b;
const TRACK_ENTRY = 0xae;
const INFO = 0x1549a966;
const AUDIO = 0xe1;
const BLOCK_GROUP = 0xa0;
const DESCEND = new Set([SEGMENT, CLUSTER, TRACKS, TRACK_ENTRY, INFO, AUDIO, BLOCK_GROUP]);
// 값을 읽는 요소
const TIMECODE_SCALE = 0x2ad7b1;
const CLUSTER_TIMECODE = 0xe7;
const SIMPLE_BLOCK = 0xa3;
const BLOCK = 0xa1;
const CODEC_ID = 0x86;
const CODEC_PRIVATE = 0x63a2;
const CHANNELS = 0x9f;

/** Opus 패킷 하나의 길이(초). TOC 바이트로 계산한다 (RFC 6716 3.1) */
export function opusPacketDuration(data) {
  if (!data.length) return 0;
  const toc = data[0];
  const config = toc >> 3;
  let frameMs;
  if (config < 12) frameMs = [10, 20, 40, 60][config & 3];
  else if (config < 16) frameMs = [10, 20][config & 1];
  else frameMs = [2.5, 5, 10, 20][config & 3];
  const code = toc & 3;
  const frames = code === 0 ? 1 : code === 3 ? (data[1] ?? 0) & 0x3f : 2;
  return (frameMs * frames) / 1000;
}

export class WebmOpusParser {
  constructor() {
    this.buf = new Uint8Array(0);
    this.pos = 0;
    this.timecodeScale = 1_000_000; // ns
    this.clusterTime = 0;
    this.codecId = null;
    this.codecPrivate = null; // OpusHead
    this.channels = null;
    this.stats = { packets: 0, laced: 0 };
  }

  /**
   * 조각을 넣고, 이번에 완성된 패킷들을 돌려준다.
   * @param {Uint8Array} bytes
   * @returns {{ data: Uint8Array, time: number, duration: number }[]} time: 녹음 시작 기준 초
   */
  push(bytes) {
    // 읽은 부분은 버리고 새 조각을 이어 붙인다
    const rest = this.buf.subarray(this.pos);
    const merged = new Uint8Array(rest.length + bytes.length);
    merged.set(rest, 0);
    merged.set(bytes, rest.length);
    this.buf = merged;
    this.pos = 0;

    const out = [];
    for (;;) {
      const start = this.pos;
      const id = this.#readId();
      if (id === null) break;
      const size = this.#readSize();
      if (size === null) {
        this.pos = start;
        break;
      }
      if (DESCEND.has(id)) {
        if (id === CLUSTER) this.clusterTime = 0;
        continue; // 크기와 상관없이 안으로 들어가 자식을 읽는다
      }
      if (size === Infinity || this.pos + size > this.buf.length) {
        this.pos = start; // 아직 다 오지 않음
        break;
      }
      const body = this.buf.subarray(this.pos, this.pos + size);
      this.pos += size;
      switch (id) {
        case TIMECODE_SCALE:
          this.timecodeScale = readUint(body);
          break;
        case CLUSTER_TIMECODE:
          this.clusterTime = readUint(body);
          break;
        case CODEC_ID:
          this.codecId = new TextDecoder().decode(body);
          break;
        case CODEC_PRIVATE:
          this.codecPrivate = body.slice();
          break;
        case CHANNELS:
          this.channels = readUint(body);
          break;
        case SIMPLE_BLOCK:
        case BLOCK: {
          const p = this.#block(body);
          if (p) out.push(p);
          break;
        }
        default:
          break; // 필요 없는 요소는 건너뛴다
      }
    }
    return out;
  }

  #block(body) {
    // 트랙 번호(vint) + 상대 시각(int16) + 플래그 + 데이터. 트랙은 하나뿐이라 번호는 보지 않는다
    let p = 0;
    const first = body[0];
    let len = 1;
    while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
    p += len;
    const rel = (body[p] << 8) | body[p + 1];
    const relSigned = rel & 0x8000 ? rel - 0x10000 : rel;
    const flags = body[p + 2];
    p += 3;
    if (flags & 0x06) {
      this.stats.laced++; // 레이싱은 MediaRecorder가 쓰지 않으므로 지원하지 않는다
      return null;
    }
    const data = body.slice(p);
    this.stats.packets++;
    return {
      data,
      time: ((this.clusterTime + relSigned) * this.timecodeScale) / 1e9,
      duration: opusPacketDuration(data),
    };
  }

  /** EBML ID (표시 비트를 남긴 채) */
  #readId() {
    if (this.pos >= this.buf.length) return null;
    const first = this.buf[this.pos];
    let len = 1;
    while (len <= 4 && !(first & (0x80 >> (len - 1)))) len++;
    if (len > 4 || this.pos + len > this.buf.length) return null;
    let id = 0;
    for (let i = 0; i < len; i++) id = id * 256 + this.buf[this.pos + i];
    this.pos += len;
    return id;
  }

  /** 요소 크기. 모든 값 비트가 1이면 "모름"(Infinity). 아직 바이트가 모자라면 null */
  #readSize() {
    if (this.pos >= this.buf.length) return null;
    const first = this.buf[this.pos];
    let len = 1;
    while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
    if (len > 8 || this.pos + len > this.buf.length) return null;
    let value = first & (0xff >> len);
    let allOnes = value === 0xff >> len;
    for (let i = 1; i < len; i++) {
      const b = this.buf[this.pos + i];
      if (b !== 0xff) allOnes = false;
      value = value * 256 + b;
    }
    this.pos += len;
    return allOnes ? Infinity : value;
  }
}

function readUint(body) {
  let v = 0;
  for (const b of body) v = v * 256 + b;
  return v;
}
