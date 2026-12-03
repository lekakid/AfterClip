// Tampermonkey 시험 프로필을 처음 준비한다 (클론한 뒤 한 번)
//
// 사용법
//   node tools/browser/setup.mjs --check            브라우저 경로·창 위치·프로필 상태만 보여 준다 (아무것도 띄우지 않음)
//   node tools/browser/setup.mjs [--chrome | --firefox]   전용 프로필을 띄워 Tampermonkey 설치를 안내하고, 끝날 때까지 기다린다 (기본은 둘 다)
//
// 확장 설치("Chrome에 추가"·"Firefox에 추가")와 Chrome의 "사용자 스크립트 허용", Tampermonkey CSP 설정은
// 사람이 직접 눌러야 한다. 이 스크립트는 페이지를 열어 주고, 눌렀는지 확인될 때까지 기다린다 (각 단계 최대 10분).
import fs from 'node:fs';
import path from 'node:path';
import { ENV_FILES } from '../env.mjs';
import { ROOT, WINDOW, findBrowser, openPage } from './profiles.mjs';

const TM_CHROME_ID = 'dhdgffkkebhmkfjojejmpbldmpobfkfo';
const TM_CHROME_STORE = `https://chromewebstore.google.com/detail/tampermonkey/${TM_CHROME_ID}`;
const TM_FIREFOX_ID = 'firefox@tampermonkey.net';
const TM_FIREFOX_AMO = 'https://addons.mozilla.org/firefox/addon/tampermonkey/';
const WAIT_MS = 600_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2).filter((a) => a !== '--');
const only = args.includes('--chrome') ? ['chrome'] : args.includes('--firefox') ? ['firefox'] : ['chrome', 'firefox'];

/** 프로필 폴더만 보고 Tampermonkey가 설치돼 있는지 (브라우저를 띄우지 않음) */
function tmInstalled(name) {
  if (name === 'chrome') return fs.existsSync(path.join(ROOT, 'chrome', 'Default', 'Extensions', TM_CHROME_ID));
  try {
    return fs.readFileSync(path.join(ROOT, 'firefox', 'extensions.json'), 'utf8').includes(`"${TM_FIREFOX_ID}"`);
  } catch {
    return false;
  }
}

function report() {
  console.log(`프로필 폴더   ${ROOT}`);
  console.log(`tools/.env   ${ENV_FILES.length ? ENV_FILES.join(', ') : '없음 (기본값 사용. tools/.env.example 참고)'}`);
  console.log(`창 위치·크기  x=${WINDOW.x} y=${WINDOW.y} ${WINDOW.width}×${WINDOW.height}`);
  for (const name of ['chrome', 'firefox']) {
    const exe = findBrowser(name);
    console.log(`${name.padEnd(8)}     실행 파일 ${exe ?? '못 찾음'} · Tampermonkey ${tmInstalled(name) ? '설치됨' : '없음'}`);
  }
}

/** check()가 참이 될 때까지 기다린다. 상태 글자가 바뀔 때만 출력 */
async function waitFor(label, check) {
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < WAIT_MS) {
    const r = await check();
    if (r === true) return console.log(`  ✔ ${label}`);
    if (r && r !== last) console.log(`  … ${label}: ${r}`);
    last = r;
    await sleep(1500);
  }
  throw new Error(`${label}: 10분 안에 끝나지 않음. 다시 실행한다`);
}

const CSP_NOTE = [
  '  Tampermonkey 대시보드 → 설정 → 설정 모드 "상급자" → "보안" 묶음의',
  '  "사이트에 만약 콘텐츠 보안 정책(CSP)가 있다면 거기에 Tampermonkey 추가"(Add Tampermonkey to the site\'s CSP)를',
  '  "Remove entirely"로 바꾼다. 개발 서버 설치본(--dev)을 CSP가 있는 사이트(YouTube 등)에서 돌릴 때 필요하다',
].join('\n');

async function setupChrome() {
  const { withBrowser } = await import('./chrome.mjs');
  console.log('\n[Chrome]');
  await withBrowser(async (browser) => {
    const swUrl = `chrome-extension://${TM_CHROME_ID}/`;
    const sw = () => browser.targets().find((t) => t.type() === 'service_worker' && t.url().startsWith(swUrl));
    if (!tmInstalled('chrome')) {
      console.log(`  열린 창에서 "Chrome에 추가"를 누른다: ${TM_CHROME_STORE}`);
      await (await openPage(browser)).goto(TM_CHROME_STORE).catch(() => {});
      await waitFor('Tampermonkey 설치', () => (sw() ? true : '기다리는 중'));
    } else {
      console.log('  ✔ Tampermonkey 설치');
      // MV3 서비스 워커는 막 띄운 직후 잠들어 있어 대상에 없을 수 있다 → 확장 페이지를 열어 깨운다
      if (!sw()) await (await openPage(browser)).goto(`chrome-extension://${TM_CHROME_ID}/options.html`).catch(() => {});
    }

    const userScripts = async () => {
      const t = sw();
      if (!t) return '서비스 워커 없음';
      try {
        const w = await t.worker();
        return await w.evaluate(async () => {
          try { await chrome.userScripts.getScripts(); return true; } catch (e) { return `막힘 (${e.message})`; }
        });
      } catch (e) {
        return `확인 실패 (${e.message})`;
      }
    };
    if ((await userScripts()) !== true) {
      console.log('  확장 세부정보에서 "사용자 스크립트 허용"을 켠다');
      const page = await openPage(browser);
      await page.goto(`chrome://extensions/?id=${TM_CHROME_ID}`).catch(() => {});
      await waitFor('사용자 스크립트 허용', userScripts);
    } else console.log('  ✔ 사용자 스크립트 허용');
  });
  console.log(CSP_NOTE);
}

async function setupFirefox() {
  const { withBrowser } = await import('./firefox.mjs');
  console.log('\n[Firefox]');
  await withBrowser(async (browser) => {
    if (!tmInstalled('firefox')) {
      console.log(`  열린 창에서 "Firefox에 추가"를 누르고 권한을 허용한다: ${TM_FIREFOX_AMO}`);
      await (await openPage(browser)).goto(TM_FIREFOX_AMO).catch(() => {});
      await waitFor('Tampermonkey 설치', () => (tmInstalled('firefox') ? true : '기다리는 중'));
    } else console.log('  ✔ Tampermonkey 설치');
  });
  console.log(CSP_NOTE);
}

report();
if (!args.includes('--check')) {
  for (const name of only) {
    if (!findBrowser(name)) {
      console.log(`\n[${name}] 실행 파일을 못 찾아 건너뜀. 환경 변수 AFTERCLIP_${name.toUpperCase()}에 경로를 준다 (tools/.env에 적어도 된다)`);
      continue;
    }
    await (name === 'chrome' ? setupChrome() : setupFirefox());
  }
  console.log('\n다 됐으면 `pnpm dev:test`를 띄우고 `pnpm build:debug` → `pnpm browser:install` (Firefox는 `--firefox`)로 스크립트를 설치한다.');
  console.log('브라우저는 띄운 채로 둔다. 닫으려면 `pnpm browser:stop`.');
}
