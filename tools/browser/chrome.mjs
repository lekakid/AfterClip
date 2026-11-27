// AfterClip 시험용 Chrome (Tampermonkey를 설치해 둔 전용 프로필)
//
// 사용법
//   node tools/browser/chrome.mjs start [url...]   전용 프로필 Chrome을 띄운다 (url은 띄울 때 생긴 빈 탭부터 쓴다)
//   node tools/browser/chrome.mjs status           떠 있는지, 열린 탭 목록
//   node tools/browser/chrome.mjs stop             닫는다 (둘 다 닫을 때는 node tools/browser/stop.mjs)
// 시험 스크립트에서는 `import { withBrowser } from './chrome.mjs'` → `await withBrowser(async (browser) => { … })`.
// 탭은 profiles.mjs의 openPage(browser)로 얻고 releasePage(browser, page)로 치운다 (띄울 때 생긴 빈 탭을 쓴다).
// withBrowser는 끊기만 하고 브라우저를 닫지 않는다. 닫을지는 턴이 끝날 때 정한다 (turn-end.mjs, node tools/browser/stop.mjs).
//
// puppeteer.launch 대신 chrome.exe를 직접 띄우고 디버그 포트로 붙는다:
// - puppeteer 기본 옵션(--disable-extensions, --enable-automation)이 없어 확장·웹 스토어 설치가 평소처럼 된다
// - 시험 스크립트가 끝나도 창과 프로필(Tampermonkey, 설치한 스크립트)이 그대로 남는다
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { ROOT, makeWithBrowser, openPage } from './profiles.mjs';

export const PROFILE = path.join(ROOT, 'chrome');
export const PORT = 9333;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BROWSER_URL = `http://127.0.0.1:${PORT}`;

export async function alive() {
  try {
    const r = await fetch(`${BROWSER_URL}/json/version`, { signal: AbortSignal.timeout(1000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** 전용 프로필 Chrome을 띄운다 (오른쪽 모니터 DISPLAY1). 이미 떠 있으면 그대로 */
export async function start() {
  if (await alive()) return false;
  const child = spawn(CHROME, [
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${PORT}`,
    '--window-position=1920,0',
    '--window-size=1600,1000',
    '--autoplay-policy=no-user-gesture-required',
    '--no-first-run',
    '--no-default-browser-check',
    // 개발 서버 설치본(npm run dev)은 페이지에서 http://127.0.0.1:3100 모듈을 불러온다. 로컬 네트워크 접근 검사가 켜져 있으면
    // https 사이트 → 127.0.0.1 요청이 막히거나 허용 프롬프트에서 멈춘다
    '--disable-features=LocalNetworkAccessChecks',
    'about:blank',
  ], { detached: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 50; i++) {
    if (await alive()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Chrome 디버그 포트에 연결하지 못함');
}

/** 떠 있는 전용 프로필 Chrome에 붙는다 (없으면 띄운다) */
export async function connect() {
  await start();
  return puppeteer.connect({ browserURL: BROWSER_URL, defaultViewport: null });
}

/** 브라우저를 닫는다 */
export async function shutdown(browser) {
  await browser.close();
}

/** 붙어서 fn(browser)를 부르고 끊는다 (profiles.mjs의 makeWithBrowser) */
export const withBrowser = makeWithBrowser({ connect });

async function main() {
  const [cmd = 'status', ...urls] = process.argv.slice(2);
  if (cmd === 'start') {
    const launched = await start();
    const browser = await connect();
    for (const url of urls) {
      const page = await openPage(browser);
      await page.goto(url).catch((e) => console.log('열기 실패', url, e.message));
    }
    const [w] = await Promise.all([(await browser.pages())[0]?.evaluate(() => [screenX, screenY]).catch(() => null)]);
    console.log(launched ? '새로 띄움' : '이미 떠 있음', PROFILE, '창 위치', w);
    browser.disconnect();
  } else if (cmd === 'status') {
    if (!(await alive())) return console.log('꺼져 있음');
    const browser = await connect();
    for (const t of browser.targets()) console.log(t.type().padEnd(16), t.url());
    browser.disconnect();
  } else if (cmd === 'stop') {
    if (!(await alive())) return console.log('꺼져 있음');
    const browser = await connect();
    await shutdown(await connect());
    console.log('닫음');
  } else {
    console.log('명령: start [url...] | status | stop');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
