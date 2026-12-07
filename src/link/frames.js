/**
 * iframe 속 영상 지원: 프레임마다 스크립트가 따로 돌며 자기 영상을 녹화하고, 최상위 프레임이 이를 묶는다.
 *
 * - 녹화, 영상 위 버튼, 설정 창, 그 프레임에 초점이 있을 때의 단축키는 각 프레임이 스스로 처리한다.
 * - 설정 창은 iframe에서 열어도 최상위에 띄운다. 단 그 iframe(이나 그 안)이 전체 화면이면 최상위 창은 보이지 않거나
 *   눌리지 않으므로 그 iframe에 띄운다 (최상위가 전체 화면인 iframe을 찾아 settingsLocal 명령을 보냄).
 *   그 iframe의 전체 화면이 풀리면 최상위가 fullscreenExit로 알리고, iframe은 입력 중이던 값째 창을 최상위로 옮긴다.
 *   iframe 문서는 바깥의 <iframe> 요소 자체가 전체 화면일 때 fullscreenchange를 받지 못하고, 받더라도 최상위가 아직
 *   전체 화면으로 알고 있을 수 있으므로 최상위의 fullscreenchange를 기준으로 한다.
 * - 저장 단축키는 마우스가 녹화 대상 영상 위에 있을 때만 쓴다. 최상위에 초점이 있고 마우스가
 *   녹화 중인 iframe 영상 위에 있으면 그 iframe에 넘긴다 (iframe이 마우스가 영상 위에 있는지를 바로 알린다).
 * - 스크린샷 단축키도 같은 경우에 iframe의 이미지를 받아 최상위가 클립보드에 넣는다. 키를 받은 최상위에만
 *   초점과 사용자 활성화가 있어 iframe은 클립보드에 쓰지 못한다 (이미지는 포트로, 요청 번호는 bus로).
 * - iframe 영상 위 스크린샷 버튼(이나 iframe에 초점이 있을 때의 단축키)도, iframe이 권한 정책에 막혀
 *   클립보드에 쓸 수 없으면(<iframe allow="clipboard-write"> 없음, Chrome) 이미지를 보내 최상위가 대신 쓴다.
 *   iframe의 사용자 활성화는 최상위에도 주어지고, iframe에 초점이 있으면 최상위도 초점이 있는 것으로 본다.
 * - 편집 창도 iframe에서 열면 최상위에 띄운다 (작은 iframe 대신 큰 창, 초점이 있는 최상위에서 키 입력).
 *   iframe이 잡은 녹화(패킷)를 Blob 하나에 복사해 포트로 보내고, 최상위는 그것을 읽어 미리보기와 구간 저장
 *   (MP4로 묶어 내려받기)을 한다. iframe은 보낸 뒤 잡아 둔 녹화를 놓고, 저장했다는 알림(저장 정보)만 받는다.
 *   최상위에서 iframe이 전체 화면이면 최상위 창은 보이지 않으므로 iframe이 스스로 띄운다.
 *   복사본이라 편집 창이 떠 있는 동안 최상위가 녹화 버퍼만큼 메모리를 더 쓴다 (iframe 녹화 버퍼는 계속 쓰이므로 넘길 수 없음).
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
import { EncodedPacket } from 'mediabunny';
import { fullscreenTarget } from '../ui/layer.js';
import { packSnapshot } from '../mux/pack.js';
import { sliceSnapshot } from '../record/ring-buffer.js';
import { shotPlace } from '../output/file-name.js';

const KEY = '__afterclip';
const STATUS_MS = 1000;
const STALE_MS = 3500; // 이보다 오래 보고가 없는 iframe은 없는 것으로 본다
const HELLO_MS = 1500;
const HELLO_TRIES = 20;
const FILE_WAIT_MS = 30_000; // 포트와 bus 중 한쪽만 도착한 파일을 기다리는 시간
const SHOT_WAIT_MS = 5000; // 스크린샷 단축키: iframe의 이미지를 기다리는 시간
const CONNECT_WAIT_MS = 1500; // 설정 창 요청 때 최상위와 연결되기를 기다리는 시간 (넘으면 이 프레임에 띄움)
const EDIT_REPLY_MS = 1500; // 편집 창: 최상위가 띄울 수 있는지 답하기를 기다리는 시간 (넘으면 이 프레임에 띄움)
const CLIP_WAIT_MS = 30_000; // 편집 창: 띄우겠다고 답한 뒤 녹화 데이터를 기다리는 시간

/** 보낼 파일(Blob 또는 ArrayBuffer)의 크기 */
const fileBytes = (d) => (d instanceof Blob ? d.size : d.byteLength);

