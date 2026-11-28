// 지원 사이트를 열어 AfterClip 콘솔 로그를 모은다 (스크립트가 설치·동작하는지 확인)
//   node tools/browser/check-site.mjs [--firefox] [--keep] [url] [초]   --keep: 끝나도 탭을 닫지 않는다
// 브라우저는 닫지 않는다. 닫을지는 턴이 끝날 때 정한다 (turn-end.mjs, node tools/browser/stop.mjs).
// 출력을 받는 쪽이 먼저 닫혀도(| head 등) 죽지 않게 한다: 죽으면 끊지 못해 Firefox 세션이 남는다
process.stdout.on('error', () => {});
import { openPage, releasePage } from './profiles.mjs';
const args = process.argv.slice(2);
const firefox = args.includes('--firefox');
// 주소와 초는 순서와 상관없이 받는다: 숫자만 있으면 초, 아니면 주소 (`check-site.mjs 15`도 기본 주소로 15초)
const rest = args.filter((a) => !a.startsWith('--'));
const url = rest.find((a) => !/^\d+(\.\d+)?$/.test(a)) ?? 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const sec = Number(rest.find((a) => /^\d+(\.\d+)?$/.test(a)) ?? 12);
const { connect } = await import(firefox ? './firefox.mjs' : './chrome.mjs');
const keep = args.includes('--keep'); // 끝나도 탭을 남긴다 (눈으로 볼 때)
const browser = await connect();
let page = null;
try {
  page = await openPage(browser); // 띄울 때 생긴 빈 탭이 있으면 그것을 쓴다
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes('[AfterClip]')) console.log(`[${m.type()}]`, t.slice(0, 300));
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' }).catch((e) => console.log('goto', e.message));
  await new Promise((r) => setTimeout(r, sec * 1000));
  console.log('video:', await page.evaluate(() => {
    const v = document.querySelector('video');
    return v ? { paused: v.paused, t: +v.currentTime.toFixed(1), size: `${v.videoWidth}x${v.videoHeight}` } : null;
  }));
} finally {
  if (page && !keep) await releasePage(browser, page);
  // 끊지 않고 끝나면 Firefox BiDi 세션이 남아 다음 연결이 막힌다
  await browser.disconnect().catch(() => {});
}
