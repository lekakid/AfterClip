// Tampermonkey(dhdgffkkebhmkfjojejmpbldmpobfkfo) 서비스 워커가 생길 때까지 기다린다 (최대 10분)
import { connect } from './chrome.mjs';
const browser = await connect();
const t0 = Date.now();
while (Date.now() - t0 < 600_000) {
  const t = browser.targets().find((x) => x.url().startsWith('chrome-extension://dhdgffkkebhmkfjojejmpbldmpobfkfo/'));
  if (t) { console.log('Tampermonkey 설치됨', t.type(), t.url()); break; }
  await new Promise((r) => setTimeout(r, 1000));
}
browser.disconnect();
