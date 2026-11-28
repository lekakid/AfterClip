// 유저스크립트를 전용 프로필의 Tampermonkey에 설치·업데이트한다 (설치 페이지의 버튼을 대신 누름)
//   node tools/browser/install-script.mjs [--firefox] [--dev] [url]   기본: Chrome, 개발 서버의 디버그 빌드
//   --dev: 개발 서버 설치본 (코드를 개발 서버에서 바로 불러오고, 고치면 페이지를 새로 고침). 시험 서버를 다른 포트로 다시 띄우면 다시 설치한다
// 이 작업 폴더의 시험용 개발 서버(`pnpm dev:test`, 3101번부터)가 켜져 있어야 한다. 사용자가 띄운 3100 서버는 쓰지 않는다.
// 빌드한 뒤 다시 실행하면 새 버전으로 바뀐다.
// 붙을 때 시험 브라우저 잠금을 잡는다(connect). 다른 작업 폴더가 쓰는 중이면 설치하지 않는다:
// 설치하면 그 세션의 스크립트를 덮어쓰기 때문이다. 설치에 성공하면 누구 것인지 적어 둔다(lock.mjs의 recordInstall).
// 출력을 받는 쪽이 먼저 닫혀도(| head 등) 죽지 않게 한다: 죽으면 끊지 못해 Firefox 세션이 남는다
process.stdout.on('error', () => {});
import { devInstallUrl, devOrigin, devPort, openPage, releasePage } from './profiles.mjs';
import { recordInstall } from './lock.mjs';
const args = process.argv.slice(2);
const firefox = args.includes('--firefox');
const dev = args.includes('--dev');
const url = args.find((a) => !a.startsWith('--'))
  ?? (dev ? devInstallUrl() : `${devOrigin()}/dist/AfterClip.debug.user.js`);
const { connect } = await import(firefox ? './firefox.mjs' : './chrome.mjs');

const ASK_RE = /^(chrome|moz)-extension:\/\/[^/]+\/ask\.html/;
// 탭의 실제 주소. Firefox BiDi는 확장 페이지 주소를 about:blank로 알려 줄 때가 있어 탭 안에서 본다
const realUrl = async (p) => (ASK_RE.test(p.url()) ? p.url() : await p.evaluate(() => location.href).catch(() => p.url()));

// 설치 탭이면 버튼을 누르고 이름을 돌려준다 (설치 / 업데이트 / 재설치 / 업그레이드 … 와 취소. 취소가 아닌 첫 버튼).
// 설치 탭이 아니면 null, 버튼이 아직 없으면 ''
const clickInstall = () => {
  if (!/^(chrome|moz)-extension:\/\/[^/]+\/ask\.html/.test(location.href)) return null;
  const btn = [...document.querySelectorAll('input.button.install')].find((b) => b.value !== '취소' && b.value !== 'Cancel');
  if (!btn) return '';
  btn.click();
  return btn.value;
};

const browser = await connect();
let opener = null;
try {
  // 앞서 남은 설치 탭과, 가로채이지 않아 스크립트 글자가 그대로 보이는 탭은 닫는다
  for (const p of await browser.pages()) {
    const u = await realUrl(p);
    if (ASK_RE.test(u) || u === url) await releasePage(browser, p);
  }

  // 설치 탭을 찾아 버튼을 누른다. 모든 탭에서 다시 시도한다:
  // - 설치 탭은 열리는 동안 문맥이 바뀌어("no such frame") 한 번 잡은 탭 객체가 쓸모없어질 수 있다
  // - Chrome Tampermonkey(MV3)는 서비스 워커가 잠들어 있으면 첫 탐색을 가로채지 못할 때가 있다 → 4초마다 다시 연다 (최대 3번)
  let label = null;
  let sawAsk = false;
  for (let attempt = 1; attempt <= 3 && !label; attempt++) {
    if (opener && !opener.isClosed()) await releasePage(browser, opener);
    opener = await openPage(browser); // 띄울 때 생긴 빈 탭이 있으면 그것을 쓴다
    await opener.goto(url).catch(() => {}); // Tampermonkey가 가로채면 탐색이 중단된다
    for (let i = 0; i < 20 && !label; i++) {
      for (const p of await browser.pages()) {
        if (p === opener) continue;
        const r = await p.evaluate(clickInstall).catch(() => null);
        if (r !== null) sawAsk = true;
        if (r) {
          label = r;
          break;
        }
      }
      if (!label) await new Promise((r) => setTimeout(r, 200));
    }
    if (!label && !sawAsk && attempt < 3) console.log(`설치 탭이 열리지 않음 → 다시 엶 (${attempt + 1}번째)`);
    // 설치 탭은 떴는데 버튼이 늦게 생기는 경우에는 다시 열지 않고 더 기다린다
    for (let i = 0; i < 50 && !label && sawAsk; i++) {
      for (const p of await browser.pages()) {
        if (p === opener) continue;
        const r = await p.evaluate(clickInstall).catch(() => null);
        if (r) {
          label = r;
          break;
        }
      }
      if (!label) await new Promise((r) => setTimeout(r, 200));
    }
    if (sawAsk) break;
  }
  if (!label) {
    console.log('열린 탭:', await Promise.all((await browser.pages()).map(realUrl)));
    throw new Error(sawAsk ? '설치 페이지에서 설치 버튼을 찾지 못함' : 'Tampermonkey 설치 페이지가 열리지 않음');
  }
  console.log('누름:', label, firefox ? '(Firefox)' : '(Chrome)');
  recordInstall(firefox ? 'firefox' : 'chrome', devPort());
  await new Promise((r) => setTimeout(r, 1500));
} finally {
  // 설치 탭(Tampermonkey가 연 탭)은 닫히고, 마지막 탭이면 빈 탭으로 남는다. 브라우저는 닫지 않는다 (turn-end.mjs, node tools/browser/stop.mjs)
  if (opener) await releasePage(browser, opener);
  // 끊지 않고 끝나면 Firefox BiDi 세션이 남아 다음 연결이 막힌다
  await browser.disconnect().catch(() => {});
}