const randomId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** 디코더 설정을 프레임 사이로 보낼 수 있는 평범한 객체로 (description은 복사, colorSpace는 값만) */
function plainConfig(c) {
  if (!c) return null;
  const out = { ...c };
  if (c.description) {
    const d = c.description;
    out.description = (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d)).slice().buffer;
  } else delete out.description;
  if (c.colorSpace) {
    const { primaries, transfer, matrix, fullRange } = c.colorSpace;
    out.colorSpace = { primaries, transfer, matrix, fullRange };
  } else delete out.colorSpace;
  return out;
}

/**
 * (iframe) 편집 창용 녹화(Clip)를 최상위로 보낼 형태로: 패킷 바이트는 Blob 하나로 묶고 시각 등은 배열로.
 * 녹화 버퍼의 패킷은 녹화가 이어지는 동안 계속 쓰이므로 넘길(transfer) 수 없어 복사한다.
 * ArrayBuffer로 보내면 다른 프로세스의 최상위가 받을 때 메인 스레드에서 통째로 복사해 페이지가 멈춘다
 * (Chrome 5분·1080p 487MB: 보내기 0.37초, 최상위 0.57초 멈춤). Blob은 최상위가 비동기로 읽는다.
 */
function packClip(clip) {
  let offset = 0;
  const list = (ps) => ps.map((p) => {
    const entry = [offset, p.data.byteLength, p.type === 'key' ? 1 : 0, p.timestamp, p.duration, p.sequenceNumber];
    offset += p.data.byteLength;
    return entry;
  });
  const meta = {
    video: list(clip.video),
    audio: list(clip.audio),
    start: clip.start,
    end: clip.end,
    duration: clip.duration,
    width: clip.width,
    height: clip.height,
    decoderConfig: plainConfig(clip.decoderConfig),
    audioConfig: plainConfig(clip.audioConfig),
    audioWaitMs: clip.audioWaitMs,
    // 최상위가 MP4로 묶을 때 쓴다 (packSnapshot). status는 세션 진단 값이라 보낼 수 있는 값만 남긴다
    audioCodec: clip.audioCodec ?? null,
    audioState: clip.audioState ?? { issue: null, silent: false },
    status: JSON.parse(JSON.stringify(clip.status ?? {})),
    title: document.title, // 파일 이름의 제목: 영상이 있는 문서(이 iframe)의 제목
  };
  const blob = new Blob([...clip.video, ...clip.audio].map((p) => p.data));
  return { meta, blob };
}

/** (최상위) packClip으로 받은 것(blob은 arrayBuffer로 읽어서)을 편집 창이 쓰는 Clip 모양으로 (export·saved·release는 부르는 쪽이 붙인다) */
function unpackClip(meta, buffer) {
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const list = (entries) => entries.map(([offset, length, key, timestamp, duration, seq]) =>
    new EncodedPacket(new Uint8Array(buffer, offset, length), key ? 'key' : 'delta', num(timestamp), num(duration), Number.isInteger(seq) ? seq : -1));
  const video = list(meta.video);
  if (!video.length || video[0].type !== 'key') throw new Error('받은 녹화가 키프레임으로 시작하지 않음');
  return {
    video,
    audio: list(meta.audio ?? []),
    start: num(meta.start),
    end: num(meta.end),
    duration: num(meta.duration),
    width: num(meta.width),
    height: num(meta.height),
    decoderConfig: meta.decoderConfig,
    audioConfig: meta.audioConfig ?? null,
    audioWaitMs: num(meta.audioWaitMs),
    audioCodec: typeof meta.audioCodec === 'string' ? meta.audioCodec : null,
    audioState: {
      issue: typeof meta.audioState?.issue === 'string' ? meta.audioState.issue : null,
      silent: meta.audioState?.silent === true,
    },
    status: meta.status && typeof meta.status === 'object' ? meta.status : {},
    title: typeof meta.title === 'string' ? meta.title.slice(0, 500) : '',
  };
}

