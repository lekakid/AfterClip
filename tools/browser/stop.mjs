// 시험 브라우저를 닫는다 (턴이 끝날 때, 사용자가 거들 일이 없으면)
//   node tools/browser/stop.mjs [--chrome | --firefox] [--force]   기본은 둘 다
// 꺼져 있는 브라우저는 건너뛴다. 사용자의 평소 브라우저는 건드리지 않는다 (전용 프로필·디버그 포트만).
// 다른 작업 폴더가 잠금(lock.mjs)을 잡은 브라우저는 그 세션이 쓰는 중이라 닫지 않는다 (--force면 닫는다).
import * as chrome from './chrome.mjs';
import * as firefox from './firefox.mjs';
import { mayStop } from './lock.mjs';

const argv = process.argv.slice(2);
const only = argv.includes('--chrome') ? 'chrome' : argv.includes('--firefox') ? 'firefox' : null;
const force = argv.includes('--force');

if (only !== 'firefox') {
  if (!(await chrome.alive())) console.log('Chrome 꺼져 있음');
  else if (mayStop('chrome', force)) {
    await chrome.shutdown().catch((e) => console.log('Chrome 닫기 실패', e.message));
    console.log('Chrome 닫음');
  }
}
if (only !== 'chrome') {
  if (!(await firefox.portOpen())) console.log('Firefox 꺼져 있음');
  else if (mayStop('firefox', force)) {
    // 세션이 바빠 붙지 못하면 shutdown이 전용 프로필 프로세스를 끝낸다
    await firefox.shutdown(await firefox.tryConnect().catch(() => null));
    console.log('Firefox 닫음');
  }
}
