// 지원 사이트가 아닌 최상위(localhost) + YouTube iframe에서, 최상위에 초점을 둔 채 단축키로
// iframe의 파일이 최상위로 넘어와 내려받아지는지 확인한다 (test/embed.html).
//   node tools/browser/check-embed.mjs [--firefox] [--save=단축키] [녹화초=15]
// 기본은 스크린샷 파일 저장 기본 단축키 Ctrl+S → .png.
// --save=Alt+KeyQ: 설정 창에서 녹화 저장 단축키로 정해 둔 키를 눌러 녹화본(.mp4)을 받는다 (녹화 저장 단축키는 기본 꺼짐)
// 내려받은 파일은 <프로필 루트>/downloads/<브라우저>/ 에 생긴다. 새로 생긴 파일 경로를 출력한다.
import fs from 'node:fs';
import path from 'node:path';
import { DOWNLOADS, devOrigin, openPage, releasePage } from './profiles.mjs';

// 출력을 받는 쪽이 먼저 닫혀도(| head 등) 죽지 않게 한다: 죽으면 끊지 못해 Firefox 세션이 남는다
process.stdout.on('error', () => {});
const args = process.argv.slice(2);
const firefox = args.includes('--firefox');
const recordSec = Number(args.find((a) => !a.startsWith('--')) ?? 15);
const saveKey = args.find((a) => a.startsWith('--save='))?.slice('--save='.length);
// 'Ctrl+KeyS' 형식 (ui/hotkey.js) → puppeteer 키 이름
const MOD_KEYS = { Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift', Meta: 'Meta' };
const keys = (saveKey ?? 'Ctrl+KeyS').split('+').map((k) => MOD_KEYS[k] ?? k);
const ext = saveKey ? 'mp4' : 'png';
const { connect } = await import(firefox ? './firefox.mjs' : './chrome.mjs');
const DL = path.join(DOWNLOADS, firefox ? 'firefox' : 'chrome');
fs.mkdirSync(DL, { recursive: true });

const browser = await connect();
let page = null;
try {
  if (!firefox) {
    // Chrome: 이 연결 동안 내려받기 폴더를 정한다 (Firefox는 프로필 설정, firefox.mjs)
    const cdp = await browser.target().createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL, eventsEnabled: true });
  }
  const before = new Set(fs.readdirSync(DL));
  page = await openPage(browser);
  const logs = [];
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('[AfterClip]')) {
      logs.push(t);
      console.log(`  [${m.frame?.()?.url?.().slice(0, 30) ?? ''}]`, t.slice(0, 220));
    }
  });
  await page.goto(`${devOrigin()}/test/embed.html`, { waitUntil: 'domcontentloaded' });
  console.log(`녹화 ${recordSec}초 기다림`);
  await new Promise((r) => setTimeout(r, recordSec * 1000));

  // 최상위에 초점을 두고 단축키
  await page.click('#top');
  // 단축키는 마우스가 녹화 중인 영상 위에 있을 때만 반응한다 → YouTube iframe 가운데에 마우스를 둔다
  const box = await (await page.$('iframe')).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await new Promise((r) => setTimeout(r, 300)); // iframe이 최상위에 알릴 시간
  const t0 = Date.now();
  for (const k of keys.slice(0, -1)) await page.keyboard.down(k);
  await page.keyboard.press(keys.at(-1));
  for (const k of keys.slice(0, -1).reverse()) await page.keyboard.up(k);

  // 새 파일이 다 내려받아질 때까지 (임시 확장자가 없어지고 크기가 멈출 때까지)
  let file = null;
  let lastSize = -1;
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const fresh = fs.readdirSync(DL).filter((f) => !before.has(f));
    const done = fresh.find((f) => f.toLowerCase().endsWith(`.${ext}`));
    const partial = fresh.some((f) => /\.(crdownload|part)$/i.test(f));
    if (done && !partial) {
      const size = fs.statSync(path.join(DL, done)).size;
      if (size > 0 && size === lastSize) {
        file = path.join(DL, done);
        break;
      }
      lastSize = size;
    }
  }
  if (!file) throw new Error(`내려받은 ${ext.toUpperCase()}가 없음`);
  console.log(`내려받음 ${((Date.now() - t0) / 1000).toFixed(1)}초 뒤:`, file, `${(fs.statSync(file).size / 1048576).toFixed(2)}MB`);
  console.log('FILE', file);
} finally {
  await releasePage(browser, page); // 브라우저는 닫지 않는다 (turn-end.mjs, node tools/browser/stop.mjs)
  await browser.disconnect().catch(() => {});
}
