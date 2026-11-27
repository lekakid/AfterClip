/**
 * 다른 탭(창)의 영상을 저장·스크린샷 단축키로 다룬다.
 *
 * 단축키를 받은 창이 아니라 마우스가 있는 창(초점이 없어도 마우스 이동은 받는다)의 영상을 쓴다.
 * - 마우스가 영상 위에 있거나 녹화 중인 탭의 최상위는 GM 저장소 목록(videoTabs)에 자기 탭과 마우스 상태를 올려 두고
 *   HEARTBEAT_MS마다 새로 쓴다. 마우스 상태가 바뀌면 바로 쓴다 (POLL_MS마다 확인). 둘 다 아니게 되면 내린다.
 *   - save: 마우스가 녹화 중인 영상 위 (저장 단축키)
 *   - shot: 마우스가 녹화 대상 영상 위, 녹화 중이 아니어도 (스크린샷 단축키)
 *   그 탭의 iframe 영상 위여도 같다 (그 최상위가 iframe에 넘김).
 *   숨겨진 탭은 녹화가 멈추고 마우스도 올릴 수 없으므로 목록에는 보이는 탭(다른 창에 띄운 탭)만 남는다.
 * - 키를 받은 최상위는 마우스가 자기 영상 위가 아니고 목록에 그런 다른 탭이 있을 때만 단축키를 가로채
 *   그 탭에 명령(tabCommand)을 보낸다.
 * - 스크린샷: 클립보드에는 초점과 사용자 활성화가 있는 키를 받은 탭만 쓸 수 있다. 키를 받은 탭이 바로 클립보드 쓰기를
 *   시작하고(ClipboardItem에 Promise), 영상이 있는 탭은 PNG를 base64로 GM 저장소(tabShot)에 실어 보낸다.
 *   받은 쪽은 바로 지운다 (저장소에 MB 단위 값이 남지 않게). 복사했으면 영상이 있는 탭에 알려 영상 구석에 알림을 띄운다.
 * - 목록을 여러 탭이 읽고 고쳐 쓰므로 동시에 쓰면 한쪽이 빠질 수 있다. 다음 박동에 다시 올라오고,
 *   STALE_MS 넘게 새로 쓰지 않은 탭(닫혔거나 멈춤)은 없는 것으로 본다.
 * - GM 저장소는 페이지가 읽거나 쓸 수 없으므로 페이지가 명령을 흉내 내거나 이미지를 엿볼 수 없다.
 */
const HEARTBEAT_MS = 2000;
const STALE_MS = 6000;
const POLL_MS = 150;
const SHOT_WAIT_MS = 5000; // 스크린샷: 다른 탭의 이미지를 기다리는 시간
const SHOT_KEEP_MS = 30_000; // 보낸 스크린샷의 복사 알림을 기다리는 시간

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** ArrayBuffer → base64 (FileReader는 큰 버퍼도 메인 스레드를 오래 잡지 않는다) */
function toBase64(buffer) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([buffer]));
  });
}

/** base64 → ArrayBuffer (data URL fetch는 페이지 CSP connect-src에 막힐 수 있어 직접 푼다) */
function fromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/**
 * @param {{ load: () => object, store: (map: object) => void, listen: (fn: (map: object) => void) => void,
 *           sendCommand: (msg: object) => void, listenCommand: (fn: (msg: object) => void) => void,
 *           sendShot: (msg: object | null) => void, listenShot: (fn: (msg: object) => void) => void,
 *           isRecording: () => boolean, hover: () => { save: boolean, shot: boolean },
 *           onSave: () => void,
 *           onShot: () => ({ png: Promise<{ buffer: ArrayBuffer, width: number, height: number }>, copied: () => void } | null) }} deps
 *   load/store/listen: 탭 목록 { [tabId]: { at, save, shot, host } }
 *   sendShot/listenShot: 스크린샷 이미지 통로 (GM 저장소 한 칸, 받으면 null로 지움)
 *   isRecording: 이 탭(최상위나 그 iframe)이 녹화 중인지
 *   hover: 마우스가 이 탭의 녹화 중인 영상(save)·녹화 대상 영상(shot) 위인지 (최상위나 iframe)
 *   onSave: 다른 탭에서 저장 단축키를 눌렀다
 *   onShot: 다른 탭에서 스크린샷 단축키를 눌렀다. 마우스 아래 영상의 PNG와 복사됐을 때 부를 함수. 영상이 없으면 null
 * @returns {{ hasOther: (kind: 'save' | 'shot') => boolean, saveOther: () => string | null,
 *             shotOther: () => (Promise<{ buffer: ArrayBuffer, width: number, height: number }> & { tab: string, n: string }) | null,
 *             shotCopied: (pending: { tab: string, n: string }) => void }}
 *   saveOther: 다른 탭에 저장 명령을 보내고 그 탭의 호스트를 돌려준다. 그런 탭이 없으면 null
 *   shotOther: 다른 탭에 스크린샷을 요청한다. 그런 탭이 없으면 null
 */
