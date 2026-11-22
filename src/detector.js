/** 재생 중인 video 중 가장 큰 것, 없으면 그냥 가장 큰 것 (메타데이터가 있는 것만) */
export function findTargetVideo(root = document) {
  const videos = [...root.querySelectorAll('video')].filter((v) => v.videoWidth > 0);
  const area = (v) => v.clientWidth * v.clientHeight;
  const playing = videos.filter((v) => !v.paused && !v.ended);
  return (playing.length ? playing : videos).sort((a, b) => area(b) - area(a))[0] ?? null;
}
