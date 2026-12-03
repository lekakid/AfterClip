import { isPreviewVideo } from '../record/detector.js';

export const MIN_VIDEO_W = 240; // 이보다 작게 보이는 영상 위에는 버튼 줄을 띄우지 않는다
const MIN_VISIBLE = 0.25; // 영상 높이(화면보다 크면 화면 높이)에서 화면에 보여야 하는 비율

/**
 * 영상에서 화면(이 프레임의 창) 안에 보이는 부분. 조금만 보이면 null.
 * YouTube는 영상이 끝나면 <video>를 위로 옮겨(y=-721) 아래 끝만 화면 맨 위 머리말 줄 뒤에 걸쳐 두므로,
 * 영상 전체 크기로 판정하면 머리말 줄 위의 마우스가 영상 위로 잡혀 버튼 줄이 화면 맨 위에 뜬다.
 * @param {HTMLVideoElement | null} v
 * @param {number} [minW] 보이는 폭이 이보다 작으면 null
 * @returns {{ left: number, top: number, right: number, bottom: number, width: number, height: number } | null}
 */
export function visibleRect(v, minW = MIN_VIDEO_W) {
  if (!v?.isConnected) return null;
  const r = v.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const left = Math.max(r.left, 0);
  const top = Math.max(r.top, 0);
  const right = Math.min(r.right, innerWidth);
  const bottom = Math.min(r.bottom, innerHeight);
  const width = right - left;
  const height = bottom - top;
  if (width < Math.max(1, minW) || height <= 0 || height < Math.min(r.height, innerHeight) * MIN_VISIBLE) return null;
  return { left, top, right, bottom, width, height };
}

const inside = (r, p) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;

/**
 * 문서에서 마지막 마우스 위치를 기억해, 그 위치가 영상(getVideo) 위인지 알려 준다.
 * 영상은 화면에 보이는 부분만 본다 (visibleRect).
 * 마우스가 창(또는 iframe) 밖으로 나가면 pointermove가 더 오지 않으므로 위치를 지운다.
 * @param {() => HTMLVideoElement | null} getVideo
 * @param {() => boolean} anyVideo videoUnder()가 녹화 대상이 아닌 영상도 찾을지 (passive 프레임은 false)
 */
export function trackPointer(getVideo, anyVideo) {
  let pos = null;
  let last = false;
  const listeners = new Set();
  const onTarget = () => {
    const r = pos && visibleRect(getVideo(), 1);
    return !!r && inside(r, pos);
  };
  const notify = () => {
    if (!listeners.size) return;
    const now = onTarget();
    if (now === last) return;
    last = now;
    for (const fn of listeners) fn(now);
  };
  document.addEventListener('pointermove', (e) => {
    pos = { x: e.clientX, y: e.clientY };
    notify();
  }, { capture: true, passive: true });
  document.addEventListener('mouseout', (e) => {
    if (e.relatedTarget) return;
    pos = null;
    notify();
  }, { capture: true, passive: true });
  /** 마우스 아래 영상. 녹화 대상을 먼저 보고, 없으면 보이는 영상 중 가장 작은 것 (위에 얹힌 쪽일 가능성이 큼, 미리보기 제외) */
  const videoUnder = () => {
    if (onTarget()) return getVideo();
    if (!pos || !anyVideo()) return null;
    let best = null;
    let bestArea = Infinity;
    for (const v of document.querySelectorAll('video')) {
      const r = visibleRect(v);
      if (!r || !inside(r, pos) || isPreviewVideo(v)) continue;
      if (r.width * r.height < bestArea) [best, bestArea] = [v, r.width * r.height];
    }
    return best;
  };
  return {
    onTarget,
    videoUnder,
    onChange(fn) {
      listeners.add(fn);
      last = onTarget();
    },
  };
}
