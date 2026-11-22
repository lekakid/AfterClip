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

export function downloadBuffer(buffer, fileName, type = 'video/mp4') {
  const url = URL.createObjectURL(new Blob([buffer], { type }));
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
