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
 *   시작하고(ClipboardItem에 Promise), 영상이 있는 탭이 PNG를 GM 저장소(tabShot)로 보낸다. 받은 쪽은 바로 지운다.
 *   복사했으면 영상이 있는 탭에 알려 영상 구석에 알림을 띄운다.
 *   - blob URL (받는 탭에 fetchBlob이 있을 때. Chrome): 영상 탭이 PNG의 blob URL만 싣고, 받는 탭이 GM_xmlhttpRequest로 읽는다
 *     (Chrome Tampermonkey는 확장 쪽에서 읽어 출처가 달라도 받는다). PNG는 압축 없이 만들고(페이지가 바빠도 늦지 않게)
 *     4K(33MB)도 0.4초 안팎에 받는다. 받으면 shotGot으로 알려 영상 탭이 URL을 거둔다. BLOB_WAIT_MS 안에 못 읽으면 shotData로
 *     base64를 다시 달라고 한다 (영상 탭은 거둘 때까지 PNG를 들고 있다)
 *   - base64 (Firefox): Firefox는 확장도 다른 출처의 blob URL을 읽을 수 없어 PNG를 base64로 싣는다 (4K 1.5~2초)
 * - 목록을 여러 탭이 읽고 고쳐 쓰므로 동시에 쓰면 한쪽이 빠질 수 있다. 다음 박동에 다시 올라오고,
 *   STALE_MS 넘게 새로 쓰지 않은 탭(닫혔거나 멈춤)은 없는 것으로 본다.
 * - GM 저장소는 페이지가 읽거나 쓸 수 없으므로 페이지가 명령을 흉내 내거나 이미지를 엿볼 수 없다.
 */
import { shotPlace } from '../output/file-name.js';
const HEARTBEAT_MS = 2000;
const STALE_MS = 6000;
const POLL_MS = 150;
const SHOT_WAIT_MS = 5000; // 스크린샷: 다른 탭의 이미지를 기다리는 시간
const SHOT_KEEP_MS = 30_000; // 보낸 스크린샷의 복사 알림을 기다리는 시간
const BLOB_WAIT_MS = 2500; // 받는 탭: blob URL 읽기를 기다리는 시간. 넘으면 base64로 다시 받는다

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
 *           onShot: (opts: { compressed: boolean }) => ({ png: Promise<{ buffer: ArrayBuffer, width: number, height: number }>, copied: () => void } | null),
 *           fetchBlob?: (url: string) => Promise<ArrayBuffer> }} deps
 *   load/store/listen: 탭 목록 { [tabId]: { at, save, shot, host } }
 *   sendShot/listenShot: 스크린샷 이미지 통로 (GM 저장소 한 칸, 받으면 null로 지움)
 *   isRecording: 이 탭(최상위나 그 iframe)이 녹화 중인지
 *   hover: 마우스가 이 탭의 녹화 중인 영상(save)·녹화 대상 영상(shot) 위인지 (최상위나 iframe)
 *   onSave: 다른 탭에서 녹화 저장·편집 창 단축키를 눌렀다 ({ edit }: 편집 창)
 *   onShot: 다른 탭에서 스크린샷 단축키를 눌렀다. 마우스 아래 영상의 PNG와 복사됐을 때 부를 함수. 영상이 없으면 null.
 *     compressed: base64로 보낼 때 압축한 PNG, blob URL로 보낼 때는 압축 없는 PNG
 *   onBurst: 다른 탭에서 파일 저장 키를 길게 눌렀다 ({ action: 'start' | 'stop', n })
 *   fetchBlob: 다른 탭이 만든 blob URL 읽기 (GM_xmlhttpRequest). 없으면 스크린샷을 base64로 받는다
 * @returns {{ hasOther: (kind: 'save' | 'shot') => boolean, saveOther: (opts?: { edit?: boolean }) => string | null,
 *             shotOther: (opts?: { compressed?: boolean }) => (Promise<{ buffer: ArrayBuffer, width: number, height: number }> & { tab: string, n: string }) | null,
 *             shotCopied: (pending: { tab: string, n: string }) => void,
 *             burstOther: () => { stop: () => void, host: string } | null }}
 *   burstOther: 마우스 아래 다른 탭 영상의 연사를 시작한다 (찍기·고르는 창은 그 탭). stop: 키를 뗐을 때. 그런 탭이 없으면 null
 *   saveOther: 다른 탭에 저장(edit이면 편집 창) 명령을 보내고 그 탭의 호스트를 돌려준다. 그런 탭이 없으면 null
 *   shotOther: 다른 탭에 스크린샷을 요청한다. 그런 탭이 없으면 null. compressed: 압축한 PNG (파일로 저장할 때)
 */
