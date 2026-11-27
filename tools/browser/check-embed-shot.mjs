// 지원 사이트가 아닌 최상위(localhost) + YouTube iframe(clipboard-write 허용 없음)에서
// iframe 영상 위 스크린샷 버튼과 iframe 초점 Ctrl+C가 클립보드에 이미지를 넣는지 본다 (Chrome, test/embed.html).
//   node tools/browser/check-embed-shot.mjs
process.stdout.on('error', () => {});
import { openPage, releasePage } from './profiles.mjs';
const { connect } = await import('./chrome.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ORIGIN = 'http://localhost:3100';

const browser = await connect();
let page = null;
try {
  await browser.defaultBrowserContext().overridePermissions(ORIGIN, ['clipboard-read', 'clipboard-sanitized-write', 'clipboard-write']);
  page = await openPage(browser);
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('[AfterClip]')) console.log('  console:', t.slice(0, 220));
  });
  await page.goto(`${ORIGIN}/test/embed.html`, { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  const frame = await (await page.waitForSelector('#yt')).contentFrame();
  await frame.waitForSelector('video', { timeout: 20000 });
  for (let i = 0; i < 30; i++) {
    if (await frame.$eval('video', (v) => v.readyState >= 2 && !v.paused).catch(() => false)) break;
    await sleep(500);
  }
  console.log('iframe clipboard-write 허용:', await frame.evaluate(() => document.featurePolicy?.allowsFeature('clipboard-write')));
  const vsize = await frame.$eval('video', (v) => `${v.videoWidth}x${v.videoHeight}`);
  console.log('영상', vsize);
  const box = await (await page.$('#yt')).boundingBox();
  const clearClip = () => page.evaluate(() => navigator.clipboard.writeText('empty'));
  const readClip = () => page.evaluate(async () => {
    const out = [];
    for (const it of await navigator.clipboard.read()) for (const t of it.types) {
      const b = await it.getType(t);
      if (t === 'image/png') {
        const bm = await createImageBitmap(b);
        out.push(`${t} ${bm.width}x${bm.height} ${b.size}B`);
      } else out.push(`${t} ${await b.text()}`);
    }
    return out;
  });

  // 1) 영상 위 스크린샷 버튼 클릭
  await clearClip();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(600);
  const btn = await frame.waitForSelector('pierce/button[aria-label^="스크린샷"]', { visible: true, timeout: 5000 });
  const bb = await btn.boundingBox();
  await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await sleep(2000);
  console.log('1) 버튼 클릭 → 클립보드:', await readClip());

  // 2) iframe에 초점(1에서 버튼을 눌러 이미 iframe에 있음)을 둔 채 마우스는 영상 위, Ctrl+C
  await clearClip();
  console.log('   iframe hasFocus', await frame.evaluate(() => document.hasFocus()));
  await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10);
  await sleep(600);
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyC');
  await page.keyboard.up('Control');
  await sleep(2000);
  console.log('2) iframe 초점 Ctrl+C → 클립보드:', await readClip());
} finally {
  await releasePage(browser, page); // 브라우저는 닫지 않는다 (turn-end.mjs, node tools/browser/stop.mjs)
  await browser.disconnect().catch(() => {});
}
