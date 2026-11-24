/**
 * 녹화·영상 위 버튼·단축키가 동작할 사이트 (사용자가 고름). '*.example.com'은 example.com과 그 하위 도메인 모두.
 *
 * 스크립트 자체는 모든 페이지에서 돈다 (vite.config.js의 @match). 여기 없는 페이지에서는 녹화하지 않고,
 * 최상위 프레임만 여기 있는 사이트의 iframe(다른 사이트에 박힌 YouTube·Twitch 임베드 등)을 돕는다:
 * 설정 창을 최상위에 띄우고, iframe의 녹화본을 대신 저장하고, 메뉴·단축키를 그 iframe에 넘긴다 (main.js).
 * DRM 사이트(넷플릭스 등)는 녹화할 수 없어 넣지 않는다.
 *
 * 사이트는 설정 창에서 하나씩 끌 수 있다. 끈 사이트의 id 목록은 GM 저장소 `disabledSites`에 둔다 (main.js).
 * 끈 사이트는 목록에 없는 사이트처럼 다룬다. id는 저장소에 남으므로 바꾸지 않는다.
 */
export const SITES = [
  // 국내
  { id: 'naver', name: '네이버 (치지직·TV·스포츠)', hosts: ['*.naver.com'] },
  { id: 'soop', name: 'SOOP (아프리카TV)', hosts: ['*.sooplive.co.kr', '*.afreecatv.com'] },
  { id: 'kakao', name: '다음·카카오TV', hosts: ['*.daum.net', 'tv.kakao.com', 'play-tv.kakao.com'] },
  // 해외 방송·동영상
  { id: 'youtube', name: 'YouTube', hosts: ['*.youtube.com', '*.youtube-nocookie.com'] },
  { id: 'twitch', name: 'Twitch', hosts: ['*.twitch.tv'] },
  { id: 'kick', name: 'Kick', hosts: ['*.kick.com'] },
  { id: 'vimeo', name: 'Vimeo', hosts: ['*.vimeo.com'] },
  // SNS
  { id: 'x', name: 'X (트위터)', hosts: ['*.x.com', '*.twitter.com'] },
  { id: 'instagram', name: 'Instagram', hosts: ['*.instagram.com'] },
  { id: 'tiktok', name: 'TikTok', hosts: ['*.tiktok.com'] },
  { id: 'reddit', name: 'Reddit', hosts: ['*.reddit.com'] },
  // 기타
  { id: 'bilibili', name: 'Bilibili', hosts: ['*.bilibili.com'] },
  { id: 'facebook', name: 'Facebook', hosts: ['*.facebook.com'] },
  { id: 'dailymotion', name: 'Dailymotion', hosts: ['*.dailymotion.com'] },
  { id: 'streamable', name: 'Streamable', hosts: ['*.streamable.com'] },
];

const hostMatches = (host, p) => (p.startsWith('*.') ? host === p.slice(2) || host.endsWith(p.slice(1)) : host === p);

/** 호스트가 드는 사이트 (대소문자·끝의 점 무시). 없으면 null */
export function siteOf(hostname = location.hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  return SITES.find((s) => s.hosts.some((p) => hostMatches(host, p))) ?? null;
}

/**
 * 호스트가 SITES에 들고 꺼져 있지 않은지
 * @param {string[]} [disabled] 끈 사이트 id 목록
 */
export function isSupportedHost(hostname = location.hostname, disabled = []) {
  const site = siteOf(hostname);
  return !!site && !normalizeDisabled(disabled).includes(site.id);
}

/** 저장된 끈 사이트 목록을 지금 있는 id만 남긴 배열로 맞춘다 (값이 깨졌거나 없어진 사이트) */
export function normalizeDisabled(value) {
  return Array.isArray(value) ? SITES.map((s) => s.id).filter((id) => value.includes(id)) : [];
}
