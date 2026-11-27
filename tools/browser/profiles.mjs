// 시험 브라우저 공용 도우미 (chrome.mjs·firefox.mjs·시험 스크립트)
// ArcaHoloAssistant의 tools/browser/profiles.mjs와 같은 방식이다:
// - 프로필(브라우저 데이터)은 용량이 커서 저장소 밖 ~/.browser-test-profiles/afterclip 에 둔다 (AFTERCLIP_PROFILES 환경 변수로 바꿀 수 있다)
// - 시험 스크립트는 브라우저를 닫지 않는다. 닫을지는 에이전트가 턴이 끝날 때 정한다 (turn-end.mjs, node tools/browser/stop.mjs)
// - 탭은 openPage(browser)로 얻고 releasePage(browser, page)로 치운다. 띄울 때 생긴 빈 탭을 시험 탭으로 쓰고,
//   마지막 탭은 닫지 않고 빈 탭으로 되돌린다 (빈 탭을 남긴 채 옆에 새 탭을 열지 않게)

import os from 'node:os';
import path from 'node:path';

export const ROOT = process.env.AFTERCLIP_PROFILES ?? path.join(os.homedir(), '.browser-test-profiles', 'afterclip');
export const DOWNLOADS = path.join(ROOT, 'downloads');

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
