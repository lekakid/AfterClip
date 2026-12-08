/**
 * 유료·멤버 전용 콘텐츠 판별 (설정 blockPremium, 기본 켜짐).
 * DRM 없이 재생되는 콘텐츠라 녹화·스크린샷이 되지만 크리에이터가 유료로 내놓은 것이라 막는다 (DRM은 replay-session.js precheck).
 *
 * 사이트마다 페이지 구조나 사이트 API를 읽어 판별한다. 단서를 찾지 못하면 막지 않는다 (페이지 구조가 바뀌면 판별이 조용히 실패하므로,
 * 일반 영상까지 막히지 않게 허용 쪽으로 둔다). 판별기가 없는 사이트(사용자가 추가한 사이트 포함)는 막지 않는다.
 * 페이지를 새로 불러오지 않고 영상을 바꾸는 사이트가 있어 manager.js가 1초마다 다시 판별한다:
 * 화면을 읽는 판별은 가벼운 querySelector만, API를 읽는 판별은 주소(영상 번호)마다 한 번 받아 두고 받는 동안은 막지 않는다.
 */

/** 막을 때 보여 줄 이유 */
export const PREMIUM_REASON = '유료·멤버 전용 콘텐츠';

// ---- YouTube (화면) ----

// 멤버십(회원 전용·회원 우선) 배지. 지금 화면은 badge-shape에 ytBadgeShapeMembership(시청 페이지)·
// ytBadgeShapeCommerce(목록 칸), 예전 화면은 badge-style-type-members-only(-first) 클래스를 단다 (글자는 언어마다 달라 보지 않음)
const YT_BADGES = ['.ytBadgeShapeMembership', '.badge-style-type-members-only', '.badge-style-type-members-first'];
const YT_BADGE = YT_BADGES.join(', ');
const YT_WATCH_BADGE = YT_BADGES.map((b) => `ytd-watch-metadata ${b}`).join(', ');

/**
 * 시청 페이지(일반 영상·라이브)는 제목 줄(ytd-watch-metadata)의 배지, 쇼츠는 지금 보이는 쇼츠 칸의 배지를 본다.
 * 다른 영상 목록(추천·검색)에도 같은 배지가 있으므로 지금 재생 중인 영상의 자리에서만 찾는다.
 */
function youtube(video) {
  const reel = video.closest('ytd-reel-video-renderer');
  if (reel) return !!reel.querySelector(YT_BADGE);
  if (!video.closest('#movie_player, ytd-player')) return false;
  const flexy = document.querySelector('ytd-watch-flexy:not([hidden])');
  return !!flexy?.querySelector(YT_WATCH_BADGE);
}

// ---- 사이트 API로 판별 ----

const LIVE_TTL = 60_000; // 라이브는 방송 중에 설정이 바뀔 수 있어 1분마다 다시 받는다
const VOD_TTL = 10 * 60_000;
const RETRY_MS = 30_000; // 받지 못했으면(네트워크·형식 오류) 막지 않고 30초 뒤 다시 받는다
const MAX_CACHE = 100;
const cache = new Map(); // 키 → { paid: boolean | null(받는 중·실패), until }

/**
 * 키(사이트·영상 번호)의 판별 결과. 처음이거나 오래됐으면 받기 시작하고, 받는 동안은 false(막지 않음).
 * @param {string} key
 * @param {number} ttl
 * @param {() => Promise<boolean>} load 유료·멤버 전용이면 true
 */
function cached(key, ttl, load) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now < hit.until) return hit.paid === true;
  const prev = hit?.paid ?? null; // 다시 받는 동안은 앞 결과를 쓴다
  cache.delete(key);
  cache.set(key, { paid: prev, until: Infinity });
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  load().then(
    (paid) => {
      cache.set(key, { paid: !!paid, until: Date.now() + ttl });
      if (!!paid !== prev) console.log('[AfterClip]', `유료·멤버 전용 판별 ${key}: ${paid ? '해당' : '아님'}`);
    },
    (e) => {
      cache.set(key, { paid: prev, until: Date.now() + RETRY_MS });
      console.warn('[AfterClip]', `유료·멤버 전용 판별 실패 ${key} (막지 않음)`, e?.message ?? e);
    },
  );
  return prev === true;
}

/**
 * 치지직: 라이브·다시보기 정보의 membershipBenefitType이 MEMBER_ONLY(구독자 전용)거나 유료 상품(paidProduct)이 붙었으면.
 * 사이트 스크립트가 같은 값으로 시청·채팅을 막는다 (MEMBER_PREFERRED는 막지 않음)
 */
