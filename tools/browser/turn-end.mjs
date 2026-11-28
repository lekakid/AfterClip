// Claude Code Stop 훅 (AfterClip 저장소의 .claude/settings.json): 턴이 끝날 때 시험 브라우저가 떠 있으면 에이전트에게 알려
// 닫을지 정하게 한다. 시험 스크립트(withBrowser)는 브라우저를 닫지 않으므로 여기서 한 번 판단한다.
// - 떠 있지 않으면 아무것도 하지 않는다
// - 떠 있으면 한 번 턴 종료를 막고(decision: block) 이유에 탭 목록과 판단 기준을 적는다.
//   에이전트가 닫거나(pnpm browser:stop) 남겨 둘 이유를 응답에 적고 다시 끝내면 stop_hook_active가 true라 통과시킨다
// - 다른 작업 폴더(세션)가 잠금(lock.mjs)을 잡고 있는 브라우저는 그 세션의 것이므로 알리지 않는다
// 가볍게 돌도록 puppeteer를 불러오지 않고 디버그 포트만 본다.
import net from 'node:net';
import { lockHolder } from './lock.mjs';

const CHROME_PORT = 9333; // chrome.mjs의 PORT
const FIREFOX_PORT = 9334; // firefox.mjs의 PORT

async function readInput() {
  let s = '';
  for await (const c of process.stdin) s += c;
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

/** 떠 있으면 열린 탭 주소 목록, 아니면 null */
async function chromeTabs() {
  try {
    const r = await fetch(`http://127.0.0.1:${CHROME_PORT}/json/list`, { signal: AbortSignal.timeout(1000) });
    if (!r.ok) return null;
    return (await r.json()).filter((t) => t.type === 'page').map((t) => t.url);
  } catch {
    return null;
  }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
    s.setTimeout(1000, () => (s.destroy(), resolve(false)));
  });
}

const input = await readInput();
if (input.stop_hook_active) process.exit(0); // 이미 한 번 알렸다: 에이전트가 판단했으므로 통과

const mine = (name) => lockHolder(name)?.self ?? true;
const [chrome, firefox] = await Promise.all([mine('chrome') ? chromeTabs() : null, mine('firefox') ? portOpen(FIREFOX_PORT) : false]);
if (!chrome && !firefox) process.exit(0);

const open = [];
if (chrome) open.push(`- Chrome (포트 ${CHROME_PORT}) 탭: ${chrome.length ? chrome.join(', ') : '없음'}`);
if (firefox) open.push(`- Firefox (포트 ${FIREFOX_PORT})`);
const reason = [
  '시험 브라우저가 아직 떠 있다.',
  ...open,
  '이번 턴을 끝내기 전에 닫을지 정한다.',
  '- 사용자가 거들어야 하면 그대로 둔다: 로그인·인증을 맡겼을 때, 화면을 직접 보거나 조작해 달라고 했을 때, 사용자가 창을 띄워 두라고 했을 때 등. 남겨 두는 이유를 응답에 한 줄 적는다.',
  '- 그 밖에는 닫는다: pnpm browser:stop (하나만: --chrome / --firefox)',
].join('\n');
process.stdout.write(JSON.stringify({ decision: 'block', reason }));
