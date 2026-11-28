import { MIN_VIDEO_W } from './overlay.js';

/**
 * 문서에서 마지막 마우스 위치를 기억해, 그 위치가 영상(getVideo) 위인지 알려 준다.
 * 마우스가 창(또는 iframe) 밖으로 나가면 pointermove가 더 오지 않으므로 위치를 지운다.
 * @param {() => HTMLVideoElement | null} getVideo
 * @param {() => boolean} anyVideo videoUnder()가 녹화 대상이 아닌 영상도 찾을지 (passive 프레임은 false)
 */
export function trackPointer(getVideo, anyVideo) {
  let pos = null;
  let last = false;
  const listeners = new Set();
  const onTarget = () => {
    const v = getVideo();
    if (!pos || !v?.isConnected) return false;
    const r = v.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && pos.x >= r.left && pos.x <= r.right && pos.y >= r.top && pos.y <= r.bottom;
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
  /** 마우스 아래 영상. 녹화 대상을 먼저 보고, 없으면 보이는 영상 중 가장 작은 것 (위에 얹힌 쪽일 가능성이 큼) */
  const videoUnder = () => {
    if (onTarget()) return getVideo();
    if (!pos || !anyVideo()) return null;
    let best = null;
    let bestArea = Infinity;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (r.width < MIN_VIDEO_W || r.height <= 0) continue;
      if (pos.x < r.left || pos.x > r.right || pos.y < r.top || pos.y > r.bottom) continue;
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