export function createTabLink({ load, store, listen, sendCommand, listenCommand, sendShot, listenShot, isRecording, hover, onSave, onShot }) {
  const tabId = randomId();
  let tabs = load() ?? {};
  let listed = false;
  let last = { save: false, shot: false };
  let lastWrite = 0;
  const fresh = (t, now) => !!t && now - t.at < STALE_MS;

  function write(entry) {
    const now = Date.now();
    const map = {};
    for (const [id, t] of Object.entries(load() ?? {})) if (id !== tabId && fresh(t, now)) map[id] = t;
    if (entry) map[tabId] = entry;
    tabs = map;
    store(map);
  }

  function check() {
    const h = hover();
    if (isRecording() || h.shot) {
      if (listed && h.save === last.save && h.shot === last.shot && Date.now() - lastWrite < HEARTBEAT_MS) return;
      listed = true;
      last = h;
      lastWrite = Date.now();
      write({ at: lastWrite, save: h.save, shot: h.shot, host: location.hostname });
    } else if (listed) {
      listed = false;
      write(null);
    }
  }
  setInterval(check, POLL_MS);
  window.addEventListener('pagehide', () => {
    if (!listed) return;
    listed = false;
    write(null);
  });

  listen((map) => {
    tabs = map ?? {};
  });

  // 보낸 스크린샷 n → 복사됐을 때 부를 함수
  const sent = new Map();
  listenCommand((m) => {
    if (m?.to !== tabId) return;
    if (m.kind === 'save') {
      console.log('[AfterClip]', '다른 탭의 저장 단축키');
      onSave();
    } else if (m.kind === 'shot' && typeof m.n === 'string' && typeof m.from === 'string') {
      console.log('[AfterClip]', '다른 탭의 스크린샷 단축키');
      answerShot(m.from, m.n);
    } else if (m.kind === 'shotCopied' && typeof m.n === 'string') {
      sent.get(m.n)?.();
      sent.delete(m.n);
    }
  });

  async function answerShot(to, n) {
    const r = onShot();
    if (!r) return sendShot({ to, n, error: '영상이 없음' });
    try {
      const { buffer, width, height } = await r.png;
      sent.set(n, r.copied);
      setTimeout(() => sent.delete(n), SHOT_KEEP_MS);
      sendShot({ to, n, width, height, data: await toBase64(buffer) });
    } catch (e) {
      sendShot({ to, n, error: e.message });
    }
  }

  // 요청한 스크린샷 n → { resolve, reject, timer }
  const waiting = new Map();
  listenShot((m) => {
    if (m?.to !== tabId || typeof m.n !== 'string') return;
    const w = waiting.get(m.n);
    sendShot(null); // 받았으면 바로 지운다
    if (!w) return;
    waiting.delete(m.n);
    clearTimeout(w.timer);
    if (typeof m.data !== 'string') return w.reject(new Error(String(m.error ?? '이미지를 받지 못함')));
    try {
      w.resolve({ buffer: fromBase64(m.data), width: Number(m.width) || 0, height: Number(m.height) || 0 });
    } catch (e) {
      w.reject(e);
    }
  });

  function other(kind) {
    const now = Date.now();
    let best = null;
    for (const [id, t] of Object.entries(tabs)) {
      if (id === tabId || !fresh(t, now)) continue;
      if (t[kind] === true && (!best || t.at > best.at)) best = { id, ...t };
    }
    return best;
  }

  return {
    hasOther: (kind) => !!other(kind),
    saveOther() {
      const t = other('save');
      if (!t) return null;
      sendCommand({ to: t.id, kind: 'save', n: randomId() });
      return String(t.host ?? '');
    },
    shotOther() {
      const t = other('shot');
      if (!t) return null;
      const n = randomId();
      const result = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(n);
          reject(new Error('다른 창에서 이미지를 받지 못함'));
        }, SHOT_WAIT_MS);
        waiting.set(n, { resolve, reject, timer });
      });
      console.log('[AfterClip]', `다른 탭(${t.host})에 스크린샷을 요청함`);
      sendCommand({ to: t.id, from: tabId, kind: 'shot', n });
      return Object.assign(result, { tab: t.id, n });
    },
    shotCopied({ tab, n }) {
      sendCommand({ to: tab, kind: 'shotCopied', n });
    },
  };
}
