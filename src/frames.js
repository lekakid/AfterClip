/**
 * iframe 속 영상 지원: 프레임마다 스크립트가 따로 돌며 자기 영상을 녹화하고, 최상위 프레임이 이를 묶는다.
 *
 * - 녹화, 영상 위 버튼, 설정 창, 그 프레임에 초점이 있을 때의 단축키는 각 프레임이 스스로 처리한다.
 * - 설정 창은 iframe에서 열어도 최상위에 띄운다. 단 그 iframe(이나 그 안)이 전체 화면이면 최상위 창은 보이지 않거나
 *   눌리지 않으므로 그 iframe에 띄운다 (최상위가 전체 화면인 iframe을 찾아 settingsLocal 명령을 보냄).
 * - 저장 단축키는 마우스가 녹화 대상 영상 위에 있을 때만 쓴다. 최상위에 초점이 있고 마우스가
 *   녹화 중인 iframe 영상 위에 있으면 그 iframe에 넘긴다 (iframe이 마우스가 영상 위에 있는지를 바로 알린다).
 * - 스크린샷 단축키도 같은 경우에 iframe의 이미지를 받아 최상위가 클립보드에 넣는다. 키를 받은 최상위에만
 *   초점과 사용자 활성화가 있어 iframe은 클립보드에 쓰지 못한다 (이미지는 포트로, 요청 번호는 bus로).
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
const SHOT_WAIT_MS = 5000; // 스크린샷 단축키: iframe의 이미지를 기다리는 시간
const CONNECT_WAIT_MS = 1500; // 설정 창 요청 때 최상위와 연결되기를 기다리는 시간 (넘으면 이 프레임에 띄움)

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** 파일 이름 보정: 경로 문자를 지우고 확장자는 .mp4(녹화)나 .png(스크린샷)만 둔다 */
function safeFileName(name) {
  const raw = String(name ?? '');
  const ext = /\.png$/i.test(raw) ? 'png' : 'mp4';
  const base = raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\.(mp4|png)$/i, '').trim().slice(0, 120);
  return `${base || 'replay'}.${ext}`;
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
 * @param {{ bus: Bus, download: (buffer: ArrayBuffer, name: string) => void, onSettings?: () => void, onConnect?: () => void }} deps
 *   onSettings: iframe이 설정 창을 띄워 달라고 할 때
 *   onConnect: 처음으로 iframe이 연결을 청할 때 (지원 사이트가 아닌 최상위는 이때 버전을 로그에 남긴다)
 * @returns {{ delegate: (kind: string) => boolean, delegateHovered: (kind: string) => boolean, frames: () => object[],
 *             settingsIn: (iframe: HTMLIFrameElement) => boolean, hovered: () => boolean,
 *             shotHovered: () => (Promise<{ buffer: ArrayBuffer, width: number, height: number }> & { frameId: string }) | null,
 *             shotCopied: (frameId: string) => boolean }}
 *   delegateHovered/hovered: 마우스가 영상 위에 있는 iframe만 본다 ('save'는 녹화 중인 iframe만)
 *   settingsIn: 그 iframe의 스크립트에 설정 창을 띄우라고 한다. 연결된 적 없는 iframe이면 false
 */
