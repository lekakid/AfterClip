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
 * - 파일 저장(iframe → 최상위): iframe 안의 <a download>는 브라우저가 막을 수 있으므로
 *   (사용자 동작 없이 시작된 교차 출처·sandbox iframe의 다운로드) 최상위가 대신 저장한다.
 *   - 데이터는 탭 id를 알려 줄 때 함께 넘긴 MessagePort로 보낸다. window.postMessage로 보내면
 *     최상위 페이지가 녹화 내용을 엿볼 수 있다.
 *   - 최상위 페이지가 가짜 탭 id와 자기 포트를 iframe에 줄 수 있으므로, 최상위 스크립트는 포트와 bus로
 *     같은 열쇠(key)를 보내고 iframe은 둘이 맞는 포트만 쓴다.
 *   - 포트는 iframe 페이지도 가로챌 수 있으므로, 파일 번호(n)와 파일 이름은 bus로 보내고
 *     둘이 맞을 때만 저장한다. 페이지가 최상위를 시켜 아무 파일이나 내려받게 할 수 없다.
 */
const KEY = '__replayRecorder';
const STATUS_MS = 1000;
const STALE_MS = 3500; // 이보다 오래 보고가 없는 iframe은 없는 것으로 본다
const HELLO_MS = 1500;
const HELLO_TRIES = 20;
const FILE_WAIT_MS = 30_000; // 포트와 bus 중 한쪽만 도착한 파일을 기다리는 시간

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** 파일 이름 보정: 경로 문자를 지우고 확장자는 .mp4로 고정 */
function safeFileName(name) {
  const base = String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\.mp4$/i, '').trim().slice(0, 120);
  return `${base || 'replay'}.mp4`;
}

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
 * 최상위 프레임 쪽. iframe의 상태를 모으고, 명령을 넘길 대상을 고르고, iframe이 보낸 파일을 저장한다.
 * @param {{ bus: Bus, download: (buffer: ArrayBuffer, name: string) => void }} deps
 * @returns {{ delegate: (kind: string) => boolean, frames: () => object[] }}
 */
export function createTopBridge({ bus, download }) {
  const tabId = randomId();
  const frames = new Map(); // frameId → { brief, area, host, at }
  // 파일 번호 n → { name?(bus), buffer?(포트), timer }. 둘 다 모이면 저장한다
  const files = new Map();

  function takeFile(n, part) {
    if (typeof n !== 'string') return;
    const f = files.get(n) ?? { timer: setTimeout(() => files.delete(n), FILE_WAIT_MS) };
    Object.assign(f, part);
    files.set(n, f);
    if (f.name === undefined || !f.buffer) return;
    clearTimeout(f.timer);
    files.delete(n);
    console.log('[ReplayRecorder]', `iframe이 보낸 파일 저장: ${f.name} (${(f.buffer.byteLength / 1048576).toFixed(1)}MB)`);
    download(f.buffer, f.name);
  }

  bus.listen((m) => {
    if (m?.tabId === tabId && m.kind === 'file') takeFile(m.n, { name: safeFileName(m.name) });
  });

  window.addEventListener('message', (e) => {
    const m = e.data?.[KEY];
    if (!m || e.source === window) return;
    if (m.type === 'hello' && typeof m.frameId === 'string') {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (pe) => {
        const fm = pe.data;
        if (fm?.type === 'file' && fm.buffer instanceof ArrayBuffer) takeFile(fm.n, { buffer: fm.buffer });
      };
      const key = randomId();
      port1.postMessage({ type: 'key', key });
      bus.send({ tabId, frameId: m.frameId, kind: 'key', key });
      e.source?.postMessage({ [KEY]: { type: 'tab', tabId } }, '*', [port2]);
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
 * @returns {{ sendFile: (buffer: ArrayBuffer, name: string) => boolean }}
 *   sendFile: 최상위에 저장을 맡긴다. 최상위와 아직 연결되지 않았으면 false (직접 저장해야 함)
 */
export function createFrameBridge({ bus, manager, app }) {
  const frameId = randomId();
  let tabId = null;
  let port = null; // 열쇠가 맞아 믿을 수 있는 포트
  const candidates = []; // 열쇠를 아직 맞춰 보지 못한 { tabId, port, key? }
  const busKeys = new Set(); // bus로 받은 `${tabId} ${key}`
  let hellos = 0;
  let helloTimer = null;
  let reported = false;

  window.addEventListener('message', (e) => {
    const m = e.data?.[KEY];
    if (m?.type === 'tab' && e.source === window.top && typeof m.tabId === 'string') {
      const p = e.ports?.[0];
      if (!p) return;
      const c = { tabId: m.tabId, port: p };
      candidates.push(c);
      p.onmessage = (pe) => {
        if (pe.data?.type !== 'key' || typeof pe.data.key !== 'string') return;
        c.key = pe.data.key;
        checkKeys();
      };
    }
  });

  // 포트로 받은 열쇠와 bus로 받은 열쇠가 같은 포트만 쓴다. 맞으면 그 탭 id도 믿는다
  function checkKeys() {
    for (const c of candidates) {
      if (!c.key || !busKeys.has(`${c.tabId} ${c.key}`)) continue;
      tabId = c.tabId;
      port = c.port;
      clearInterval(helloTimer);
      busKeys.clear();
      port.onmessage = null;
      for (const o of candidates) if (o !== c) o.port.close();
      candidates.length = 0;
      return;
    }
  }

  bus.listen((m) => {
    if (m?.kind === 'key' && m.frameId === frameId && typeof m.tabId === 'string') {
      busKeys.add(`${m.tabId} ${m.key}`);
      return checkKeys();
    }
    if (!tabId || m?.tabId !== tabId || m.frameId !== frameId) return;
    if (m.kind === 'save') app.save({ title: typeof m.title === 'string' ? m.title : undefined });
    else if (m.kind === 'status') app.showStatus();
  });

  const post = (msg) => window.top.postMessage({ [KEY]: msg }, '*');
  // 최상위 스크립트가 늦게 뜰 수 있으므로 열쇠가 맞는 탭 id를 받을 때까지 몇 번 묻는다
  const hello = () => {
    if (tabId || ++hellos > HELLO_TRIES) return clearInterval(helloTimer);
    post({ type: 'hello', frameId });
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

  return {
    sendFile(buffer, name) {
      if (!tabId || !port) return false;
      const n = randomId();
      // 버퍼는 넘겨주지(transfer) 않고 복사한다. 저장 뒤에 이 프레임에서 MP4를 다시 읽어 분석한다
      port.postMessage({ type: 'file', n, buffer });
      bus.send({ tabId, kind: 'file', n, name });
      return true;
    },
  };
}
