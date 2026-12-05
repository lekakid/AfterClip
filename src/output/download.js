/** 저장 파일 이름과 내려받기 */
import { fileNameValues, fillFileName } from './file-name.js';

/**
 * 설정의 틀(file-name.js)로 파일 이름을 짓는다. 예: 페이지제목_20261122-183005.mp4
 * @param {'mp4' | 'png' | 'jpg' | 'webp'} ext
 * @param {string} template recordFileName·screenshotFileName
 * @param {Parameters<typeof fileNameValues>[0]} [ctx] 제목은 없으면 이 문서 제목, 호스트는 없으면 이 프레임 호스트
 */
export function makeFileName(ext, template, ctx = {}) {
  const values = fileNameValues({ pageHost: location.hostname, ...ctx, title: ctx.title || document.title, host: ctx.host || location.hostname });
  return `${fillFileName(template, values)}.${ext}`;
}

const TYPES = { mp4: 'video/mp4', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** 파일을 내려받는다. data: Blob(MP4) 또는 ArrayBuffer(스크린샷). Blob은 그대로 써서 사본을 만들지 않는다 */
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
