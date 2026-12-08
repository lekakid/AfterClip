/**
 * 녹화·영상 위 버튼·단축키가 동작할 사이트 (사용자가 고름). '*.example.com'은 example.com과 그 하위 도메인 모두.
 *
 * 스크립트 자체는 모든 페이지에서 돈다 (vite.config.js의 @match). 여기 없는 페이지에서는 녹화하지 않고,
 * 최상위 프레임만 여기 있는 사이트의 iframe(다른 사이트에 박힌 YouTube·Twitch 임베드 등)을 돕는다:
 * 설정 창을 최상위에 띄우고, iframe의 녹화본을 대신 저장하고, 메뉴·단축키를 그 iframe에 넘긴다 (main.js).
 * DRM 사이트(넷플릭스 등)는 녹화할 수 없어 넣지 않는다.
 *
 * 사이트마다 동작을 고른다 (설정 창, GM 저장소 `siteModes` = { [id]: 'off' | 'manual' | 'auto' }, main.js).
 * - off(사용 안 함): 목록에 없는 사이트처럼 다룬다.
 * - manual(수동, 기본): 녹화 대기 상태로 시작해 영상 위 시작 버튼이나 단축키로 녹화를 켠다.
 * - auto(자동): 영상이 재생되면 바로 녹화한다.
 * id는 저장소에 남으므로 바꾸지 않는다.
 * titles: 그 사이트가 페이지 제목 앞뒤에 붙이는 이름 ('영상 - YouTube'). 파일 이름의 <제목>에서 뗀다 (output/file-name.js).
 *
 * 목록에 없는 사이트는 사용자가 설정 창에서 호스트로 추가한다 (GM 저장소 `customSites` = ['example.com', '*.example.org', …]).
 * 추가한 사이트의 id는 'custom:<호스트>'이고 동작은 같은 `siteModes`에 둔다. main.js가 setCustomSites로 넣어 준다.
 */
export const SITES = [
  // 국내
  { id: 'naver', name: '네이버 (치지직·TV·스포츠)', hosts: ['*.naver.com'], titles: ['치지직', 'CHZZK', 'NAVER', '네이버', '네이버 TV', '네이버TV', 'NAVER TV', '네이버 스포츠', '네이버 블로그', '네이버 카페'] },
  { id: 'soop', name: 'SOOP (아프리카TV)', hosts: ['*.sooplive.com', '*.sooplive.co.kr', '*.afreecatv.com'], titles: ['SOOP', '숲', '아프리카TV', 'AfreecaTV'] },
  { id: 'kakao', name: '다음·카카오TV', hosts: ['*.daum.net', 'tv.kakao.com', 'play-tv.kakao.com'], titles: ['다음', 'Daum', '카카오TV', 'Kakao TV'] },
  // 해외 방송·동영상
  { id: 'youtube', name: 'YouTube', hosts: ['*.youtube.com', '*.youtube-nocookie.com'], titles: ['YouTube'] },
  { id: 'twitch', name: 'Twitch', hosts: ['*.twitch.tv'], titles: ['Twitch'] },
  { id: 'kick', name: 'Kick', hosts: ['*.kick.com'], titles: ['Kick'] },
  { id: 'twitcasting', name: '트위캐스 (TwitCasting)', hosts: ['*.twitcasting.tv'], titles: ['TwitCasting', 'ツイキャス', '트위캐스'] },
  { id: 'vimeo', name: 'Vimeo', hosts: ['*.vimeo.com'], titles: ['Vimeo'] },
  // SNS
  { id: 'x', name: 'X (트위터)', hosts: ['*.x.com', '*.twitter.com'], titles: ['X', 'Twitter'] },
  { id: 'instagram', name: 'Instagram', hosts: ['*.instagram.com'], titles: ['Instagram'] },
  { id: 'tiktok', name: 'TikTok', hosts: ['*.tiktok.com'], titles: ['TikTok'] },
  { id: 'reddit', name: 'Reddit', hosts: ['*.reddit.com'], titles: ['Reddit'] },
  // 기타
  { id: 'bilibili', name: 'Bilibili', hosts: ['*.bilibili.com'], titles: ['哔哩哔哩_bilibili', 'bilibili', '哔哩哔哩'] },
  { id: 'facebook', name: 'Facebook', hosts: ['*.facebook.com'], titles: ['Facebook'] },
  { id: 'dailymotion', name: 'Dailymotion', hosts: ['*.dailymotion.com'], titles: ['Dailymotion'] },
  { id: 'streamable', name: 'Streamable', hosts: ['*.streamable.com'], titles: ['Streamable'] },
];