/** 파일 이름 보정: 경로 문자를 지우고 확장자는 .mp4(녹화)나 .png·.jpg·.webp(스크린샷)·.zip(연사)만 둔다 */
function safeFileName(name) {
  const raw = String(name ?? '');
  const ext = /\.(png|jpg|webp|zip)$/i.exec(raw)?.[1].toLowerCase() ?? 'mp4';
  const base = raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\.(mp4|png|jpg|webp|zip)$/i, '').trim().slice(0, 120);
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
 * @param {{ bus: Bus, download: (data: Blob | ArrayBuffer, name: string) => void, onSettings?: (draft?: object) => void, onConnect?: () => void,
 *           canEdit?: () => 'ok' | 'local' | 'busy', onEdit?: (clip: object) => void,
 *           canBurst?: (count: number) => 'ok' | 'local' | 'busy', onBurstShot?: (m: { i: number, shot: object | null, error?: string, title: string, host: string }) => void }} deps
 *   canBurst/onBurstShot: 연사 고르는 창 (canEdit와 같은 방식으로 묻고, 사진은 한 장씩 순서대로 받는다). shot은 압축한 이미지(blob)와 줄인 미리보기(ImageBitmap), 못 보낸 장은 null
 *   onSettings: iframe이 설정 창을 띄워 달라고 할 때 (draft: iframe 창에 입력 중이던 값)
 *   onConnect: 처음으로 iframe이 연결을 청할 때 (지원 사이트가 아닌 최상위는 이때 버전을 로그에 남긴다)
 *   canEdit: iframe이 편집 창을 띄워 달라고 할 때 띄울 수 있는지. 'local': iframe이 스스로 띄움 (iframe이 전체 화면 등),
 *     'busy': 이미 편집 창이 떠 있음 (그 창에 초점을 주고, iframe은 아무것도 하지 않음). 없으면 'local'
 *   onEdit: 녹화를 받았을 때. clip은 Clip 모양이고 export(from, to)는 받은 녹화로 MP4를 묶어 돌려준다 (내려받기는 onEdit 쪽, 사이트는 clip.host).
 *     저장 결과를 알린 뒤 clip.saved({ info, snapshot, mp4 })로 iframe에 알린다. 창을 닫으면 clip.release()
 * @returns {{ delegate: (kind: string) => boolean, delegateHovered: (kind: string) => boolean, frames: () => object[],
 *             settingsIn: (iframe: HTMLIFrameElement, draft?: object) => boolean, hovered: () => boolean,
 *             shotHovered: (opts?: { compressed?: boolean }) => (Promise<{ buffer: ArrayBuffer, width: number, height: number, pos: number | null, host: string, title: string }> & { frameId: string }) | null,
 *             shotCopied: (frameId: string) => boolean }}
 *   delegateHovered/hovered: 마우스가 영상 위에 있는 iframe만 본다 ('save'는 녹화 중인 iframe만)
 *   settingsIn: 그 iframe의 스크립트에 설정 창을 띄우라고 한다. 연결된 적 없는 iframe이면 false
 */
