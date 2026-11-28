// 시험 브라우저 공용 도우미 (chrome.mjs·firefox.mjs·시험 스크립트)
// - 프로필(브라우저 데이터)은 용량이 커서 저장소 밖 ~/.browser-test-profiles/afterclip 에 둔다 (AFTERCLIP_PROFILES 환경 변수로 바꿀 수 있다)
// - 시험 스크립트는 브라우저를 닫지 않는다. 닫을지는 에이전트가 턴이 끝날 때 정한다 (turn-end.mjs, node tools/browser/stop.mjs)
// - 탭은 openPage(browser)로 얻고 releasePage(browser, page)로 치운다. 띄울 때 생긴 빈 탭을 시험 탭으로 쓰고,
//   마지막 탭은 닫지 않고 빈 탭으로 되돌린다 (빈 탭을 남긴 채 옆에 새 탭을 열지 않게)

import os from 'node:os';
import path from 'node:path';
import { USER_PORT, readState } from '../dev-test.mjs';

export const ROOT = process.env.AFTERCLIP_PROFILES ?? path.join(os.homedir(), '.browser-test-profiles', 'afterclip');
export const DOWNLOADS = path.join(ROOT, 'downloads');

/**
 * Firefox가 시험 중에 띄우는 안내를 끄는 설정 (firefox.mjs의 user.js, puppeteer.launch의 extraPrefsFirefox에 함께 넣는다).
 * "작업 표시줄에 고정"·"기본 브라우저로 설정" 같은 안내(Windows 알림·전면 안내·정보 표시줄)는
 * 원격 설정·실험(Nimbus)으로 받은 메시지를 ASRouter가 띄우므로 메시지 제공자와 실험을 모두 끈다
 */
export const QUIET_FIREFOX_PREFS = {
  'browser.shell.checkDefaultBrowser': false,
  'browser.shell.skipDefaultBrowserCheckOnFirstRun': true,
  'browser.shell.didSkipDefaultBrowserCheckOnFirstRun': true,
  'default-browser-agent.enabled': false, // Windows 알림으로 기본 브라우저를 묻는 예약 작업
  'browser.aboutwelcome.enabled': false,
  'browser.startup.upgradeDialog.enabled': false,
  'browser.startup.homepage_override.mstone': 'ignore',
  'startup.homepage_welcome_url': '',
  'startup.homepage_welcome_url.additional': '',
  // ASRouter 메시지 (작업 표시줄 고정 안내·추천·새 기능 소개)
  'browser.newtabpage.activity-stream.asrouter.providers.cfr': '',
  'browser.newtabpage.activity-stream.asrouter.providers.message-groups': '',
  'browser.newtabpage.activity-stream.asrouter.providers.messaging-experiments': '',
  'browser.newtabpage.activity-stream.asrouter.providers.onboarding': '',
  'browser.newtabpage.activity-stream.asrouter.providers.snippets': '',
  'browser.newtabpage.activity-stream.asrouter.providers.whats-new-panel': '',
  'browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons': false,
  'browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features': false,
  'browser.messaging-system.whatsNewPanel.enabled': false,
  'messaging-system.rsexperimentloader.enabled': false,
  // 실험·연구 (메시지를 실어 보낼 수 있음)
  'app.normandy.enabled': false,
  'app.shield.optoutstudies.enabled': false,
  'nimbus.rollouts.enabled': false,
  'datareporting.policy.dataSubmissionPolicyBypassNotification': true,
};

/**
 * 시험에 쓰는 개발 서버 포트. 3100은 사용자가 직접 띄우는 `pnpm dev`의 것이므로 쓰지 않고,
 * `pnpm dev:test`(tools/dev-test.mjs)가 3101부터 골라 띄운 이 작업 폴더의 포트를 읽는다. AFTERCLIP_DEV_PORT 환경 변수가 있으면 그 값.
 * 시험용 서버가 없으면 오류를 낸다 (사용자 서버나 다른 작업 폴더의 서버에 잘못 붙지 않게)
 */
export function devPort() {
  const fixed = Number(process.env.AFTERCLIP_DEV_PORT);
  if (fixed && fixed !== USER_PORT) return fixed;
  const s = readState();
  if (s) return s.port;
  throw new Error('시험용 개발 서버가 꺼져 있다. 먼저 `pnpm dev:test`를 백그라운드로 띄운다 (3101번부터)');
}

/** 시험용 개발 서버 주소. 교차 출처 시험(localhost ↔ 127.0.0.1)처럼 호스트를 바꿀 때는 host를 준다 */
export const devOrigin = (host = 'localhost') => `http://${host}:${devPort()}`;

/** 시험용 개발 서버가 내주는 설치본 (vite-plugin-monkey 개발 모드) */
export const devInstallUrl = () => `${devOrigin('127.0.0.1')}/__vite-plugin-monkey.install.user.js`;

/** 출력을 받는 쪽이 먼저 닫혀도(| head 등) 죽지 않게 한다: 죽으면 끊지 못해 Firefox 세션이 남는다 */
export function ignoreBrokenPipe() {
  process.stdout.on('error', () => {});
}

const BLANK_URLS = new Set(['about:blank', 'about:newtab', 'about:home', 'chrome://newtab/', 'chrome://new-tab-page/']);

/**
 * 빈 탭인지. Firefox BiDi는 확장 페이지 주소도 about:blank로 알려 줄 때가 있어 탭 안에서 다시 본다
 * (못 보면 빈 탭이 아닌 것으로 친다)
 * @param {import('puppeteer-core').Page} page
 */
export async function isBlankPage(page) {
  if (!BLANK_URLS.has(page.url())) return false;
  const href = await page.evaluate(() => location.href).catch(() => null);
  return href !== null && BLANK_URLS.has(href);
}

/**
 * 시험할 탭을 하나 얻는다. 브라우저를 띄울 때 생긴 빈 탭이 있으면 그것을 쓰고, 없으면 새 탭을 연다
 * @param {import('puppeteer-core').Browser} browser
 */
export async function openPage(browser) {
  for (const p of await browser.pages()) {
    if (await isBlankPage(p)) return p;
  }
  return browser.newPage();
}

/**
 * 다 쓴 탭을 치운다. 마지막 탭이면 닫지 않고 빈 탭으로 되돌린다
 * (마지막 탭을 닫으면 창이 닫히며 연결이 끊기므로. 브라우저 닫기는 턴이 끝날 때 따로 정한다)
 * @param {import('puppeteer-core').Browser} browser
 * @param {import('puppeteer-core').Page} page
 */
export async function releasePage(browser, page) {
  if (!page || page.isClosed()) return;
  const others = (await browser.pages().catch(() => [])).filter((p) => p !== page);
  if (others.length) await page.close().catch(() => {});
  else await page.goto('about:blank').catch(() => {});
}

/**
 * 브라우저 모듈(chrome.mjs·firefox.mjs)의 withBrowser를 만든다.
 * fn(browser)를 부른 뒤, 오류가 나도 반드시 끊는다. **브라우저는 닫지 않는다**
 * (사용자가 화면 확인·조작을 거들어야 할 수 있어서. 닫을지는 턴이 끝날 때 정한다)
 * @param {{ connect: () => Promise<import('puppeteer-core').Browser> }} mod
 */
export function makeWithBrowser({ connect }) {
  return async function withBrowser(fn) {
    const browser = await connect();
    try {
      return await fn(browser);
    } finally {
      await browser.disconnect().catch(() => {});
    }
  };
}