const hostMatches = (host, p) => (p.startsWith('*.') ? host === p.slice(2) || host.endsWith(p.slice(1)) : host === p);
const cleanHost = (hostname) => String(hostname).toLowerCase().replace(/\.$/, '');

/** 사용자가 추가한 사이트의 사이트 항목 */
const customSite = (pattern) => ({ id: `custom:${pattern}`, name: pattern, hosts: [pattern], custom: true });
let customSites = [];

/** 사용자가 추가한 사이트 (호스트 패턴 목록, normalizeCustomSites로 맞춤) */
export function setCustomSites(list) {
  customSites = normalizeCustomSites(list).map(customSite);
}

/** 기본 사이트 뒤에 사용자가 추가한 사이트 (같은 호스트면 기본 사이트가 먼저) */
export const allSites = (custom) => (custom ? [...SITES, ...normalizeCustomSites(custom).map(customSite)] : [...SITES, ...customSites]);

/**
 * 입력한 주소를 호스트 패턴으로 ('https://www.Example.com/watch?v=1' → 'www.example.com', '*.example.com'은 그대로).
 * 호스트로 볼 수 없으면 null
 */
export function hostPattern(input) {
  let s = String(input ?? '').trim().toLowerCase();
  if (!s) return null;
  const wild = s.startsWith('*.');
  if (wild) s = s.slice(2);
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/^[^@]*@/, '').replace(/:\d*$/, '').replace(/\.$/, '');
  // IPv6는 받지 않는다. 각 이름은 영문·숫자·하이픈(국제 도메인은 punycode), 'localhost' 같은 한 단어 호스트도 됨
  if (!/^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?)*$/.test(s) || s.length > 253) return null;
  return wild ? `*.${s}` : s;
}

/** 저장된 사용자 사이트를 겹치지 않는 호스트 패턴 목록으로 (깨진 값은 뺀다) */
export function normalizeCustomSites(value) {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.map((p) => (typeof p === 'string' ? hostPattern(p) : null)).filter(Boolean))].slice(0, 100);
}

/**
 * 호스트가 드는 사이트 (대소문자·끝의 점 무시). 없으면 null
 * @param {string[]} [custom] 사용자 사이트 목록 (없으면 setCustomSites로 넣은 것)
 */
export function siteOf(hostname = location.hostname, custom) {
  const host = cleanHost(hostname);
  return allSites(custom).find((s) => s.hosts.some((p) => hostMatches(host, p))) ?? null;
}

/**
 * 호스트 패턴이 가리키는 곳을 모두 다루는 사이트 (추가하기 전에 확인). 없으면 null.
 * 'a.com'은 그 호스트가 드는 사이트, '*.a.com'은 같은 패턴이나 a.com을 덮는 '*.' 패턴 (a.com 하나만 있으면 하위 도메인은 새로 추가할 수 있다)
 * @param {string[]} [custom]
 */
export function siteCovering(pattern, custom) {
  const wild = pattern.startsWith('*.');
  const host = wild ? pattern.slice(2) : pattern;
  return allSites(custom).find((s) => s.hosts.some((p) => p === pattern || ((!wild || p.startsWith('*.')) && hostMatches(host, p)))) ?? null;
}

/** 사이트별 동작 (SITE_MODE_LABELS 순서로 설정 창에 보인다) */
export const SITE_MODES = ['off', 'manual', 'auto'];
export const SITE_MODE_LABELS = { off: '사용 안 함', manual: '수동', auto: '자동' };
export const DEFAULT_SITE_MODE = 'manual';

/**
 * 호스트의 사이트 동작. 기본·사용자 사이트 어디에도 없는 호스트면 null
 * @param {object} [modes] 저장된 사이트별 동작
 */
export function siteModeOf(hostname = location.hostname, modes = {}) {
  const site = siteOf(hostname);
  return site ? normalizeSiteModes(modes)[site.id] : null;
}

/**
 * 저장된 사이트별 동작을 모든 사이트의 { [id]: 동작 }으로 맞춘다 (없거나 깨진 값은 기본값, 지운 사용자 사이트는 뺀다)
 * @param {string[]} [custom] 사용자 사이트 목록 (없으면 setCustomSites로 넣은 것)
 */
export function normalizeSiteModes(value, custom) {
  const v = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(allSites(custom).map((s) => [s.id, SITE_MODES.includes(v[s.id]) ? v[s.id] : DEFAULT_SITE_MODE]));
}
