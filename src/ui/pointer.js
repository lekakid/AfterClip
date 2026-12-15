import { isPreviewVideo } from '../record/detector.js';
import { fullscreenTarget } from './layer.js';

export const MIN_VIDEO_W = 240; // 이보다 작게 보이는 영상 위에는 버튼 줄을 띄우지 않는다
const MIN_VISIBLE = 0.25; // 영상 높이(화면보다 크면 화면 높이)에서 화면에 보여야 하는 비율
// 영상 위에 얹힌 요소와 영상의 공통 조상을 플레이어(컨트롤·자막·썸네일을 품은 상자)로 볼 크기 (isPlayerBox).
// 넓이로 보면 영상이 화면 대부분을 차지할 때 페이지 전체 상자도 플레이어로 잡히므로 변마다 본다
const PLAYER_FIT = 1.1; // 한 변이 영상의 이 배(+4px) 이내로 맞으면
const PLAYER_LONG_RATIO = 4; // 다른 변은 이 배까지 (9:16 세로 영상이 16:9 플레이어에 든 경우 약 3.2배)
// 영상 위에 떠도 가린 것으로 보지 않는 AfterClip 층 (버튼 줄 자신과 알림. 편집 창·설정 창·연사 창은 화면을 덮으므로 가림)
const OWN_LAYERS = new Set(['AFTERCLIP-OVERLAY', 'AFTERCLIP-NOTICE', 'AFTERCLIP-TOAST']);

/** Shadow DOM 경계를 넘어 올라가는 부모 */
const up = (n) => n.parentNode || n.host || null;

/** a가 b를 (Shadow DOM 경계를 넘어) 품는지. a === b도 참 */
function holds(a, b) {
  for (let n = b; n; n = up(n)) if (n === a) return true;
  return false;
}

/**
 * 좌표 (x, y)에서 영상이 다른 요소에 가려졌는지.
 * 그 자리의 맨 위 요소(AfterClip 버튼 줄·알림 제외)를 본다.
 * - 영상 자신이거나 영상을 품은 조상이면(영상이 pointer-events:none이라 조상이 잡힌 경우 등) 가리지 않음
 * - 전체 화면 요소 안이면 가리지 않음
 * - 영상과의 공통 조상이 플레이어 크기면(isPlayerBox) 플레이어 안의 것(컨트롤 등)으로 보고 가리지 않음
 * - 공통 조상이 플레이어보다 크면(페이지 모달, 메뉴, 다른 패널, 위에 얹힌 iframe) 가림. <body>·<html>은 창 크기로 본다
 * pointer-events:none인 요소는 elementsFromPoint에 잡히지 않아 가림으로 보지 않는다.
 * @param {HTMLVideoElement} v
 */
export function coveredAt(v, x, y) {
  const top = document.elementsFromPoint(x, y).find((e) => !OWN_LAYERS.has(e.nodeName));
  if (!top || holds(top, v)) return false;
  const fs = fullscreenTarget();
  if (fs && holds(fs, top) && holds(fs, v)) return false;
  let common = top;
  while (common && !holds(common, v)) common = up(common);
  if (!(common instanceof Element)) return true;
  const r = v.getBoundingClientRect();
  // <body>·<html>은 문서 길이만큼 길어 상자로 보지 않고 창 크기로 본다.
  // YouTube embed처럼 문서 전체가 플레이어면(컨트롤이 <body> 바로 아래, 영상이 창을 채움) 플레이어로 본다
  if (common === document.body || common === document.documentElement) return !isPlayerBox({ width: innerWidth, height: innerHeight }, r);
  return !isPlayerBox(common.getBoundingClientRect(), r);
}

/** 상자 c가 영상 상자 r을 품은 플레이어 크기인지. 레터박스는 한 변으로만 늘어나므로 한 변이 맞으면 다른 변은 넉넉히 본다 */
function isPlayerBox(c, r) {
  const fitW = c.width <= r.width * PLAYER_FIT + 4;
  const fitH = c.height <= r.height * PLAYER_FIT + 4;
  return (fitW && c.height <= r.height * PLAYER_LONG_RATIO) || (fitH && c.width <= r.width * PLAYER_LONG_RATIO);
}

/** 영상이 CSS로 숨겨졌는지 (조상까지의 opacity:0, visibility:hidden, content-visibility). 상자 크기는 그대로라 visibleRect만으로는 모른다 */
const cssHidden = (v) => typeof v.checkVisibility === 'function'
  && !v.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });

/**
 * 영상에서 화면(이 프레임의 창) 안에 보이는 부분. 조금만 보이거나 CSS로 숨겨졌으면 null.
 * 다른 요소에 가려졌는지는 보지 않는다 (마우스 위치마다 다르므로 coveredAt).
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
  if (cssHidden(v)) return null;
  return { left, top, right, bottom, width, height };
}

const inside = (r, p) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
/** 마우스 위치 p가 영상 v의 보이는 부분 r 안이고 영상이 그 자리에서 가려지지 않았는지 */
const showsAt = (v, r, p) => inside(r, p) && !coveredAt(v, p.x, p.y);

/**
 * 문서에서 마지막 마우스 위치를 기억해, 그 위치가 영상(getVideo) 위인지 알려 준다.
 * 영상은 화면에 보이는 부분만 보고(visibleRect), 마우스 자리에서 다른 요소에 가려졌으면 위가 아닌 것으로 본다(coveredAt).
 * 마우스가 창(또는 iframe) 밖으로 나가면 pointermove가 더 오지 않으므로 위치를 지운다.
 * @param {() => HTMLVideoElement | null} getVideo
 * @param {() => boolean} anyVideo videoUnder()가 녹화 대상이 아닌 영상도 찾을지 (passive 프레임은 false)
 */
export function trackPointer(getVideo, anyVideo) {
  let pos = null;
  let last = false;
  const listeners = new Set();
  const onTarget = () => {
    const v = pos && getVideo();
    const r = v && visibleRect(v, 1);
    return !!r && showsAt(v, r, pos);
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
      if (!r || isPreviewVideo(v) || !showsAt(v, r, pos)) continue;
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