function chzzk(fetchJson) {
  const paidOf = (c) => c?.membershipBenefitType === 'MEMBER_ONLY' || !!c?.paidProduct?.paidProductId;
  return (_video, at) => {
    if (at.hostname !== 'chzzk.naver.com') return false;
    const live = at.pathname.match(/^\/live\/([0-9a-f]{32})/);
    if (live) {
      return cached(`chzzk:live:${live[1]}`, LIVE_TTL, async () => paidOf((await fetchJson({ url: `https://api.chzzk.naver.com/service/v3/channels/${live[1]}/live-detail` })).content));
    }
    const vod = at.pathname.match(/^\/video\/(\d+)/);
    if (vod) return cached(`chzzk:video:${vod[1]}`, VOD_TTL, async () => paidOf((await fetchJson({ url: `https://api.chzzk.naver.com/service/v3/videos/${vod[1]}` })).content));
    return false;
  };
}

// SOOP 다시보기 공개 범위(auth_no): 101 전체, 102 비공개, 103 팬, 104 팬클럽, 105 클럽BJ, 106 매니저, 107 구독(구독 플러스 전용)
const SOOP_SUBSCRIPTION = 107;

/** SOOP: 다시보기 정보의 공개 범위가 구독(107)이거나 PPV(is_ppv)면. 라이브는 판별하지 않는다 */
function soop(fetchJson) {
  return (_video, at) => {
    if (!/^vod\.sooplive\.(com|co\.kr)$/.test(at.hostname)) return false;
    const no = at.pathname.match(/^\/player\/(\d+)/)?.[1];
    if (!no) return false;
    return cached(`soop:${no}`, VOD_TTL, async () => {
      const r = await fetchJson({
        url: 'https://api.m.sooplive.com/station/video/a/view',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `nTitleNo=${no}&nApiLevel=10&nPlaylistIdx=`,
      });
      const d = r?.data;
      if (!d) throw new Error('SOOP 다시보기 정보 없음');
      return Number(d.auth_no) === SOOP_SUBSCRIPTION || d.is_ppv === true;
    });
  };
}

/** Bilibili: 영상 정보가 충전 전용(is_upower_exclusive)이거나 유료(rights.pay·ugc_pay·arc_pay)면 */
function bilibili(fetchJson) {
  return (_video, at) => {
    if (at.hostname !== 'www.bilibili.com') return false;
    const m = at.pathname.match(/^\/video\/(BV\w+|av(\d+))/i);
    if (!m) return false;
    const query = m[2] ? `aid=${m[2]}` : `bvid=${m[1]}`;
    return cached(`bilibili:${m[1]}`, VOD_TTL, async () => {
      const r = await fetchJson({ url: `https://api.bilibili.com/x/web-interface/view?${query}` });
      if (r?.code !== 0 || !r.data) throw new Error(`Bilibili 영상 정보 없음 (${r?.code})`);
      const { is_upower_exclusive: upower, rights = {} } = r.data;
      return !!(upower || rights.pay || rights.ugc_pay || rights.arc_pay);
    });
  };
}

/** 사이트 id(sites.js) → 판별 함수 만들기 (fetchJson을 받아 video → 유료면 true) */
const RULES = {
  youtube: () => youtube,
  naver: chzzk,
  soop,
  bilibili,
};

/**
 * 사이트의 판별 함수. 판별기가 없는 사이트면 null
 * @param {string | undefined} siteId sites.js의 id
 * @param {{ fetchJson?: (req: { url: string, method?: string, headers?: object, body?: string }) => Promise<any> }} [opts]
 *   fetchJson: 사이트 API를 JSON으로 받는다 (main.js가 GM_xmlhttpRequest로 넘김. 없으면 API로 판별하는 사이트는 막지 않음)
 * @returns {((video: HTMLVideoElement, at?: { hostname: string, pathname: string }) => string | null) | null}
 *   at: 판별할 주소 (기본은 지금 페이지. 시험 페이지가 다른 사이트 주소로 판별할 때)
 */
export function premiumRule(siteId, { fetchJson } = {}) {
  const make = RULES[siteId];
  if (!make) return null;
  const rule = make(fetchJson ?? (() => Promise.reject(new Error('fetchJson 없음'))));
  return (video, at = location) => {
    try {
      return rule(video, at) ? PREMIUM_REASON : null;
    } catch {
      return null; // 페이지 구조가 예상과 달라도 녹화를 막지 않는다
    }
  };
}

/** (시험용) 받아 둔 API 판별 결과를 비운다 */
export function clearPremiumCache() {
  cache.clear();
}
