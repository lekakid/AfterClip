const pad = (n) => String(n).padStart(2, '0');

/** 예: 페이지제목_20261122-183005.mp4 */
export function makeFileName(ext = 'mp4', pageTitle = document.title) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const title = (pageTitle || document.title || location.hostname)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${title}_${stamp}.${ext}`;
}

const TYPES = { mp4: 'video/mp4', png: 'image/png' };

/**
 * 영상의 지금 프레임을 원본 해상도 PNG로. 교차 출처 영상이면 SecurityError.
 * 그리기는 바로 하고 PNG(blob)는 Promise로 돌려준다: 클립보드에 넣을 때 사용자 동작(클릭) 직후
 * clipboard.write를 기다림 없이 불러야 하므로 (ClipboardItem은 Promise<Blob>을 받는다).
 * @returns {{ width: number, height: number, blob: Promise<Blob> }}
 */
export function captureFrame(video) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h || video.readyState < 2) throw new Error('아직 표시된 화면이 없음');
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(video, 0, 0, w, h);
  // 교차 출처 영상을 그린 캔버스는 읽을 수 없다: toBlob이 바로 SecurityError를 던진다
  let done;
  const blob = new Promise((resolve, reject) => {
    done = { resolve, reject };
  });
  canvas.toBlob((b) => (b ? done.resolve(b) : done.reject(new Error('이미지를 만들지 못함'))), 'image/png');
  return { width: w, height: h, blob };
}

/** 파일을 내려받는다. data: Blob(MP4) 또는 ArrayBuffer(PNG). Blob은 그대로 써서 사본을 만들지 않는다 */
export function downloadFile(data, fileName, type = TYPES[/\.(\w+)$/.exec(fileName)?.[1]?.toLowerCase()] ?? 'video/mp4') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.documentElement.append(a);
  a.click();
  a.remove();
  // 다운로드가 시작될 시간을 준 뒤 해제
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
