// Firefox(B-프레임) 저장 실패 재현: 키프레임 시각이 앞 GOP의 가장 큰 타임스탬프보다 조금 작을 때 MP4로 묶이는지.
// 개발 서버의 아무 시험 페이지 콘솔에서: await (await import('/test/mux-gop.js')).run()
// 보정이 쌓이지 않는지(MP4 끝 시각이 원래와 같은지)도 본다.
import { EncodedPacket } from 'mediabunny';
import { muxMp4 } from '../src/mux/mp4.js';
import { inspectMp4 } from '../src/output/diagnose.js';

/** 10초(키프레임 1초마다) 영상을 인코딩해 패킷과 decoderConfig를 돌려준다 */
async function encode() {
  const packets = [];
  let decoderConfig = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig) decoderConfig = meta.decoderConfig;
      packets.push(EncodedPacket.fromEncodedChunk(chunk));
    },
    error: (e) => console.error(e),
  });
  enc.configure({ codec: 'avc1.42001f', width: 320, height: 240, bitrate: 1e6, framerate: 30, avc: { format: 'avc' } });
  const canvas = new OffscreenCanvas(320, 240);
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = `hsl(${i * 4}, 70%, 50%)`;
    ctx.fillRect(0, 0, 320, 240);
    const frame = new VideoFrame(canvas, { timestamp: 5_000_000 + i * 33_333, duration: 33_333 });
    enc.encode(frame, { keyFrame: i % 30 === 0 });
    frame.close();
  }
  await enc.flush();
  enc.close();
  return { packets, decoderConfig };
}

/**
 * @param {number} lateMs 앞 GOP 마지막 프레임을 다음 키프레임보다 이만큼 늦게 만든다 (Firefox에서 본 값은 0.02 ~ 49ms)
 * @param {number} earlyMs 키프레임 바로 뒤 프레임을 앞 GOP 끝보다 이만큼 이르게 만든다 (Firefox에서 본 값 약 7ms)
 */
export async function run(lateMs = 0.02, earlyMs = 0) {
  const { packets, decoderConfig } = await encode();
  const broken = packets.map((p, i) => {
    const next = packets[i + 1];
    if (lateMs && next?.type === 'key') return p.clone({ timestamp: next.timestamp + lateMs / 1000 });
    // 키프레임 바로 뒤 프레임: 앞 GOP 마지막 프레임(키프레임 바로 앞)보다 earlyMs 이르게
    if (earlyMs && i >= 2 && packets[i - 1].type === 'key' && i - 1 > 0) {
      return p.clone({ timestamp: packets[i - 2].timestamp - earlyMs / 1000 });
    }
    return p;
  });
  const base = broken[0].timestamp;
  const last = broken.at(-1);
  const inputEnd = +(last.timestamp + last.duration - base).toFixed(4);
  try {
    const { blob, gopFix } = await muxMp4({ video: { packets: broken, decoderConfig } });
    const mp4 = await inspectMp4(blob);
    return { ok: true, gopFix, count: mp4.video.count, inputEnd, mp4End: mp4.video.end, mp4Duration: mp4.video.duration };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
