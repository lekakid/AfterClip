/**
 * 인코더가 준 avcC(AVCDecoderConfigurationRecord)를 바로잡는다.
 * Firefox(160) VideoEncoder의 avcC는 깨져 있다: SPS·PPS 앞에 NAL 헤더 바이트가 한 번 더 붙고(67 67 64 …, 68 68 ce …)
 * 예약 비트가 0이다. Firefox 디코더는 그래도 풀지만 Windows(Media Foundation) 등은 SPS를 잘못 읽어
 * 영상 크기·코덱을 엉뚱하게 보여 준다 (34x4294967286). Firefox는 키프레임 안에 SPS·PPS를 함께 넣으므로
 * 그것으로 avcC를 새로 만든다. 키프레임에 SPS·PPS가 없으면(Chrome) 받은 avcC를 그대로 쓴다.
 *
 * @param {AllowSharedBufferSource} description 인코더가 준 avcC
 * @param {Uint8Array} keyData 같은 때 나온 키프레임 데이터 (길이 접두 NAL)
 * @returns {Uint8Array | null} 새 avcC. 고칠 것이 없거나 고칠 수 없으면 null
 */
export function repairAvcC(description, keyData) {
  const desc = toBytes(description);
  if (desc.length < 7 || desc[0] !== 1) return null;
  const lengthSize = (desc[4] & 3) + 1;
  const sps = [];
  const pps = [];
  for (let p = 0; p + lengthSize <= keyData.length;) {
    let n = 0;
    for (let i = 0; i < lengthSize; i++) n = n * 256 + keyData[p + i];
    p += lengthSize;
    if (n <= 0 || p + n > keyData.length) break;
    const nal = keyData.subarray(p, p + n);
    const type = nal[0] & 0x1f;
    if (type === 7) sps.push(nal);
    else if (type === 8) pps.push(nal);
    else if (type === 5 || type === 1) break; // 슬라이스부터는 볼 필요 없음
    p += n;
  }
  if (!sps.length || !pps.length || sps[0].length < 4) return null;

  const s = sps[0];
  const parts = [Uint8Array.of(1, s[1], s[2], s[3], 0xfc | (lengthSize - 1), 0xe0 | sps.length)];
  for (const nal of sps) parts.push(u16(nal.length), nal);
  parts.push(Uint8Array.of(pps.length));
  for (const nal of pps) parts.push(u16(nal.length), nal);
  if ([100, 110, 122, 144].includes(s[1])) {
    // High 계열 프로필은 크로마 형식·비트 깊이를 덧붙인다 (ISO/IEC 14496-15)
    const ext = highProfileInfo(s);
    if (ext) parts.push(Uint8Array.of(0xfc | ext.chroma, 0xf8 | ext.lumaDepth, 0xf8 | ext.chromaDepth, 0));
  }
  const out = concat(parts);
  return sameBytes(out, desc) ? null : out;
}

/** SPS에서 chroma_format_idc, bit_depth_luma/chroma_minus8 (High 계열 프로필만 있음) */
function highProfileInfo(sps) {
  const rbsp = [];
  for (let i = 1, zeros = 0; i < sps.length; i++) {
    const b = sps[i];
    if (zeros >= 2 && b === 3) { zeros = 0; continue; } // 에뮬레이션 방지 바이트
    zeros = b === 0 ? zeros + 1 : 0;
    rbsp.push(b);
  }
  let bit = 24; // profile_idc, constraint, level_idc 다음
  const read = () => {
    if (bit >= rbsp.length * 8) throw new Error('SPS 끝');
    const v = (rbsp[bit >> 3] >> (7 - (bit & 7))) & 1;
    bit++;
    return v;
  };
  const ue = () => {
    let z = 0;
    while (read() === 0) if (++z > 31) throw new Error('SPS 값 이상');
    let v = 1;
    for (let i = 0; i < z; i++) v = v * 2 + read();
    return v - 1;
  };
  try {
    ue(); // seq_parameter_set_id
    const chroma = ue();
    if (chroma === 3) read(); // separate_colour_plane_flag
    const lumaDepth = ue();
    const chromaDepth = ue();
    if (chroma > 3 || lumaDepth > 7 || chromaDepth > 7) return null;
    return { chroma, lumaDepth, chromaDepth };
  } catch {
    return null;
  }
}

function toBytes(d) {
  return ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
}

const u16 = (n) => Uint8Array.of(n >> 8, n & 0xff);

function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function sameBytes(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
