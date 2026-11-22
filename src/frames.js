/**
 * iframe 속 영상 지원: 프레임마다 스크립트가 따로 돌며 자기 영상을 녹화하고, 최상위 프레임이 이를 묶는다.
 *
 * - 녹화, 영상 위 버튼, 설정 창, 그 프레임에 초점이 있을 때의 단축키는 각 프레임이 스스로 처리한다.
 * - Tampermonkey 메뉴는 최상위 프레임만 등록한다. 최상위에 녹화 중인 영상이 없으면
 *   녹화 중인 iframe 중 가장 크게 보이는 것에 저장·상태 보기를 넘긴다 (최상위에 초점이 있을 때의 단축키도).
 *
 * 통신
 * - 상태 보고(iframe → 최상위)와 탭 id 알림(최상위 → iframe)은 postMessage. 페이지가 흉내 내도
 *   잘못된 iframe을 고르거나 명령이 닿지 않을 뿐이라 문제없다.
 * - 명령(최상위 → iframe)은 GM 저장소(bus)를 거친다. 페이지는 GM 저장소를 읽거나 쓸 수 없으므로
 *   페이지 스크립트가 저장 명령을 흉내 낼 수 없다. 저장소는 모든 탭이 같이 쓰므로 탭 id로 거른다.
 * - 녹화한 데이터는 프레임 밖으로 내보내지 않는다 (postMessage로 보내면 페이지가 엿볼 수 있다).
 *   iframe은 GM_download로 직접 저장한다.
 */
const KEY = '__replayRecorder';
const STATUS_MS = 1000;
const STALE_MS = 3500; // 이보다 오래 보고가 없는 iframe은 없는 것으로 본다
const HELLO_MS = 1500;
const HELLO_TRIES = 20;

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** 지금 화면에 보이는 영상 넓이 (iframe 안 기준) */
function visibleArea(video) {
  if (!video?.isConnected) return 0;
  const r = video.getBoundingClientRect();
  const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
  const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  return Math.round(w * h);
}

/**
 * @typedef {{ send: (msg: object) => void, listen: (fn: (msg: object) => void) => void }} Bus
 *   GM 저장소 위의 명령 통로 (시험 페이지에서는 BroadcastChannel로 흉내 낸다)
 */

/**
 * 최상위 프레임 쪽. iframe의 상태를 모으고, 명령을 넘길 대상을 고른다.
 * @param {{ bus: Bus }} deps
 * @returns {{ delegate: (kind: string) => boolean, frames: () => object[] }}
 */
export function createTopBridge({ bus }) {
  const tabId = randomId();
  const frames = new Map(); // frameId → { brief, area, host, at }

  window.addEventListener('message', (e) => {
    const m = e.data?.[KEY];
    if (!m || e.source === window) return;
    if (m.type === 'hello') {
      e.source?.postMessage({ [KEY]: { type: 'tab', tabId } }, '*');
    } else if (m.type === 'status' && typeof m.frameId === 'string') {
      if (m.brief?.state === 'none') frames.delete(m.frameId);
      else frames.set(m.frameId, { brief: m.brief, area: Number(m.area) || 0, host: String(m.host ?? ''), at: performance.now() });
    }
  });

  function pick() {
    const now = performance.now();
    let best = null;
    for (const [frameId, f] of frames) {
      if (now - f.at > STALE_MS) {
        frames.delete(frameId);
        continue;
      }
      if (f.brief?.state !== 'recording') continue;
      if (!best || f.area > best.area) best = { frameId, ...f };
    }
    return best;
  }

  return {
    delegate(kind) {
      const f = pick();
      if (!f) return false;
      console.log('[ReplayRecorder]', `iframe(${f.host})에 ${kind} 명령을 넘김`);
      bus.send({ tabId, frameId: f.frameId, kind, title: document.title, n: randomId() });
      return true;
    },
    frames: () => [...frames.entries()].map(([frameId, f]) => ({ frameId, ...f })),
  };
}

/**
 * iframe 쪽. 녹화 대상이 생기면 최상위에 상태를 보고하고, 자기에게 온 명령을 처리한다.
 * @param {{ bus: Bus, manager: import('./manager.js').ReplayManager,
 *           app: { save: (opts?: object) => Promise<void>, showStatus: () => void } }} deps
 */
export function createFrameBridge({ bus, manager, app }) {
  const frameId = randomId();
  let tabId = null;
  let hellos = 0;
  let helloTimer = null;
  let reported = false;

  window.addEventListener('message', (e) => {
    const m = e.data?.[KEY];
    if (m?.type === 'tab' && e.source === window.top && typeof m.tabId === 'string') {
      tabId = m.tabId;
      clearInterval(helloTimer);
    }
  });

  bus.listen((m) => {
    if (!tabId || m?.tabId !== tabId || m.frameId !== frameId) return;
    if (m.kind === 'save') app.save({ title: typeof m.title === 'string' ? m.title : undefined });
    else if (m.kind === 'status') app.showStatus();
  });

  const post = (msg) => window.top.postMessage({ [KEY]: msg }, '*');
  // 최상위 스크립트가 늦게 뜰 수 있으므로 탭 id를 받을 때까지 몇 번 묻는다
  const hello = () => {
    if (tabId || ++hellos > HELLO_TRIES) return clearInterval(helloTimer);
    post({ type: 'hello' });
  };

  // 녹화 대상이 없는 iframe(광고 등)은 아무것도 보내지 않는다
  setInterval(() => {
    if (!manager.target) {
      if (reported) post({ type: 'status', frameId, brief: { state: 'none' } });
      reported = false;
      return;
    }
    if (!helloTimer) {
      hello();
      helloTimer = setInterval(hello, HELLO_MS);
    }
    reported = true;
    post({ type: 'status', frameId, brief: manager.brief(), area: visibleArea(manager.target), host: location.host });
  }, STATUS_MS);
}
