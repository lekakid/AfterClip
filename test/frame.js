// iframe 속 영상 시험의 최상위 프레임. 실제 스크립트의 main.js처럼 최상위 쪽 연결(createTopBridge)을 붙인다.
// ?child=… 뒤의 파라미터는 그대로 iframe(test/replay.html)에 넘긴다.
import { ReplayManager } from '../src/record/manager.js';
import { createApp } from '../src/app.js';
import { createTopBridge } from '../src/link/frames.js';
import { DEFAULTS } from '../src/prefs/defaults.js';

const params = new URLSearchParams(location.search);
params.set('child', '1');
// ?noclip=1 : iframe의 클립보드 쓰기를 권한 정책으로 막는다 (allow 속성에 clipboard-write가 없는 교차 출처 iframe 흉내)
if (params.has('noclip')) document.getElementById('child').allow += "; clipboard-write 'none'";
document.getElementById('child').src = `./replay.html?${params}`;
// ?h=360 : iframe 높이(px). 낮은 iframe에 뜬 편집 창(안내를 빼고 줄임) 확인용
if (params.has('h')) document.getElementById('child').style.height = `${Number(params.get('h'))}px`;

// 실제 스크립트는 GM 저장소를 쓰지만, 시험 페이지에서는 같은 출처 BroadcastChannel로 흉내 낸다
const bc = new BroadcastChannel('afterclip-bus');
const bus = { send: (m) => bc.postMessage(m), listen: (fn) => bc.addEventListener('message', (e) => fn(e.data)) };
// ?nobridge=1 : 최상위에 스크립트가 없는 페이지 흉내 (최상위 쪽 연결을 붙이지 않는다 → iframe이 편집 창·저장을 스스로 함)
const NOBRIDGE = params.has('nobridge');

const cfg = { ...DEFAULTS };
// ?passive=1 : 지원 사이트가 아닌 최상위 흉내 (녹화하지 않고 iframe만 돕는다, main.js 참고)
const PASSIVE = params.has('passive');
const manager = new ReplayManager({ getConfig: () => cfg, mode: params.get('mode') ?? 'auto' });
if (!PASSIVE) manager.init();
window.__topConnects = 0;
// 최상위가 저장한 파일 기록 (실제로 내려받지는 않는다): iframe이 보낸 파일, 최상위 편집 창이 묶은 MP4, iframe 영상의 스크린샷 파일
window.__topDownloads = [];
const topDownload = (data, name) => {
  // MP4는 Blob, 스크린샷은 ArrayBuffer (magic: 첫 12바이트)
  const bytes = data instanceof Blob ? data.size : data.byteLength;
  const magic = data instanceof ArrayBuffer ? [...new Uint8Array(data, 0, Math.min(12, bytes))].map((b) => b.toString(16).padStart(2, '0')).join('') : '';
  window.__topDownloads.push({ name, bytes, magic });
  // 최상위 편집 창이 묶은 MP4는 iframe에 없으므로, iframe의 __beeps·__sync 등이 분석하도록 iframe 쪽 #out에 넣는다 (같은 출처)
  const out = name.endsWith('.mp4') && bytes ? document.getElementById('child').contentDocument?.getElementById('out') : null;
  if (out) out.src = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }));
};
const bridge = NOBRIDGE ? null : createTopBridge({
  bus,
  download: topDownload,
  onConnect: () => window.__topConnects++,
  onSettings: (draft) => {
    window.__topSettingsOpened = (window.__topSettingsOpened ?? 0) + 1;
    window.__topSettingsDraft = draft ?? null;
    window.__top.showSettings({ draft });
  },
  canEdit: () => window.__top.frameEditorAnswer(),
  onEdit: (clip) => {
    window.__topEditorOpened = (window.__topEditorOpened ?? 0) + 1;
    window.__top.openFrameEditor(clip);
  },
  canBurst: (count) => window.__top.frameBurstAnswer(count),
  onBurstShot: (m) => {
    if (m.i === 0) window.__topBurstOpened = (window.__topBurstOpened ?? 0) + 1;
    window.__top.frameBurstShot(m);
  },
});
window.__bridge = bridge;
window.__topSelfSaves = 0;
window.__top = createApp({
  manager,
  version: 'test-top',
  loadConfig: () => ({ ...cfg }),
  saveConfig: (next) => ({ ...Object.assign(cfg, next) }),
  copyText: () => {},
  // 최상위 앱이 직접 내려받은 횟수 (iframe 영상의 스크린샷 파일, 최상위 편집 창 저장). 기록은 __topDownloads에도 남는다
  download: (data, name) => {
    window.__topSelfSaves++;
    topDownload(data, name);
  },
  delegate: bridge?.delegate,
  settingsInFrame: bridge?.settingsIn,
  passive: PASSIVE,
  hoveredFrame: bridge?.hovered,
  delegateHovered: bridge?.delegateHovered,
  shotHovered: bridge?.shotHovered,
  shotCopied: bridge?.shotCopied,
});
setInterval(() => {
  document.getElementById('status').textContent = `iframe 보고: ${JSON.stringify(bridge?.frames() ?? '연결 안 함')}`;
}, 1000);
