/** 스크린샷: 영상의 지금 프레임 → 이미지 (클립보드용 압축 없는 PNG, 파일(PNG·JPG·WebP)·다른 탭에 보낼 압축한 PNG) */

/** 스크린샷 파일 유형 → MIME (prefs/defaults.js SHOT_FORMATS) */
export const SHOT_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
/** JPG·WebP 화질 (canvas.toBlob quality). 0.92는 Chrome·Firefox JPEG 기본값 */
const LOSSY_QUALITY = 0.92;

/** MIME → 확장자. 브라우저가 요청한 유형을 만들지 못해 PNG로 돌려준 경우에도 맞는 확장자를 붙이게 */
export const shotExt = (type) => Object.keys(SHOT_TYPES).find((k) => SHOT_TYPES[k] === type) ?? 'png';

/**
 * 영상의 지금 프레임을 원본 해상도 PNG로. 교차 출처 영상이면 바로 SecurityError.
 * 그리기는 바로 하고 PNG(blob)는 Promise로 돌려준다: 클립보드에 넣을 때 사용자 동작(클릭) 직후
 * clipboard.write를 기다림 없이 불러야 하므로 (ClipboardItem은 Promise<Blob>을 받는다).
 * @param {HTMLVideoElement} video
 * @param {{ raw?: boolean, stamp?: string, stampSource?: string, format?: string }} [opts] raw: 클립보드용 압축 없는 PNG (rawPng). 아니면 file()
 *   format: file()의 유형 (SHOT_TYPES 키). 기본 png (다른 탭에 보낼 것)
 *   stamp: 캡쳐 시각을 찍을 구석 (prefs/defaults.js STAMP_CORNERS). 빈 문자열이면 찍지 않는다
 *   stampSource: 찍을 시각 (STAMP_SOURCES). 'video'는 영상 재생 위치, 'clock'은 지금 날짜·시계 시각, 'clock-time'은 날짜를 뺀 시계 시각
 * @returns {{ width: number, height: number, blob: Promise<Blob>, file: () => Promise<Blob>, canvas: HTMLCanvasElement }}
 *   canvas: 그린 프레임 (연사가 미리보기를 줄여 그릴 때)
 *   file: 같은 프레임을 format으로 압축한 이미지 (파일로 저장할 때, 클립보드에 넣지 못해 파일로 대신 저장할 때)
 */
export function captureFrame(video, { raw = false, stamp = '', stampSource = 'video', format = 'png' } = {}) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h || video.readyState < 2) throw new Error('아직 표시된 화면이 없음');
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, w, h);
  const mark = stamp ? stampOf(video, stampSource) : null;
  if (mark) drawStamp(ctx, w, h, mark, stamp);
  let packed = null;
  const file = () => (packed ??= canvasBlob(canvas, SHOT_TYPES[format] ?? SHOT_TYPES.png));
  // 교차 출처 영상을 그린 캔버스는 읽을 수 없다: toBlob·getImageData가 바로 SecurityError를 던진다
  return { width: w, height: h, blob: raw ? rawPng(ctx, w, h) : file(), file, canvas };
}

/**
 * 찍을 캡쳐 시각 (그림 종류와 글자). 찍지 않으면 null.
 * 'video': 재생 그림 + 영상 재생 위치 HH:MM:SS. 라이브(길이가 Infinity)는 재생 위치가 영상 속 시각이 아니므로 찍지 않는다.
 * 'clock': 시계 그림 + 캡쳐한 때의 지역 날짜·시각 YYYY.MM.DD HH:MM:SS (라이브도 찍는다). 'clock-time'은 날짜를 뺀 HH:MM:SS
 * @returns {{ icon: 'play' | 'clock', text: string } | null}
 */
