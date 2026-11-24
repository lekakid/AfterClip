/**
 * 녹화·영상 위 버튼·단축키가 동작할 사이트 (사용자가 고름). '*.example.com'은 example.com과 그 하위 도메인 모두.
 *
 * 스크립트 자체는 모든 페이지에서 돈다 (vite.config.js의 @match). 여기 없는 페이지에서는 녹화하지 않고,
 * 최상위 프레임만 여기 있는 사이트의 iframe(다른 사이트에 박힌 YouTube·Twitch 임베드 등)을 돕는다:
 * 설정 창을 최상위에 띄우고, iframe의 녹화본을 대신 저장하고, 메뉴·단축키를 그 iframe에 넘긴다 (main.js).
 * DRM 사이트(넷플릭스 등)는 녹화할 수 없어 넣지 않는다.
 */
export const SITES = [
  // 국내
  '*.naver.com', // 치지직, 네이버 TV·스포츠
  '*.sooplive.co.kr', '*.afreecatv.com', // SOOP(아프리카TV)
  '*.daum.net', 'tv.kakao.com', 'play-tv.kakao.com', // 다음/카카오
  // 해외 방송·동영상
  '*.youtube.com', '*.youtube-nocookie.com',
  '*.twitch.tv',
  '*.kick.com',
  '*.vimeo.com',
  // SNS
  '*.x.com', '*.twitter.com',
  '*.instagram.com',
  '*.tiktok.com',
  '*.reddit.com',
  // 기타
  '*.bilibili.com',
  '*.facebook.com',
  '*.dailymotion.com',
  '*.streamable.com',
];

/** 호스트가 SITES에 드는지 (대소문자·끝의 점 무시) */
export function isSupportedHost(hostname = location.hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  return SITES.some((p) => (p.startsWith('*.') ? host === p.slice(2) || host.endsWith(p.slice(1)) : host === p));
}