export function createTopBridge({ bus, download, onSettings, onConnect }) {
  let connected = false;
  const tabId = randomId();
  const frames = new Map(); // frameId → { brief, area, host, hover, at }  hover: 마우스가 그 iframe의 녹화 대상 영상 위
  const windows = new Map(); // frameId → 그 iframe의 window (전체 화면 iframe을 찾을 때)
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

  // 스크린샷 요청 번호 n → { resolve, reject, timer }. n은 bus로만 보내므로 그 iframe 스크립트만 답할 수 있다
  const shots = new Map();
  function takeShot(fm) {
    const s = typeof fm.n === 'string' && shots.get(fm.n);
    if (!s) return;
    shots.delete(fm.n);
    clearTimeout(s.timer);
    if (fm.buffer instanceof ArrayBuffer) s.resolve({ buffer: fm.buffer, width: Number(fm.width) || 0, height: Number(fm.height) || 0 });
    else s.reject(new Error(String(fm.error ?? '이미지를 받지 못함')));
  }

  bus.listen((m) => {
    if (m?.tabId !== tabId) return;
    if (m.kind === 'file') takeFile(m.n, { name: safeFileName(m.name) });
    else if (m.kind === 'settings') onSettings?.();
  });

  window.addEventListener('message', (e) => {
    const m = e.data?.[KEY];
    if (!m || e.source === window) return;
    if (typeof m.frameId === 'string' && e.source) windows.set(m.frameId, e.source);
    if (m.type === 'hello' && typeof m.frameId === 'string') {
      if (!connected) {
        connected = true;
        onConnect?.();
      }
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (pe) => {
        const fm = pe.data;
        if (fm?.type === 'file' && fm.buffer instanceof ArrayBuffer) takeFile(fm.n, { buffer: fm.buffer });
        else if (fm?.type === 'shot') takeShot(fm);
      };
      const key = randomId();
      port1.postMessage({ type: 'key', key });
      bus.send({ tabId, frameId: m.frameId, kind: 'key', key });
      e.source?.postMessage({ [KEY]: { type: 'tab', tabId } }, '*', [port2]);
    } else if (m.type === 'status' && typeof m.frameId === 'string') {
      if (m.brief?.state === 'none') frames.delete(m.frameId);
      else frames.set(m.frameId, { brief: m.brief, area: Number(m.area) || 0, host: String(m.host ?? ''), hover: m.hover === true, at: performance.now() });
    }
  });

  /**
   * @param {{ hovered?: boolean, recording?: boolean }} [opts]
   *   hovered: 마우스가 영상 위에 있는 iframe만. recording: 녹화 중인 iframe만 (저장)
   */
  function pick({ hovered = false, recording = true } = {}) {
    const now = performance.now();
    let best = null;
    for (const [frameId, f] of frames) {
      if (now - f.at > STALE_MS) {
        frames.delete(frameId);
        continue;
      }
      if ((recording && f.brief?.state !== 'recording') || (hovered && !f.hover)) continue;
      if (!best || f.area > best.area) best = { frameId, ...f };
    }
    return best;
  }

  function send(kind, f) {
    if (!f) return false;
    console.log('[ReplayRecorder]', `iframe(${f.host})에 ${kind} 명령을 넘김`);
    bus.send({ tabId, frameId: f.frameId, kind, title: document.title, n: randomId() });
    return true;
  }

  return {
    hovered: (kind = 'save') => !!pick({ hovered: true, recording: kind === 'save' }),
    delegate: (kind) => send(kind, pick()),
    delegateHovered: (kind) => send(kind, pick({ hovered: true, recording: kind === 'save' })),
    /** 마우스 아래 iframe 영상의 지금 화면 PNG를 받는다. 그런 iframe이 없으면 null */
    shotHovered() {
      const f = pick({ hovered: true, recording: false });
      if (!f) return null;
      const n = randomId();
      const result = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          shots.delete(n);
          reject(new Error('iframe에서 이미지를 받지 못함'));
        }, SHOT_WAIT_MS);
        shots.set(n, { resolve, reject, timer });
      });
      console.log('[ReplayRecorder]', `iframe(${f.host})에 스크린샷을 요청함`);
      bus.send({ tabId, frameId: f.frameId, kind: 'shot', n });
      return Object.assign(result, { frameId: f.frameId });
    },
    /** 그 iframe에 스크린샷을 클립보드에 넣었다고 알린다 (iframe이 자기 영상 구석에 알림을 띄움) */
    shotCopied(frameId) {
      if (!windows.has(frameId) && !frames.has(frameId)) return false;
      bus.send({ tabId, frameId, kind: 'shotCopied', n: randomId() });
      return true;
    },
    frames: () => [...frames.entries()].map(([frameId, f]) => ({ frameId, ...f })),
    settingsIn(iframe) {
      for (const [frameId, win] of windows) {
        if (win !== iframe.contentWindow) continue;
        bus.send({ tabId, frameId, kind: 'settingsLocal', n: randomId() });
        return true;
      }
      return false;
    },
  };
}

