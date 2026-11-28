// AfterClip 시험용 Firefox (Tampermonkey를 설치해 둔 전용 프로필)
//
// 사용법
//   node tools/browser/firefox.mjs start [url...]   전용 프로필 Firefox를 띄운다 (url은 띄울 때 생긴 빈 탭부터 쓴다)
//   node tools/browser/firefox.mjs status           떠 있는지, 열린 탭 목록
//   node tools/browser/firefox.mjs stop             닫는다 (둘 다 닫을 때는 node tools/browser/stop.mjs)
//   node tools/browser/firefox.mjs restart          닫고 다시 띄운다 (세션이 막혔을 때)
// 시험 스크립트에서는 `import { withBrowser } from './firefox.mjs'` → `await withBrowser(async (browser) => { … })`.
// Firefox BiDi는 세션을 하나만 열고, 끊지 않고 죽은 스크립트의 세션은 Firefox를 다시 띄울 때까지 남는다.
// withBrowser는 오류가 나도 끊는다. connect()를 직접 쓰면 try/finally로 browser.disconnect()를 꼭 부른다.
// 탭은 profiles.mjs의 openPage(browser)로 얻고 releasePage(browser, page)로 치운다 (띄울 때 생긴 빈 탭을 쓴다).
// withBrowser는 끊기만 하고 브라우저를 닫지 않는다. 닫을지는 턴이 끝날 때 정한다 (turn-end.mjs, node tools/browser/stop.mjs).
//
// chrome.mjs와 같이 firefox.exe를 직접 띄우고 원격 포트(WebDriver BiDi)로 붙는다.
// puppeteer.launch가 넣는 설정(확장 업데이트 끄기 등) 없이 평소처럼 확장을 설치·사용하고, 스크립트가 끝나도 창과 프로필이 남는다.
// 사용자의 Firefox(-P develop)와 함께 떠 있어도 된다 (-no-remote, 다른 프로필 폴더).
// connect()는 시험 브라우저 잠금(lock.mjs)을 잡는다. 다른 작업 폴더가 쓰는 중이면 오류를 낸다. tryConnect()는 잠금 없이 붙는다 (상태 보기·닫기용).
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { DOWNLOADS, ROOT, makeWithBrowser, openPage } from './profiles.mjs';
import { acquireLock, afterStop, describeLock, mayStop } from './lock.mjs';

export const PROFILE = path.join(ROOT, 'firefox');
export const PORT = 9334;
const FIREFOX = 'C:\\Program Files\\Mozilla Firefox\\firefox.exe';
const WS = `ws://127.0.0.1:${PORT}/session`;

// 프로필을 처음 만들 때 넣는 설정 (user.js는 시작할 때마다 다시 적용된다)
const PREFS = {
  'media.autoplay.default': 0, // 자동 재생 허용
  'media.autoplay.blocking_policy': 0,
  // 개발 서버 설치본이 사이트에서 http://127.0.0.1:<시험 서버 포트> 모듈을 불러올 때 로컬 네트워크 접근 프롬프트에서 멈추지 않게
  'network.lna.enabled': false,
  'network.lna.blocking': false,
  'browser.shell.checkDefaultBrowser': false,
  'browser.aboutwelcome.enabled': false,
  'startup.homepage_welcome_url': '',
  'browser.startup.homepage_override.mstone': 'ignore',
  'datareporting.policy.dataSubmissionPolicyBypassNotification': true,
  'browser.tabs.warnOnClose': false,
  'browser.warnOnQuit': false,
  // 띄울 때 첫 탭을 about:home이 아니라 빈 탭으로 (openPage가 시험 탭으로 쓴다. about:home에서 이동하면 BiDi 탐색이 끝나지 않을 때가 있다)
  'browser.startup.page': 0,
  'browser.startup.homepage': 'about:blank',
  'browser.newtabpage.enabled': false,
  // 내려받기는 묻지 않고 <프로필 루트>/downloads/firefox 에 (check-embed.mjs)
  'browser.download.folderList': 2,
  'browser.download.dir': path.join(DOWNLOADS, 'firefox'),
  'browser.download.useDownloadDir': true,
  'browser.download.always_ask_before_handling_new_types': false,
  // RR_NO_FISSION=1: 교차 출처 iframe을 같은 프로세스에 둔다. BiDi 입력(마우스·키)은 최상위 문서의 프로세스에서만
  // 일어나 Fission(사이트별 프로세스)에서는 교차 출처 iframe에 닿지 않는다 (embed 버튼·단축키 시험용)
  ...(process.env.RR_NO_FISSION === '1' ? { 'fission.autostart': false } : { 'fission.autostart': true }),
};
// 오른쪽 모니터(DISPLAY1). Firefox에는 창 위치 실행 옵션이 없어 창 상태 파일로 정한다
const XULSTORE = { 'chrome://browser/content/browser.xhtml': { 'main-window': { screenX: '1920', screenY: '0', width: '1600', height: '1000', sizemode: 'normal' } } };