export function createTopBridge({ bus, download, onSettings, onConnect, canEdit, onEdit, canBurst, onBurstShot }) {
  let connected = false;
  const tabId = randomId();
  const frames = new Map(); // frameId → { brief, area, host, hover, at }  hover: 마우스가 그 iframe의 녹화 대상 영상 위
  const windows = new Map(); // frameId → 그 iframe의 window (전체 화면 iframe을 찾을 때)
  // 파일 번호 n → { name?(bus), data?(포트: MP4는 Blob, PNG는 ArrayBuffer), timer }. 둘 다 모이면 저장한다
  const files = new Map();

  function takeFile(n, part) {
    if (typeof n !== 'string') return;
    const f = files.get(n) ?? { timer: setTimeout(() => files.delete(n), FILE_WAIT_MS) };
    Object.assign(f, part);
    files.set(n, f);
    if (f.name === undefined || !f.data) return;
    clearTimeout(f.timer);
    files.delete(n);
    console.log('[AfterClip]', `iframe이 보낸 파일 저장: ${f.name} (${(fileBytes(f.data) / 1048576).toFixed(1)}MB)`);
    download(f.data, f.name);
  }

  // 스크린샷 요청 번호 n → { resolve, reject, timer }. n은 bus로만 보내므로 그 iframe 스크립트만 답할 수 있다
  const shots = new Map();
  function takeShot(fm) {
    const s = typeof fm.n === 'string' && shots.get(fm.n);
    if (!s) return;
    shots.delete(fm.n);
    clearTimeout(s.timer);
    if (fm.buffer instanceof ArrayBuffer) s.resolve({ buffer: fm.buffer, width: Number(fm.width) || 0, height: Number(fm.height) || 0, ...shotPlace(fm) });
    else s.reject(new Error(String(fm.error ?? '이미지를 받지 못함')));
  }

  // iframe이 클립보드에 넣어 달라는 스크린샷: 요청 번호 n → { timer, data?(포트), ok/fail?(bus 요청) }.
  // n은 bus로 오므로 그 iframe 스크립트만 요청할 수 있다. 포트와 bus 중 어느 쪽이 먼저 와도 된다
  const copies = new Map();
  function copyEntry(n) {
    let c = copies.get(n);
    if (!c) {
      c = {
        timer: setTimeout(() => {
          copies.delete(n);
          c.fail?.(new Error('iframe에서 이미지를 받지 못함'));
        }, SHOT_WAIT_MS),
      };
      copies.set(n, c);
    }
    return c;
  }
  function settleCopy(n, c) {
    if (!c.ok || !c.data) return;
    clearTimeout(c.timer);
    copies.delete(n);
    if (c.data.buffer instanceof ArrayBuffer) c.ok(new Blob([c.data.buffer], { type: 'image/png' }));
    else c.fail(new Error(String(c.data.error ?? '이미지를 받지 못함')));
  }
  /** (포트) iframe이 보낸 이미지 */
  function takeCopyImage(fm) {
    if (typeof fm.n !== 'string') return;
    const c = copyEntry(fm.n);
    c.data = fm;
    settleCopy(fm.n, c);
  }
  /** (bus) iframe의 클립보드 요청: 바로 쓰기를 시작하고 이미지는 포트로 받아 채운다. 결과는 bus로 알린다 */
  function startCopy(m) {
    if (typeof m.n !== 'string' || typeof m.frameId !== 'string') return;
    const c = copyEntry(m.n);
    if (c.ok) return;
    const image = new Promise((resolve, reject) => {
      c.ok = resolve;
      c.fail = reject;
    });
    image.catch(() => {}); // 쓰기가 먼저 실패하면 아무도 기다리지 않는다
    settleCopy(m.n, c);
    const host = frames.get(m.frameId)?.host ?? '';
    const reply = (ok, error) => bus.send({ tabId, frameId: m.frameId, kind: 'copyDone', n: m.n, ok, error });
    (async () => {
      if (!navigator.clipboard?.write || typeof ClipboardItem !== 'function') throw new Error('이 브라우저는 이미지 복사를 지원하지 않음');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
    })().then(
      () => {
        console.log('[AfterClip]', `iframe(${host})의 스크린샷을 클립보드에 넣음`);
        reply(true);
      },
      (e) => {
        console.warn('[AfterClip]', `iframe(${host})의 스크린샷을 클립보드에 넣지 못함`, e);
        reply(false, `${e.name}: ${e.message}`);
      },
    );
  }

  // 편집 창: 띄우겠다고 답한 요청 번호 n → { frameId, timer }. 녹화 데이터는 포트로, n은 bus로만 오가므로
  // 그 iframe 스크립트만 데이터를 보낼 수 있다
  const edits = new Map();

  function askEdit(m) {
    if (typeof m.n !== 'string' || typeof m.frameId !== 'string') return;
    let answer = 'local';
    try {
      answer = canEdit?.() ?? 'local';
    } catch (e) {
      console.warn('[AfterClip]', '편집 창을 띄울 수 있는지 확인하지 못함', e);
    }
    if (answer === 'ok') edits.set(m.n, { frameId: m.frameId, timer: setTimeout(() => edits.delete(m.n), CLIP_WAIT_MS) });
    bus.send({ tabId, frameId: m.frameId, kind: 'editReply', n: m.n, answer });
  }

  // 연사 고르는 창: 띄우겠다고 답한 요청 번호 n → { frameId, timer } (편집 창과 같은 방식)
  const burstAsks = new Map();
  function askBurst(m) {
    if (typeof m.n !== 'string' || typeof m.frameId !== 'string') return;
    let answer = 'local';
    try {
      answer = canBurst?.(Number(m.count) || 0) ?? 'local';
    } catch (e) {
      console.warn('[AfterClip]', '연사 고르는 창을 띄울 수 있는지 확인하지 못함', e);
    }
    if (answer === 'ok') {
      const n = m.n;
      // blobs: 장 i → 원본을 받으면 풀 Promise (미리보기가 먼저 오고 원본은 압축이 끝나는 대로 따로 온다)
      const b = { frameId: m.frameId, count: Math.max(1, Number(m.count) || 1), blobs: new Map(), got: 0 };
      b.timer = setTimeout(() => endBurst(n, '원본을 기다리는 시간이 지남'), CLIP_WAIT_MS);
      burstAsks.set(n, b);
    }
    bus.send({ tabId, frameId: m.frameId, kind: 'burstReply', n: m.n, answer });
  }
  /** 요청 번호 정리: 아직 원본이 오지 않은 장은 실패로 둔다 (저장·복사가 그 오류로 끝남) */
  function endBurst(n, reason) {
    const b = burstAsks.get(n);
    if (!b) return;
    burstAsks.delete(n);
    clearTimeout(b.timer);
    for (const d of b.blobs.values()) d.reject(new Error(reason));
  }
  /** 장 i의 원본 Promise (미리보기·원본 중 먼저 온 쪽이 만든다) */
  function blobOf(b, i) {
    let d = b.blobs.get(i);
    if (!d) {
      d = {};
      d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
      d.promise.catch(() => {}); // 쓰지 않은 장의 실패는 조용히
      b.blobs.set(i, d);
    }
    return d;
  }
  /** iframe이 보낸 연사 사진 한 장의 미리보기 (순서대로, 압축을 기다리지 않음). 원본은 takeBurstBlob으로 따로 온다 */
  function takeBurstShot(fm) {
    const b = typeof fm.n === 'string' && burstAsks.get(fm.n);
    const i = Number(fm.i);
    if (!b || !Number.isInteger(i) || i < 0 || i >= b.count) return;
    const s = fm.shot;
    const ok = s?.preview instanceof ImageBitmap;
    const shot = ok ? {
      blob: blobOf(b, i).promise,
      preview: s.preview,
      width: Number(s.width) || s.preview.width,
      height: Number(s.height) || s.preview.height,
      time: Number(s.time) || 0,
      pos: Number.isFinite(s.pos) ? s.pos : null,
      at: new Date(Number(s.at) || Date.now()),
    } : null;
    const host = frames.get(b.frameId)?.host ?? '';
    onBurstShot?.({ i, shot, error: ok ? undefined : String(fm.error ?? '잘못된 사진'), title: typeof fm.title === 'string' ? fm.title : '', host });
  }
  /** 장 i의 원본(압축한 이미지). 모든 장의 원본이 오면(실패 포함) 요청 번호를 지운다 */
  function takeBurstBlob(fm) {
    const b = typeof fm.n === 'string' && burstAsks.get(fm.n);
    const i = Number(fm.i);
    if (!b || !Number.isInteger(i) || i < 0 || i >= b.count) return;
    const d = blobOf(b, i);
    if (fm.blob instanceof Blob) d.resolve(fm.blob);
    else d.reject(new Error(String(fm.error ?? '원본을 받지 못함')));
    if (++b.got >= b.count) {
      burstAsks.delete(fm.n);
      clearTimeout(b.timer);
    }
  }

  async function takeClip(fm) {
    const e = typeof fm.n === 'string' && edits.get(fm.n);
    if (!e || !(fm.blob instanceof Blob)) return;
    edits.delete(fm.n);
    clearTimeout(e.timer);
    const n = fm.n;
    let clip;
    let buffer;
    const t0 = performance.now();
    try {
      buffer = await fm.blob.arrayBuffer();
      clip = unpackClip(fm.meta, buffer);
    } catch (err) {
      console.warn('[AfterClip]', 'iframe이 보낸 녹화를 읽지 못함', err);
      bus.send({ tabId, frameId: e.frameId, kind: 'editClose', n });
      return;
    }
    const host = frames.get(e.frameId)?.host ?? '';
    clip.host = host; // 파일 이름의 사이트 (제목은 clip.title, iframe 문서 제목)
    let released = false;
    const tracks = { video: clip.decoderConfig, audio: clip.audioConfig, audioCodec: clip.audioCodec };
    // 받은 녹화로 직접 묶는다 (ReplaySession.capture의 export와 같은 저장 정보, 세션 상태는 잡은 때의 값)
    clip.export = async (from, to, { dropAudio = false } = {}) => {
      const result = await packSnapshot(sliceSnapshot(clip, from, to), tracks, {
        extra: {
          requestedSec: +(to - from).toFixed(3),
          edited: { fromSec: +(from - clip.start).toFixed(3), toSec: +(to - clip.start).toFixed(3) },
          audioWaitMs: clip.audioWaitMs,
          frameHost: host,
        },
        audio: clip.audioState,
        status: () => clip.status,
        dropAudio,
      });
      return result;
    };
    // 저장 정보를 iframe에 알린다 (남겨 둔 버퍼 비우기, 로그). bus 값은 JSON으로 저장되므로 보낼 수 있는 값만
    clip.saved = (payload) => {
      try {
        bus.send({ tabId, frameId: e.frameId, kind: 'editSaved', n, saved: JSON.parse(JSON.stringify(payload)), at: randomId() });
      } catch (err) {
        console.warn('[AfterClip]', 'iframe에 저장을 알리지 못함', err);
      }
    };
    clip.release = () => {
      if (released) return;
      released = true;
      bus.send({ tabId, frameId: e.frameId, kind: 'editClose', n });
    };
    console.log('[AfterClip]', `iframe(${host})의 녹화를 받음: ${(buffer.byteLength / 1048576).toFixed(1)}MB (읽기 ${Math.round(performance.now() - t0)}ms)`);
    onEdit?.(clip);
  }

  bus.listen((m) => {
    if (m?.tabId !== tabId) return;
    if (m.kind === 'file') takeFile(m.n, { name: safeFileName(m.name) });
    else if (m.kind === 'settings') onSettings?.(m.draft);
    else if (m.kind === 'edit') askEdit(m);
    else if (m.kind === 'burstAsk') askBurst(m);
    else if (m.kind === 'copy') startCopy(m);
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
        if (fm?.type === 'file' && (fm.data instanceof Blob || fm.data instanceof ArrayBuffer)) takeFile(fm.n, { data: fm.data });
        else if (fm?.type === 'shot') takeShot(fm);
        else if (fm?.type === 'clip') takeClip(fm);
        else if (fm?.type === 'burstShot') takeBurstShot(fm);
        else if (fm?.type === 'burstBlob') takeBurstBlob(fm);
        else if (fm?.type === 'copy') takeCopyImage(fm);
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

  const frameIdOf = (iframe) => {
    for (const [frameId, win] of windows) if (win === iframe.contentWindow) return frameId;
    return null;
  };

  // 전체 화면이던 iframe. 풀리면 그 iframe에 알린다 (그 iframe에 띄운 설정 창을 최상위로 옮기게)
  let fullscreenFrame = null;
  document.addEventListener('fullscreenchange', () => {
    const fs = fullscreenTarget();
    if (fs instanceof HTMLIFrameElement) {
      fullscreenFrame = frameIdOf(fs);
      return;
    }
    if (!fs && fullscreenFrame) bus.send({ tabId, frameId: fullscreenFrame, kind: 'fullscreenExit', n: randomId() });
    fullscreenFrame = null;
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

  function send(kind, f, { edit = false } = {}) {
    if (!f) return false;
    console.log('[AfterClip]', `iframe(${f.host})에 ${kind}${edit ? '(편집 창)' : ''} 명령을 넘김`);
    bus.send({ tabId, frameId: f.frameId, kind, edit, title: document.title, n: randomId() });
    return true;
  }

  return {
    hovered: (kind = 'save') => !!pick({ hovered: true, recording: kind === 'save' }),
    delegate: (kind) => send(kind, pick()),
    /** 녹화 중인 iframe이 있는지 */
    recording: () => !!pick(),
    /** edit: 'save'를 편집 창으로 (편집 창 단축키) */
    delegateHovered: (kind, opts) => send(kind, pick({ hovered: true, recording: kind === 'save' }), opts),
    /**
     * 마우스 아래 iframe 영상의 연사를 시작한다 (파일 저장 키 길게 누르기). 찍기·고르는 창은 그 iframe. 그런 iframe이 없으면 null.
     * stop: 키를 뗐을 때 (놓쳐도 iframe은 3초에 멈춤)
     */
    burstHovered() {
      const f = pick({ hovered: true, recording: false });
      if (!f) return null;
      const n = randomId();
      console.log('[AfterClip]', `iframe(${f.host})에 연사를 넘김`);
      bus.send({ tabId, frameId: f.frameId, kind: 'burst', action: 'start', n });
      return { stop: () => bus.send({ tabId, frameId: f.frameId, kind: 'burst', action: 'stop', n }) };
    },
    /**
     * 마우스 아래 iframe 영상의 지금 화면 PNG를 받는다. 그런 iframe이 없으면 null.
     * 기본은 클립보드용 압축 없는 PNG, compressed면 압축한 PNG (다른 탭에 넘길 때)
     */
    shotHovered({ compressed = false } = {}) {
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
      console.log('[AfterClip]', `iframe(${f.host})에 스크린샷을 요청함`);
      bus.send({ tabId, frameId: f.frameId, kind: 'shot', n, compressed });
      return Object.assign(result, { frameId: f.frameId });
    },
    /** 그 iframe에 스크린샷을 클립보드에 넣었다고 알린다 (iframe이 자기 영상 구석에 알림을 띄움) */
    shotCopied(frameId) {
      if (!windows.has(frameId) && !frames.has(frameId)) return false;
      bus.send({ tabId, frameId, kind: 'shotCopied', n: randomId() });
      return true;
    },
    frames: () => [...frames.entries()].map(([frameId, f]) => ({ frameId, ...f })),
    settingsIn(iframe, draft) {
      const frameId = frameIdOf(iframe);
      if (!frameId) return false;
      fullscreenFrame = frameId; // 창을 띄운 뒤에 전체 화면이 풀리면 알리도록
      bus.send({ tabId, frameId, kind: 'settingsLocal', draft, n: randomId() });
      return true;
    },
  };
}

/**
 * iframe 쪽. 녹화 대상이 생기면 최상위에 상태를 보고하고, 자기에게 온 명령을 처리한다.
 * @param {{ bus: Bus, manager: import('../record/manager.js').ReplayManager,
 *           app: { save: (opts?: object) => Promise<void>, toggle: () => void, showSettings: (opts?: object) => void,
 *                  settingsFullscreenExit: () => void,
 *                  capturePng: (opts?: { compressed?: boolean }) => Promise<{ buffer: ArrayBuffer, width: number, height: number, pos: number | null, host: string, title: string }>, shotCopied: () => void,
 *                  pointerOnTarget: () => boolean, onPointerTargetChange: (fn: (on: boolean) => void) => void } }} deps
 * @returns {{ sendFile: (data: Blob | ArrayBuffer, name: string) => boolean, requestSettings: (draft?: object) => Promise<boolean>,
 *             requestEditor: (clip: object, onSaved: (saved: { info: object, snapshot: object | null, mp4?: object }) => void) => Promise<boolean>,
 *             copyViaTop: (blob: Blob | Promise<Blob>) => Promise<void> | null }}
 *   copyViaTop: 최상위에 스크린샷을 클립보드에 넣어 달라고 한다. 연결되지 않았으면 null
 *   sendFile: 최상위에 저장을 맡긴다. 최상위와 아직 연결되지 않았으면 false (직접 저장해야 함)
 *   requestSettings: 최상위에 설정 창을 띄워 달라고 한다 (draft: 입력 중이던 값). 연결 중이면 잠깐 기다린다. 연결되지 않으면 false (직접 띄워야 함)
 *   requestEditor: 최상위에 편집 창을 띄워 달라고 하고 녹화의 사본을 보낸다. 구간 저장은 최상위가 하고, 저장하면 onSaved로 알린다.
 *     최상위가 맡았으면(이미 떠 있는 창에 초점을 준 경우 포함) true, 아니면 false (이 프레임에 띄워야 함).
 *     true면 부르는 쪽은 clip을 놓아야 한다 (녹화 패킷 메모리가 풀리게)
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
  const editReplies = new Map(); // 편집 창 요청 번호 n → 최상위의 답을 받을 함수
  let editing = null; // 최상위에 띄운 편집 창의 { n, onSaved } (잡아 둔 녹화는 들고 있지 않는다)
  const copyReplies = new Map(); // 클립보드 요청 번호 n → 최상위의 결과를 받을 함수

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
    if (m.kind === 'save') app.save({ title: typeof m.title === 'string' ? m.title : undefined, edit: m.edit === true });
    else if (m.kind === 'toggle') app.toggle();
    else if (m.kind === 'burst' && typeof m.n === 'string') app.remoteBurst({ action: m.action === 'stop' ? 'stop' : 'start', n: m.n });
    else if (m.kind === 'settingsLocal') app.showSettings({ local: true, draft: m.draft });
    else if (m.kind === 'fullscreenExit') app.settingsFullscreenExit();
    else if (m.kind === 'shot' && typeof m.n === 'string') sendShot(m.n, m.compressed === true);
    else if (m.kind === 'shotCopied') app.shotCopied();
    else if (m.kind === 'editReply' || m.kind === 'burstReply') editReplies.get(m.n)?.(m.answer);
    else if (m.kind === 'editSaved' && editing?.n === m.n) savedByTop(m.saved);
    else if (m.kind === 'editClose' && editing?.n === m.n) editing = null;
    else if (m.kind === 'copyDone') copyReplies.get(m.n)?.(m);
  });

  /** 최상위 편집 창이 받은 사본으로 구간을 저장했다 */
  function savedByTop(saved) {
    if (!saved || typeof saved !== 'object' || !saved.info) return;
    try {
      editing.onSaved({ info: saved.info, snapshot: saved.snapshot ?? null, mp4: saved.mp4 });
    } catch (e) {
      console.error('[AfterClip]', '최상위 편집 창의 저장 알림을 처리하지 못함', e);
    }
  }

  /** 최상위가 클립보드에 넣을 스크린샷을 포트로 보낸다 (실패하면 알릴 문구를 보낸다) */
  async function sendShot(n, compressed) {
    if (!port) return;
    try {
      const { buffer, width, height, pos, host, title } = await app.capturePng({ compressed });
      port.postMessage({ type: 'shot', n, buffer, width, height, pos, host, title }, [buffer]);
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

  /** 최상위와 연결됐는지. 연결 중이면 잠깐 기다린다 (묻기를 그만둔 뒤라면 다시 묻는다: 최상위 스크립트가 늦게 뜬 경우) */
  async function connected() {
    if (tabId) return true;
    startHello();
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, CONNECT_WAIT_MS);
      waiters.add(done);
    });
    return !!tabId;
  }
  // 마우스가 영상 위로 오가면 바로 알린다 (최상위의 단축키가 1초 늦게 반응하지 않게)
  app.onPointerTargetChange(report);

  return {
    sendFile(data, name) {
      if (!tabId || !port) return false;
      const n = randomId();
      // MP4는 Blob이라 보내도 데이터가 복사되지 않는다 (5분 녹화본, 최대 약 500MB도 메모리를 두 배로 쓰지 않음).
      // PNG(ArrayBuffer)는 배포 빌드에서 넘겨준다(transfer). 디버그 빌드는 복사한다 (이 프레임에서 다시 읽을 수 있게)
      const transfer = data instanceof ArrayBuffer && !__DEBUG_BUILD__ ? [data] : [];
      port.postMessage({ type: 'file', n, data }, transfer);
      bus.send({ tabId, kind: 'file', n, name });
      return true;
    },
    /**
     * 최상위에 스크린샷을 클립보드에 넣어 달라고 한다 (이 iframe이 권한 정책에 막혔을 때).
     * 요청은 사용자 동작 처리 안에서 바로 보내고, 이미지는 만들어지는 대로 포트로 보낸다.
     * @param {Blob | Promise<Blob>} blob
     * @returns {Promise<void> | null} 넣었으면 끝나고 못 넣었으면 던진다. 최상위와 연결되지 않았으면 null
     */
    copyViaTop(blob) {
      if (!tabId || !port) return null;
      const n = randomId();
      const done = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          copyReplies.delete(n);
          reject(new Error('최상위 페이지가 답하지 않음'));
        }, SHOT_WAIT_MS + 1000);
        copyReplies.set(n, (m) => {
          clearTimeout(timer);
          copyReplies.delete(n);
          if (m.ok === true) resolve();
          else reject(new Error(`최상위 페이지도 넣지 못함 - ${String(m.error ?? '')}`));
        });
      });
      bus.send({ tabId, frameId, kind: 'copy', n });
      const p = port;
      const sent = Promise.resolve(blob)
        .then((b) => b.arrayBuffer())
        .then(
          (buffer) => p.postMessage({ type: 'copy', n, buffer }, [buffer]),
          (e) => {
            p.postMessage({ type: 'copy', n, error: e.message });
            throw e;
          },
        );
      return Promise.all([sent, done]).then(() => {});
    },
    async requestEditor(clip, onSaved) {
      if (!(await connected())) return false;
      const n = randomId();
      const t0 = performance.now();
      const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), EDIT_REPLY_MS);
        editReplies.set(n, (a) => {
          clearTimeout(timer);
          resolve(a);
        });
        bus.send({ tabId, frameId, kind: 'edit', n });
      });
      editReplies.delete(n);
      if (answer === 'busy') return true;
      if (answer !== 'ok' || !port) return false;
      const t1 = performance.now();
      let packed;
      try {
        packed = packClip(clip);
      } catch (e) {
        console.warn('[AfterClip]', '녹화를 최상위로 보낼 수 없음 → 이 프레임에 편집 창을 띄움', e);
        return false;
      }
      editing = { n, onSaved };
      const t2 = performance.now();
      const mb = packed.blob.size / 1048576;
      port.postMessage({ type: 'clip', n, meta: packed.meta, blob: packed.blob });
      const ms = (t) => Math.round(t);
      console.log('[AfterClip]', `녹화를 최상위로 보냄: ${mb.toFixed(1)}MB (답 기다림 ${ms(t1 - t0)}ms, 복사 ${ms(t2 - t1)}ms, 보내기 ${ms(performance.now() - t2)}ms)`);
      return true;
    },
    /**
     * 최상위에 연사 고르는 창을 띄워 달라고 하고 찍은 사진을 보낸다 (저장·복사는 최상위). 최상위가 맡았으면 true
     * (이미 떠 있는 창에 초점을 준 경우 포함, 그때 사진은 버림), 아니면 false (이 프레임에 띄워야 함).
     * @param {{ blob: Promise<Blob>, preview: HTMLCanvasElement, width: number, height: number, time: number, pos: number | null, at: Date }[]} shots
     */
    async requestBurst(shots) {
      if (!(await connected())) return false;
      const n = randomId();
      const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), EDIT_REPLY_MS);
        editReplies.set(n, (a) => {
          clearTimeout(timer);
          resolve(a);
        });
        bus.send({ tabId, frameId, kind: 'burstAsk', n, count: shots.length });
      });
      editReplies.delete(n);
      if (answer === 'busy') return true;
      if (answer !== 'ok' || !port) return false;
      // 최상위는 빈 칸으로 창을 띄워 두었다. 미리보기(ImageBitmap, 넘겨줌)는 압축을 기다리지 않고 순서대로 바로 보내
      // 칸부터 채우고, 원본(압축한 Blob, 복사 없음)은 그 장의 압축이 끝나는 대로 따로 보낸다 (burstBlob)
      const p = port;
      const t0 = performance.now();
      let blobsLeft = shots.length;
      const blobDone = () => {
        if (--blobsLeft === 0) console.log('[AfterClip]', `연사 원본 ${shots.length}장을 최상위로 보냄 (${Math.round(performance.now() - t0)}ms)`);
      };
      (async () => {
        for (const [i, s] of shots.entries()) {
          try {
            const shot = { preview: await createImageBitmap(s.preview), width: s.width, height: s.height, time: s.time, pos: s.pos, at: +s.at };
            p.postMessage({ type: 'burstShot', n, i, shot, title: document.title }, [shot.preview]);
          } catch (e) {
            p.postMessage({ type: 'burstShot', n, i, error: e.message, title: document.title });
          }
          // 미리보기를 보낸 뒤에 붙여 같은 장은 미리보기가 늘 먼저 간다 (포트는 보낸 순서대로 전달)
          s.blob.then(
            (blob) => p.postMessage({ type: 'burstBlob', n, i, blob }),
            (e) => p.postMessage({ type: 'burstBlob', n, i, error: e.message }),
          ).finally(blobDone);
        }
        console.log('[AfterClip]', `연사 미리보기 ${shots.length}장을 최상위로 보냄 (${Math.round(performance.now() - t0)}ms)`);
      })();
      return true;
    },
    async requestSettings(draft) {
      if (!(await connected())) return false; // 최상위에 스크립트가 없음 (지원 사이트가 아닌 페이지에 박힌 iframe 등)
      // 같은 값이면 저장소 변경으로 알려지지 않으므로 매번 다른 번호를 붙인다
      bus.send({ tabId, kind: 'settings', draft, n: randomId() });
      return true;
    },
  };
}