/**
 * iframe 쪽. 녹화 대상이 생기면 최상위에 상태를 보고하고, 자기에게 온 명령을 처리한다.
 * @param {{ bus: Bus, manager: import('./manager.js').ReplayManager,
 *           app: { save: (opts?: object) => Promise<void>, toggle: () => void, showSettings: (opts?: object) => void,
 *                  capturePng: () => Promise<{ buffer: ArrayBuffer, width: number, height: number }>, shotCopied: () => void,
 *                  pointerOnTarget: () => boolean, onPointerTargetChange: (fn: (on: boolean) => void) => void } }} deps
 * @returns {{ sendFile: (buffer: ArrayBuffer, name: string) => boolean, requestSettings: () => Promise<boolean> }}
 *   sendFile: 최상위에 저장을 맡긴다. 최상위와 아직 연결되지 않았으면 false (직접 저장해야 함)
 *   requestSettings: 최상위에 설정 창을 띄워 달라고 한다. 연결 중이면 잠깐 기다린다. 연결되지 않으면 false (직접 띄워야 함)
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
  const waiters = new Set(); // 연결되면 부를 함수 (requestSettings가 기다림)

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
      for (const w of waiters) w();
      waiters.clear();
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
    else if (m.kind === 'toggle') app.toggle();
    else if (m.kind === 'settingsLocal') app.showSettings({ local: true });
    else if (m.kind === 'shot' && typeof m.n === 'string') sendShot(m.n);
    else if (m.kind === 'shotCopied') app.shotCopied();
  });

  /** 최상위가 클립보드에 넣을 스크린샷을 포트로 보낸다 (실패하면 알릴 문구를 보낸다) */
  async function sendShot(n) {
    if (!port) return;
    try {
      const { buffer, width, height } = await app.capturePng();
      port.postMessage({ type: 'shot', n, buffer, width, height }, [buffer]);
    } catch (e) {
      port.postMessage({ type: 'shot', n, error: e.message });
    }
  }

  const post = (msg) => window.top.postMessage({ [KEY]: msg }, '*');
  // 최상위 스크립트가 늦게 뜰 수 있으므로 열쇠가 맞는 탭 id를 받을 때까지 몇 번 묻는다.
  // 녹화 대상이 없어도 바로 연결한다: 재생 전 영상이나 녹화하지 않는 영상 위의 설정 버튼도 최상위에 창을 띄워야 한다
  const hello = () => {
    if (tabId || ++hellos > HELLO_TRIES) {
      clearInterval(helloTimer);
      helloTimer = null;
      return;
    }
    post({ type: 'hello', frameId });
  };
  const startHello = () => {
    if (tabId || helloTimer) return;
    hellos = 0;
    hello();
    if (!tabId) helloTimer = setInterval(hello, HELLO_MS);
  };
  startHello();

  // 녹화 대상이 없는 iframe(광고 등)은 상태를 보내지 않는다
  const report = () => {
    if (!manager.target) {
      if (reported) post({ type: 'status', frameId, brief: { state: 'none' } });
      reported = false;
      return;
    }
    reported = true;
    post({ type: 'status', frameId, brief: manager.brief(), area: visibleArea(manager.target), host: location.host, hover: app.pointerOnTarget() });
  };
  setInterval(report, STATUS_MS);
  // 마우스가 영상 위로 오가면 바로 알린다 (최상위의 단축키가 1초 늦게 반응하지 않게)
  app.onPointerTargetChange(report);

  return {
    sendFile(buffer, name) {
      if (!tabId || !port) return false;
      const n = randomId();
      // 배포 빌드는 버퍼를 넘겨준다(transfer): 복사하지 않아 5분 녹화본(최대 약 500MB)도 메모리를 두 배로 쓰지 않는다.
      // 넘기면 이 프레임의 buffer는 비워지므로(byteLength 0), 저장 뒤 이 프레임에서 MP4를 다시 읽어 분석하는
      // 디버그 빌드는 복사한다.
      port.postMessage({ type: 'file', n, buffer }, __DEBUG_BUILD__ ? [] : [buffer]);
      bus.send({ tabId, kind: 'file', n, name });
      return true;
    },
    async requestSettings() {
      if (!tabId) {
        startHello(); // 묻기를 그만둔 뒤라면 다시 묻는다 (최상위 스크립트가 늦게 뜬 경우)
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            waiters.delete(done);
            resolve();
          };
          const timer = setTimeout(done, CONNECT_WAIT_MS);
          waiters.add(done);
        });
        if (!tabId) return false; // 최상위에 스크립트가 없음 (지원 사이트가 아닌 페이지에 박힌 iframe 등)
      }
      // 같은 값이면 저장소 변경으로 알려지지 않으므로 매번 다른 번호를 붙인다
      bus.send({ tabId, kind: 'settings', n: randomId() });
      return true;
    },
  };
}