export function stampOf(video, source, now = new Date()) {
  if (source === 'clock' || source === 'clock-time') {
    const time = stampText(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
    if (source === 'clock-time') return { icon: 'clock', text: time };
    const p = (n) => String(n).padStart(2, '0');
    return { icon: 'clock', text: `${now.getFullYear()}.${p(now.getMonth() + 1)}.${p(now.getDate())} ${time}` };
  }
  return Number.isFinite(video.duration) ? { icon: 'play', text: stampText(video.currentTime) } : null;
}

/** 시각 HH:MM:SS (시는 99를 넘으면 그대로 늘어난다) */
export function stampText(seconds) {
  const t = Math.max(0, Math.floor(seconds || 0));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(t / 3600))}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`;
}

const STAMP_SIZE = 0.035; // 글자 크기: 프레임 짧은 변에 대한 비율 (1080p → 38px)
const STAMP_MARGIN = 1; // 프레임 가장자리와의 여백: 글자 크기에 대한 비율

/**
 * 프레임 구석에 캡쳐 시각을 그린다: 그림(재생 삼각형·시계) + 글자, 흰색 + 검은 그림자
 * (밝은·흰 화면에서도 읽히게 그림자를 두 번 겹친다). 그림은 글꼴에 따라 달라지지 않게 직접 그린다.
 * 캔버스라 ui/theme.css 변수를 쓸 수 없어 글꼴은 system-ui로 정한다.
 * @param {{ icon: 'play' | 'clock', text: string }} mark stampOf
 * @param {string} corner 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
 */
function drawStamp(ctx, w, h, { icon, text }, corner) {
  const size = Math.max(12, Math.round(Math.min(w, h) * STAMP_SIZE));
  const margin = Math.round(size * STAMP_MARGIN);
  ctx.save();
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const iconWidth = icon === 'clock' ? size * 0.76 : size * 0.68;
  const gap = size * 0.3;
  const width = iconWidth + gap + ctx.measureText(text).width;
  const ascent = size * 0.74; // 숫자 높이 (글꼴마다 조금 달라 글자 크기 비율로 잡는다)
  const descent = size * 0.22;
  const x = corner.endsWith('right') ? w - margin - width : margin;
  const y = corner.startsWith('bottom') ? h - margin - descent : margin + ascent;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = size * 0.25;
  ctx.shadowOffsetY = size * 0.05;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  // 그림은 숫자 높이(기준선 위 0.78) 안에 가운데로
  const mid = y - size * 0.39;
  for (let i = 0; i < 2; i++) {
    if (icon === 'clock') {
      const r = size * 0.38;
      const cx = x + r;
      ctx.lineWidth = size * 0.09;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(cx, mid, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, mid - r * 0.6);
      ctx.lineTo(cx, mid);
      ctx.lineTo(cx + r * 0.45, mid + r * 0.2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, mid - size * 0.39);
      ctx.lineTo(x + size * 0.68, mid);
      ctx.lineTo(x, mid + size * 0.39);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillText(text, x + iconWidth + gap, y);
  }
  ctx.restore();
}

/** canvas.toBlob을 Promise로 (Chrome은 메인 스레드가 한가할 때 조금씩 압축한다). JPG·WebP는 LOSSY_QUALITY */
function canvasBlob(canvas, type = SHOT_TYPES.png) {
  let done;
  const blob = new Promise((resolve, reject) => {
    done = { resolve, reject };
  });
  canvas.toBlob((b) => (b ? done.resolve(b) : done.reject(new Error('이미지를 만들지 못함'))), type, type === SHOT_TYPES.png ? undefined : LOSSY_QUALITY);
  return blob;
}

/**
 * 받은 PNG(다른 프레임·탭이 찍은 것)를 파일 유형으로 바꾼다. PNG면 그대로 (recompress면 PNG도 다시 압축).
 * @param {Blob} blob PNG
 * @param {string} format SHOT_TYPES 키
 * @param {{ recompress?: boolean }} [opts] recompress: 클립보드용 압축 없는 PNG를 파일로 저장할 때
 * @returns {Promise<Blob>}
 */
export async function convertImage(blob, format, { recompress = false } = {}) {
  const type = SHOT_TYPES[format];
  if (!type || (type === blob.type && !recompress)) return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvasBlob(canvas, type);
}

/*
 * 클립보드용 압축 없는 PNG. Chrome은 클립보드에 받은 PNG를 브라우저 프로세스에서 풀어 다시 압축해 넣으므로
 * 여기서 압축할 필요가 없다. 압축한 PNG는 메인 스레드를 비켜 갈 길이 없다: toBlob은 페이지가 한가할 때만 압축해
 * YouTube에서 영상을 넘긴 직후처럼 바쁘면 1~2초 밀리고, toDataURL·CompressionStream은 그동안 페이지를 멈춰
 * 4K면 녹화 시계가 구간을 잘라 낸다(300ms). Worker는 YouTube CSP(Trusted Types, script-src에 blob: 없음)에 막힌다.
 * 행을 조금씩 읽어(getImageData) 필터 0 + RGB로 바꾸고 zlib stored 블록에 담는다. RAW_SLICE_MS마다 쉬어 간다
 * (4K 한 번에 최대 약 70ms, 1080p 약 25ms). 첫 조각은 바로 해서 교차 출처면 여기서 던진다.
 */
const RAW_SLICE_MS = 10;
const STORED_MAX = 65535; // stored 블록 하나의 최대 바이트
const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let crcTable = null; // 256 × 4 (4바이트씩 계산, slicing-by-4)

function crc32(c, bytes) {
  const t = crcTable;
  const n = bytes.length;
  let i = 0;
  for (const end = n - 3; i < end; i += 4) {
    c ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    c = t[768 + (c & 255)] ^ t[512 + ((c >>> 8) & 255)] ^ t[256 + ((c >>> 16) & 255)] ^ t[c >>> 24];
  }
  for (; i < n; i++) c = t[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return c;
}

const be32 = (v) => new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);

/** PNG 청크: 길이 + 종류 + 데이터 + CRC32(종류 + 데이터) */
function pngChunk(type, data) {
  const name = new Uint8Array([...type].map((ch) => ch.charCodeAt(0)));
  return [be32(data.length), name, data, be32((crc32(crc32(-1, name), data) ^ -1) >>> 0)];
}

/** 다른 작업(녹화·페이지)에 차례를 넘긴다. setTimeout은 숨은 탭에서 1초까지 늦춰진다 */
function nextTask() {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });
}

function rawPng(ctx, width, height) {
  if (!crcTable) {
    crcTable = new Int32Array(1024);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
    for (let n = 0; n < 256; n++) for (let k = 1; k < 4; k++) crcTable[k * 256 + n] = (crcTable[(k - 1) * 256 + n] >>> 8) ^ crcTable[crcTable[(k - 1) * 256 + n] & 255];
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // 8비트
  ihdr[9] = 2; // RGB (알파는 버림: 영상 프레임은 불투명)
  const parts = [PNG_SIG, ...pngChunk('IHDR', ihdr)];
  const rowLen = width * 3 + 1; // 필터 바이트 + RGB
  const stripRows = Math.max(1, Math.floor((STORED_MAX * 4) / rowLen)); // 한 번에 읽을 행 (stored 블록 4개쯤)
  let y = 0;
  let a = 1; // Adler-32
  let b = 0;

  const strip = () => {
    const n = Math.min(stripRows, height - y);
    const px = ctx.getImageData(0, y, width, n).data;
    const rows = new Uint8Array(rowLen * n);
    // RGB로 옮기며 Adler-32도 함께 (한 화소: a += R+G+B, b += 3a + 3R + 2G + B). 행마다 나머지를 구한다:
    // 한 행 동안 b가 수조까지 커져도 double로 정확하다
    for (let r = 0, s = 0, d = 0; r < n; r++) {
      rows[d++] = 0; // 필터 없음
      b += a;
      for (let x = 0; x < width; x++, s += 4, d += 3) {
        const R = px[s];
        const G = px[s + 1];
        const B = px[s + 2];
        rows[d] = R;
        rows[d + 1] = G;
        rows[d + 2] = B;
        b += 3 * a + 3 * R + 2 * G + B;
        a += R + G + B;
      }
      a %= 65521;
      b %= 65521;
    }
    const first = y === 0;
    y += n;
    const last = y >= height;
    const blocks = Math.ceil(rows.length / STORED_MAX);
    const data = new Uint8Array((first ? 2 : 0) + blocks * 5 + rows.length + (last ? 4 : 0));
    let o = 0;
    if (first) {
      data[o++] = 0x78; // zlib 머리글 (deflate, 32KB 창)
      data[o++] = 0x01;
    }
    for (let k = 0; k < blocks; k++) {
      const len = Math.min(STORED_MAX, rows.length - k * STORED_MAX);
      data[o++] = last && k === blocks - 1 ? 1 : 0; // 마지막 블록 표시, 종류 00(stored)
      data[o++] = len & 255;
      data[o++] = len >>> 8;
      data[o++] = ~len & 255;
      data[o++] = (~len >>> 8) & 255;
      data.set(rows.subarray(k * STORED_MAX, k * STORED_MAX + len), o);
      o += len;
    }
    if (last) data.set(be32(((b << 16) | a) >>> 0), o);
    parts.push(...pngChunk('IDAT', data)); // IDAT는 여러 개로 나눠도 이어 붙여 읽는다
  };
  const slice = () => {
    const end = performance.now() + RAW_SLICE_MS;
    do strip();
    while (y < height && performance.now() < end);
  };

  slice(); // 첫 조각은 바로: 교차 출처 영상이면 여기서 SecurityError
  return (async () => {
    while (y < height) {
      await nextTask();
      slice();
    }
    parts.push(...pngChunk('IEND', new Uint8Array(0)));
    return new Blob(parts, { type: 'image/png' });
  })();
}