function prepareProfile() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const lines = Object.entries(PREFS).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`);
  fs.writeFileSync(path.join(PROFILE, 'user.js'), `${lines.join('\n')}\n`);
  // 창 위치는 매번 되돌린다 (사용자가 창을 옮겨 닫으면 그 위치가 저장되므로)
  const file = path.join(PROFILE, 'xulstore.json');
  let store = {};
  try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  store['chrome://browser/content/browser.xhtml'] = { ...store['chrome://browser/content/browser.xhtml'], ...XULSTORE['chrome://browser/content/browser.xhtml'] };
  fs.writeFileSync(file, JSON.stringify(store));
}

/** 원격 포트가 열려 있는지 (Firefox가 떠 있는지). 세션이 바빠도 포트는 열려 있다 */
export function portOpen() {
  return new Promise((resolve) => {
    const s = net.connect(PORT, '127.0.0.1');
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
    s.setTimeout(1000, () => (s.destroy(), resolve(false)));
  });
}

export async function tryConnect() {
  try {
    return await puppeteer.connect({ browserWSEndpoint: WS, protocol: 'webDriverBiDi', defaultViewport: null });
  } catch (e) {
    // Firefox BiDi는 세션을 하나만 연다. 끊지 않고 죽은 스크립트가 있으면 Firefox를 다시 띄워야 풀린다
    if (/Maximum number of active sessions/.test(e.message)) {
      throw new Error('다른 연결이 Firefox 세션을 잡고 있음 (끊지 않고 끝난 스크립트) → node tools/browser/firefox.mjs restart');
    }
    return null;
  }
}

/** 전용 프로필 Firefox 프로세스를 모두 끝낸다 (사용자의 Firefox는 건드리지 않는다: 명령줄에 이 프로필 경로가 있는 것만) */
function kill() {
  const ps = `Get-CimInstance Win32_Process -Filter "name='firefox.exe'" | Where-Object { $_.CommandLine -like '*${PROFILE.replace(/'/g, "''")}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
}

/** 전용 프로필 Firefox를 띄운다. 이미 떠 있으면 그대로 */
export async function start() {
  if (await portOpen()) return false; // 떠 있다 (같은 프로필로 또 띄우면 프로필 잠김 오류)
  prepareProfile();
  // 시스템 접근 허용: 확장 페이지(Tampermonkey 설치 창 moz-extension://)에서 스크립트를 실행하려면 필요하다.
  // 없으면 "System access is required" 오류. Firefox 160은 환경 변수 MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1을 본다
  // (-remote-allow-system-access 실행 옵션은 이전 버전용으로 같이 둔다). 원격 포트는 127.0.0.1에서만 열린다
  const child = spawn(FIREFOX, ['-no-remote', '-profile', PROFILE, '--remote-debugging-port', String(PORT), '-remote-allow-system-access', 'about:blank'],
    { detached: true, stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
  child.unref();
  for (let i = 0; i < 75; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (await portOpen()) return true;
  }
  throw new Error('Firefox 원격 포트에 연결하지 못함');
}

/**
 * 붙어서 fn(browser)를 부르고, 오류가 나도 반드시 끊는다. 끊지 않고 끝나면 세션이 남아 다음 연결이 막힌다.
 * 시험 스크립트는 connect() 대신 이것을 쓴다 (profiles.mjs의 makeWithBrowser)
 */
export const withBrowser = makeWithBrowser({ connect: () => connect() });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 브라우저를 닫는다. 정상 종료가 안 되면(세션이 바쁘면) 전용 프로필 프로세스를 끝낸다. browser가 없으면 바로 끝낸다 */
export async function shutdown(browser) {
  if (browser) await browser.close().catch(() => {});
  for (let i = 0; i < 15 && (await portOpen()); i++) await sleep(200);
  if (await portOpen()) kill();
  for (let i = 0; i < 25 && (await portOpen()); i++) await sleep(200);
  afterStop('firefox');
}

/** 떠 있는 전용 프로필 Firefox에 붙는다 (없으면 띄운다) */
export async function connect() {
  acquireLock('firefox');
  await start();
  // 막 띄운 직후에는 BiDi가 준비되지 않았을 수 있어 잠깐 다시 시도한다
  for (let i = 0; i < 25; i++) {
    const b = await tryConnect();
    if (b) return b;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Firefox에 붙지 못함');
}

async function main() {
  const [cmd = 'status', ...urls] = process.argv.slice(2).filter((a) => a !== '--'); // `pnpm 스크립트 -- …`의 `--`는 버린다
  if (cmd === 'start') {
    const launched = await start();
    await withBrowser(async (browser) => {
      for (const url of urls) {
        const page = await openPage(browser);
        await page.goto(url).catch((e) => console.log('열기 실패', url, e.message));
      }
      const pos = await (await browser.pages())[0]?.evaluate(() => [screenX, screenY]).catch(() => null);
      console.log(launched ? '새로 띄움' : '이미 떠 있음', PROFILE, '창 위치', pos);
    });
  } else if (cmd === 'status') {
    const browser = await tryConnect();
    if (!browser) return console.log('꺼져 있음', describeLock('firefox'));
    for (const p of await browser.pages()) console.log(p.url());
    console.log(describeLock('firefox'));
    browser.disconnect();
  } else if (cmd === 'stop' || cmd === 'restart') {
    if (!mayStop('firefox', process.argv.includes('--force'))) return;
    if (await portOpen()) {
      // 세션이 바쁘면 붙지 못하므로 shutdown이 프로세스를 끝낸다
      await shutdown(await tryConnect().catch(() => null));
      console.log('닫음');
    } else console.log('꺼져 있음');
    if (cmd === 'restart') {
      acquireLock('firefox');
      await start();
      console.log('다시 띄움');
    }
  } else {
    console.log('명령: start [url...] | status | stop | restart');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
