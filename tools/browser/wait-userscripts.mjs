// Tampermonkey 서비스 워커에서 chrome.userScripts를 쓸 수 있게 될 때까지 기다린다 ("사용자 스크립트 허용", 최대 10분)
import { connect } from './chrome.mjs';
const browser = await connect();
const ID = 'dhdgffkkebhmkfjojejmpbldmpobfkfo';
const t0 = Date.now();
let last = '';
while (Date.now() - t0 < 600_000) {
  const target = browser.targets().find((x) => x.type() === 'service_worker' && x.url().startsWith(`chrome-extension://${ID}/`));
  let r = '서비스 워커 없음';
  if (target) {
    try {
      const w = await target.worker();
      r = await w.evaluate(async () => {
        try { await chrome.userScripts.getScripts(); return 'ok'; } catch (e) { return `막힘: ${e.message}`; }
      });
    } catch (e) { r = `확인 실패: ${e.message}`; }
  }
  if (r !== last) { console.log(new Date().toLocaleTimeString(), r); last = r; }
  if (r === 'ok') break;
  await new Promise((res) => setTimeout(res, 1500));
}
browser.disconnect();