export function createTabLink({ load, store, listen, sendCommand, listenCommand, sendShot, listenShot, isRecording, hover, onSave, onShot, onBurst = () => {}, fetchBlob }) {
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
      console.log('[AfterClip]', `다른 탭의 ${m.edit === true ? '편집 창' : '저장'} 단축키`);
      onSave({ edit: m.edit === true });
    } else if (m.kind === 'shot' && typeof m.n === 'string' && typeof m.from === 'string') {
      console.log('[AfterClip]', '다른 탭의 스크린샷 단축키');
      answerShot(m.from, m.n, m.blob === true, m.compressed === true);
    } else if (m.kind === 'shotData' && typeof m.n === 'string') {
      // 받는 탭이 blob URL을 읽지 못했다 → 들고 있던 PNG를 base64로 보낸다
      const h = held.get(m.n);
      if (!h) return sendShot({ to: m.from, n: m.n, error: '이미지를 이미 거둠' });
      release(m.n);
      toBase64(h.buffer)
        .then((data) => sendShot({ to: h.to, n: m.n, width: h.width, height: h.height, ...h.place, data }))
        .catch((e) => sendShot({ to: h.to, n: m.n, error: e.message }));
    } else if (m.kind === 'shotGot' && typeof m.n === 'string') {
      release(m.n);
    } else if (m.kind === 'burst' && typeof m.n === 'string' && typeof m.from === 'string') {
      const action = m.action === 'stop' ? 'stop' : 'start';
      if (action === 'start') console.log('[AfterClip]', '다른 탭의 연사 (파일 저장 키 길게 누르기)');
      onBurst({ action, n: m.n });
    } else if (m.kind === 'shotCopied' && typeof m.n === 'string') {
      sent.get(m.n)?.();
      sent.delete(m.n);
    }
  });

  // blob URL로 보낸 스크린샷 n → { to, buffer, width, height, place, url, timer }. place: 파일 이름에 쓸 영상 시각·호스트·제목. 받는 탭이 받았다고 하거나(shotGot)
  // base64로 다시 달라고 하거나(shotData) 기다리는 시간이 지나면 URL을 거두고 PNG를 놓는다
  const held = new Map();
  function release(n) {
    const h = held.get(n);
    if (!h) return;
    held.delete(n);
    clearTimeout(h.timer);
    URL.revokeObjectURL(h.url);
  }

  /** compressed: 받는 탭이 파일로 저장할 이미지라 blob URL로 보내도 압축한다 */
  async function answerShot(to, n, blob, compressed) {
    const r = onShot({ compressed: compressed || !blob });
    if (!r) return sendShot({ to, n, error: '영상이 없음' });
    try {
      const { buffer, width, height, pos, host, title } = await r.png;
      // 제목은 영상이 있는 문서의 것 (이 탭의 iframe 영상이면 iframe이 보낸 제목, 없으면 이 탭 제목)
      const place = { pos, host, title: title || document.title };
      sent.set(n, r.copied);
      setTimeout(() => sent.delete(n), SHOT_KEEP_MS);
      if (blob) {
        const url = URL.createObjectURL(new Blob([buffer], { type: 'image/png' }));
        held.set(n, { to, buffer, width, height, place, url, timer: setTimeout(() => release(n), SHOT_WAIT_MS * 2) });
        sendShot({ to, from: tabId, n, width, height, ...place, url });
      } else {
        sendShot({ to, n, width, height, ...place, data: await toBase64(buffer) });
      }
    } catch (e) {
      sendShot({ to, n, error: e.message });
    }
  }

  // 요청한 스크린샷 n → { resolve, reject, timer }
  const waiting = new Map();
  const settle = (n, fn) => {
    const w = waiting.get(n);
    if (!w) return;
    waiting.delete(n);
    clearTimeout(w.timer);
    fn(w);
  };
  listenShot((m) => {
    if (m?.to !== tabId || typeof m.n !== 'string') return;
    sendShot(null); // 받았으면 바로 지운다
    if (!waiting.has(m.n)) return;
    const size = { width: Number(m.width) || 0, height: Number(m.height) || 0, ...shotPlace(m) };
    // blob URL: 이 탭에서 읽는다. blob: 주소만 받는다 (GM_xmlhttpRequest로 다른 주소를 읽게 하지 않게)
    if (typeof m.url === 'string' && m.url.startsWith('blob:') && fetchBlob && typeof m.from === 'string') {
      const { n, from } = m;
      const t0 = performance.now();
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        console.warn('[AfterClip]', `다른 탭의 스크린샷 blob을 ${BLOB_WAIT_MS}ms 안에 읽지 못함 → base64로 다시 받음`);
        sendCommand({ to: from, from: tabId, kind: 'shotData', n });
      }, BLOB_WAIT_MS);
      fetchBlob(m.url).then(
        (buffer) => {
          clearTimeout(timer);
          if (late) return;
          sendCommand({ to: from, kind: 'shotGot', n });
          console.log('[AfterClip]', `다른 탭의 스크린샷을 blob URL로 받음 (${(buffer.byteLength / 1048576).toFixed(1)}MB, ${Math.round(performance.now() - t0)}ms)`);
          settle(n, (w) => w.resolve({ buffer, ...size }));
        },
        (e) => {
          clearTimeout(timer);
          if (late) return;
          console.warn('[AfterClip]', '다른 탭의 스크린샷 blob을 읽지 못함 → base64로 다시 받음', e.message);
          sendCommand({ to: from, from: tabId, kind: 'shotData', n });
        },
      );
      return;
    }
    if (typeof m.data !== 'string') return settle(m.n, (w) => w.reject(new Error(String(m.error ?? '이미지를 받지 못함'))));
    settle(m.n, (w) => {
      try {
        w.resolve({ buffer: fromBase64(m.data), ...size });
      } catch (e) {
        w.reject(e);
      }
    });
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
    saveOther({ edit = false } = {}) {
      const t = other('save');
      if (!t) return null;
      sendCommand({ to: t.id, kind: 'save', edit, n: randomId() });
      return String(t.host ?? '');
    },
    shotOther({ compressed = false } = {}) {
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
      sendCommand({ to: t.id, from: tabId, kind: 'shot', n, blob: !!fetchBlob, compressed });
      return Object.assign(result, { tab: t.id, n });
    },
    shotCopied({ tab, n }) {
      sendCommand({ to: tab, kind: 'shotCopied', n });
    },
    burstOther() {
      const t = other('shot');
      if (!t) return null;
      const n = randomId();
      console.log('[AfterClip]', `다른 탭(${t.host})에 연사를 요청함`);
      sendCommand({ to: t.id, from: tabId, kind: 'burst', action: 'start', n });
      return {
        host: String(t.host ?? ''),
        stop: () => sendCommand({ to: t.id, from: tabId, kind: 'burst', action: 'stop', n }),
      };
    },
  };
}
