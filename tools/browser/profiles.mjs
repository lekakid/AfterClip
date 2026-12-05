// 시험 브라우저 공용 도우미 (chrome.mjs·firefox.mjs·시험 스크립트)
// - 프로필(브라우저 데이터)은 용량이 커서 저장소 밖 ~/.browser-test-profiles/afterclip 에 둔다 (AFTERCLIP_PROFILES 환경 변수로 바꿀 수 있다)
// - 시험 스크립트는 브라우저를 닫지 않는다. 닫을지는 에이전트가 턴이 끝날 때 정한다 (turn-end.mjs, node tools/browser/stop.mjs)
// - 탭은 openPage(browser)로 얻고 releasePage(browser, page)로 치운다. 띄울 때 생긴 빈 탭을 시험 탭으로 쓰고,
//   마지막 탭은 닫지 않고 빈 탭으로 되돌린다 (빈 탭을 남긴 채 옆에 새 탭을 열지 않게)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { USER_PORT, readState } from '../dev-test.mjs';
import { ROOT } from './root.mjs';

export { ROOT };
export const DOWNLOADS = path.join(ROOT, 'downloads');

/**
 * 시험 브라우저 창 위치·크기. 기본은 주 모니터 왼쪽 위.
 * 다른 모니터에 띄우려면 AFTERCLIP_WINDOW="x,y[,width,height]" (tools/.env에 적어도 된다, tools/env.mjs)
 */
export const WINDOW = (() => {
  const w = { x: 0, y: 0, width: 1600, height: 1000 };
  const env = process.env.AFTERCLIP_WINDOW?.split(',').map(Number);
  if (env?.length >= 2 && env.every(Number.isFinite)) Object.assign(w, { x: env[0], y: env[1] }, env.length >= 4 && { width: env[2], height: env[3] });
  return w;
})();

/** Chrome 실행 옵션의 창 위치·크기 (puppeteer.launch의 args에도 넣는다) */
export const chromeWindowArgs = () => [`--window-position=${WINDOW.x},${WINDOW.y}`, `--window-size=${WINDOW.width},${WINDOW.height}`];

/** Firefox 창 상태 파일(xulstore.json) 내용. Firefox에는 창 위치 실행 옵션이 없다 */
export const firefoxXulstore = () => ({
  'chrome://browser/content/browser.xhtml': {
    'main-window': { screenX: String(WINDOW.x), screenY: String(WINDOW.y), width: String(WINDOW.width), height: String(WINDOW.height), sizemode: 'normal' },
  },
});

const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
const CANDIDATES = {
  chrome: {
    win32: pf.map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'],
  },
  firefox: {
    win32: pf.map((d) => path.join(d, 'Mozilla Firefox', 'firefox.exe')),
    darwin: ['/Applications/Firefox.app/Contents/MacOS/firefox'],
    linux: ['firefox'],
  },
};

/** 실행 파일 이름을 PATH에서 찾는다 (리눅스) */
function which(name) {
  try {
    return execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

/**
 * 시험 브라우저 실행 파일. 환경 변수(AFTERCLIP_CHROME·AFTERCLIP_FIREFOX, tools/.env 포함) → 흔한 설치 위치 순으로 찾고, 없으면 null
 * @param {'chrome' | 'firefox'} name
 */
export function findBrowser(name) {
  const set = process.env[`AFTERCLIP_${name.toUpperCase()}`];
  if (set) return set;
  for (const c of CANDIDATES[name][process.platform] ?? []) {
    const p = path.isAbsolute(c) ? (fs.existsSync(c) ? c : null) : which(c);
    if (p) return p;
  }
  return null;
}

/** findBrowser와 같고, 없으면 어떻게 정하는지 알려 주는 오류를 낸다 */
export function browserPath(name) {
  const p = findBrowser(name);
  if (p) return p;
  throw new Error(`${name} 실행 파일을 찾지 못함. 환경 변수 AFTERCLIP_${name.toUpperCase()}에 경로를 준다 (tools/.env에 적어도 된다. tools/.env.example 참고)`);
}

/** ASRouter 메시지 제공자를 끄는 값. 빈 문자열은 시작할 때 JSON으로 읽지 못해 지워지고(_migrateProviderPrefs) 기본값(켜짐)으로 돌아간다 */
const offProvider = (id) => JSON.stringify({ id, enabled: false });

/**
 * Firefox가 시험 중에 띄우는 안내를 끄는 설정 (firefox.mjs의 user.js, puppeteer.launch의 extraPrefsFirefox에 함께 넣는다).
 * "작업 표시줄에 고정"·"기본 브라우저로 설정" 같은 안내(Windows 시스템 창·전면 안내·정보 표시줄)는
 * ASRouter 메시지(내장 onboarding, 원격 설정·실험으로 받은 것)가 띄우므로 메시지 제공자와 실험을 모두 끈다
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
  // ASRouter 메시지 (작업 표시줄 고정 안내·추천·새 기능 소개).
  // 내장 onboarding 제공자의 PIN_FIREFOX_TASKBAR_WIN_OS_PROMPT는 새 프로필로 처음 띄우면 Windows "작업 표시줄에 고정하시겠습니까?" 창을 바로 띄운다
  'browser.newtabpage.activity-stream.asrouter.providers.cfr': offProvider('cfr'),
  'browser.newtabpage.activity-stream.asrouter.providers.message-groups': offProvider('message-groups'),
  'browser.newtabpage.activity-stream.asrouter.providers.messaging-experiments': offProvider('messaging-experiments'),
  'browser.newtabpage.activity-stream.asrouter.providers.onboarding': offProvider('onboarding'),
  'browser.bypassAutoTriggerActions': true, // 화면 없이 바로 실행되는 메시지(Windows 고정 요청·기본 브라우저 설정 창)를 막는다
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
