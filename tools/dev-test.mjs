// 자동화 시험용 개발 서버. 포트 3100은 사용자가 직접 띄우는 `pnpm dev`의 것이므로, 시험은 3101부터 빈 포트를 쓴다.
//   node tools/dev-test.mjs [start]   빈 포트(3101, 3102, …)에 개발 서버를 띄우고 끝날 때까지 붙어 있는다
//   node tools/dev-test.mjs status    이 작업 폴더의 시험용 서버 포트·PID
//   node tools/dev-test.mjs stop      이 작업 폴더의 시험용 서버를 끈다
// stop은 이 작업 폴더가 잡은 시험 브라우저 잠금(tools/browser/lock.mjs)도 푼다.
// 띄운 포트는 node_modules/.cache/afterclip-dev-test.json에 적어 두고, 시험 도구(tools/browser/profiles.mjs의 devPort)가 읽는다.
// 작업 폴더(워크트리)마다 따로 적으므로 여러 세션이 함께 시험해도 서로의 서버를 쓰지 않는다.
// 포트를 정해 쓰려면 AFTERCLIP_DEV_PORT 환경 변수(이 작업 폴더의 tools/.env도 됨)를 준다 (3100은 받지 않는다).
import './env.mjs'; // .env를 먼저 읽는다
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STATE_FILE = path.join(ROOT, 'node_modules', '.cache', 'afterclip-dev-test.json');
export const USER_PORT = 3100;
const FIRST_PORT = 3101;
const LAST_PORT = 3199;

/** 포트가 비었는지 (127.0.0.1에서 잠깐 열어 본다) @param {number} port */
function isFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/** @param {number} pid */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 이 작업 폴더에서 떠 있는 시험용 서버 @returns {{ port: number, pid: number } | null} */
export function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return s && isAlive(s.pid) ? s : null;
  } catch {
    return null;
  }
}

async function pickPort() {
  const fixed = Number(process.env.AFTERCLIP_DEV_PORT);
  if (fixed) {
    if (fixed === USER_PORT) throw new Error(`${USER_PORT}은 사용자용 개발 서버 포트라 시험에 쓰지 않는다`);
    return fixed;
  }
  for (let p = FIRST_PORT; p <= LAST_PORT; p++) if (await isFree(p)) return p;
  throw new Error(`${FIRST_PORT}~${LAST_PORT}에 빈 포트가 없다`);
}

async function start() {
  const running = readState();
  if (running) {
    console.log(`이미 떠 있음: 포트 ${running.port} (PID ${running.pid})`);
    return;
  }
  const port = await pickPort();
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  // 의존성 캐시를 사용자 서버(node_modules/.vite)와 나눈다 (vite.config.js의 cacheDir)
  const env = { ...process.env, AFTERCLIP_VITE_CACHE_DIR: 'node_modules/.vite-test' };
  const child = spawn(process.execPath, [vite, '--port', String(port), '--strictPort', '--no-open'], { cwd: ROOT, stdio: 'inherit', env });
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ port, pid: child.pid }));
  console.log(`시험용 개발 서버: http://127.0.0.1:${port} (PID ${child.pid})`);
  const cleanup = () => {
    const s = readState();
    if (!s || s.pid === child.pid) fs.rmSync(STATE_FILE, { force: true });
  };
  child.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill());
}

function stop() {
  const s = readState();
  if (!s) {
    fs.rmSync(STATE_FILE, { force: true });
    console.log('꺼져 있음');
    return;
  }
  // Windows는 자식(vite)까지 끝내도록 taskkill /T를 쓴다
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(s.pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(s.pid);
  fs.rmSync(STATE_FILE, { force: true });
  console.log(`끔: 포트 ${s.port} (PID ${s.pid})`);
}

/** 시험을 마쳤으므로 이 작업 폴더가 잡은 시험 브라우저 잠금도 푼다 (tools/browser/lock.mjs) */
async function releaseBrowserLocks() {
  const { releaseOwnLocks } = await import('./browser/lock.mjs');
  releaseOwnLocks();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] ?? 'start';
  if (cmd === 'start') await start();
  else if (cmd === 'stop') {
    stop();
    await releaseBrowserLocks();
  }
  else if (cmd === 'status') {
    const s = readState();
    console.log(s ? `포트 ${s.port} (PID ${s.pid})` : '꺼져 있음');
  } else console.log('명령: start | status | stop');
}
