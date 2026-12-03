/**
 * 썸네일에 마우스를 올리면 도는 미리보기 영상인지. 녹화 대상으로 고르지 않고 영상 위 버튼·단축키도 쓰지 않는다.
 * 미리보기는 누르면 그 영상으로 가는 링크(<a>) 안에 있다 (YouTube·Bilibili·치지직·Kick 목록, SOOP 첫 화면.
 * 본 영상 플레이어는 링크 안에 있지 않다). YouTube 미리보기는 링크 구조가 바뀌어도 ytd-video-preview 안이다
 * @param {HTMLVideoElement} v
 */
export const isPreviewVideo = (v) => !!v.closest('a, ytd-video-preview');

/** 재생 중인 video 중 가장 큰 것, 없으면 그냥 가장 큰 것 (메타데이터가 있는 것만, 미리보기 제외) */
export function findTargetVideo(root = document) {
  const videos = [...root.querySelectorAll('video')].filter((v) => v.videoWidth > 0 && !isPreviewVideo(v));
  const area = (v) => v.clientWidth * v.clientHeight;
  const playing = videos.filter((v) => !v.paused && !v.ended);
  return (playing.length ? playing : videos).sort((a, b) => area(b) - area(a))[0] ?? null;
}
