import { createLayer, el } from '../layer.js';
import { ClipPlayer } from './preview.js';
import { ClipAudio } from './preview-audio.js';
import { sliceSnapshot } from '../../record/ring-buffer.js';
import CSS from './editor.css?inline';

/**
 * 녹화 편집 창: 잡아 둔 녹화(ReplaySession.capture)를 미리 보고 저장할 구간을 고른다.
 * - 미리보기는 VideoDecoder로 캔버스에 그리고 (ui/preview.js), 재생하면 소리를 AudioDecoder로 풀어 낸다 (ui/preview-audio.js).
 *   소리를 디코딩할 수 없으면 소리 없이 재생한다.
 * - 구간 시작은 키프레임에 맞춘다 (MP4는 키프레임으로 시작해야 하고, 다시 인코딩하지 않는다). 끝은 프레임 단위.
 * - 창 안의 입력은 페이지로 전달하지 않는다 (layer.js isolate).
 * - 닫기(X 아이콘)는 제목 줄 오른쪽, 저장(💾 구간 저장)은 구간 줄 오른쪽 끝 소리 토글 옆에 있다.
 * - 구간 줄 오른쪽 토글("🎵 소리 포함" ↔ "🎞 영상만")을 켜면 소리 트랙 없이 저장한다 (창을 열 때마다 꺼진 채 시작).
 * - 미리보기 소리 버튼에 마우스를 올리면(키보드 초점도) 위로 볼륨 슬라이더가 뜬다. 버튼은 음소거, 휠은 볼륨.
 * 키: Space 재생/멈춤, ←/→ 한 프레임 (Shift: 1초), I 시작을 여기로, O 끝을 여기로, M 미리보기 소리 켜기/끄기,
 *     A 소리 빼고 저장 켜기/끄기, Enter 저장, Esc 닫기 (창 아래 안내는 탐색·편집 두 묶음)
 */
const MIN_LEN = 0.5; // 저장 구간 최소 길이(초)
const HANDLE_GRAB_PX = 10; // 손잡이를 잡는 거리
const WHEEL_STEP = 0.05; // 볼륨 버튼 위 휠 한 칸

/** 창 아래 키 안내. 토큰 '+'·'/'는 구분 기호, 나머지는 키 */
const KEY_GROUPS = [
  ['탐색', [[['Space'], '재생'], [['←', '/', '→'], '한 프레임'], [['Shift', '+', '←', '/', '→'], '1초'], [['M'], '미리보기 소리']]],
  ['편집', [[['I'], '시작'], [['O'], '끝'], [['A'], '소리 넣기/빼기'], [['Enter'], '저장']]],
];

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 16px 선 아이콘 (Trusted Types 때문에 innerHTML 없이 만든다) */
function lineIcon(paths) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** 시작으로 아이콘: 세로선(경계)으로 들어가는 화살표. flip이면 좌우를 뒤집어 끝으로 */
function edgeIcon(flip) {
  const svg = lineIcon(['M3 2.5v11', 'M13 8H6M8.5 5 5.5 8l3 3']);
  if (flip) svg.style.transform = 'scaleX(-1)';
  return svg;
}

// 💾(U+1F4BE) 뒤에 U+FE0F를 붙여 컬러 이모지로 그린다
const SAVE_ICON = '\u{1F4BE}️';

/** 키 안내 한 묶음: [라벨, 항목들] → 라벨 칸 + 항목 줄 */
function keyGroup([label, items]) {
  const row = el('div', { className: 'keyrow' }, ...items.map(([keys, text]) => el('span', { className: 'item' },
    el('span', { className: 'keys' }, ...keys.map((k) => (k === '+' || k === '/' ? el('span', { className: 'sep', textContent: k }) : el('kbd', { textContent: k })))),
    el('span', { textContent: text }))));
  return [el('span', { className: 'glabel', textContent: label }), row];
}

/** 초 → 'm:ss.s' */
export function formatTime(t, digits = 1) {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(digits).padStart(digits ? digits + 3 : 2, '0');
  return `${m}:${rest}`;
}

/** 'm:ss.s' 또는 초 → 초. 읽지 못하면 null */
export function parseTime(text) {
  const m = /^\s*(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)\s*$/.exec(text);
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

let open = null; // 열린 편집 창 (이 프레임에 하나만)
let previewMuted = false; // 미리보기 소리를 껐는지 (이 페이지에 있는 동안 기억)
let previewVolume = 1; // 미리보기 볼륨 0~1 (음소거와 따로, 이 페이지에 있는 동안 기억)

/** 이 프레임에 편집 창이 떠 있는지 */
export const isEditorOpen = () => !!open;

/** 열린 편집 창 (시험용 조작 포함). 없으면 null */
export const currentEditor = () => open;

/**
 * @param {{ clip: import('../../record/replay-session.js').Clip,
 *           onSave: (from: number, to: number, opts: { dropAudio: boolean }) => Promise<boolean>, onClose?: () => void }} opts
 *   onSave: 고른 구간(절대 시각, 초)을 저장한다 (dropAudio면 소리 트랙 없이). 저장했으면 true (창을 닫는다)
 * @returns {object} 편집 창 조작 (currentEditor()와 같음)
 */
export function openEditor({ clip, onSave, onClose }) {
  if (open) {
    open.focus();
    return open;
  }
  const layer = createLayer('afterclip-editor', { hostCss: 'inset:0;', css: CSS, isolate: true });
  const duration = clip.duration;

  const view = el('canvas', { className: 'view' });
  const msg = el('div', { className: 'msg' });
  msg.hidden = true;
  const timeText = el('span', { className: 'time' });
  const playBtn = el('button', { className: 'play', type: 'button', title: '구간 재생 (Space)', textContent: '▶' });
  const muteBtn = el('button', { className: 'play secondary', type: 'button', disabled: true, title: '소리 확인 중', textContent: '🔇' });
  const volNum = el('span', { className: 'vnum' });
  const volRange = el('input', { type: 'range', min: 0, max: 100, step: 1, ariaLabel: '미리보기 볼륨' });
  // 버튼 위로 뜨는 볼륨 슬라이더 (CSS :hover·:focus-visible로 보임)
  const vol = el('span', { className: 'vol' }, muteBtn, el('span', { className: 'vpop', role: 'group', ariaLabel: '미리보기 볼륨' }, volNum, volRange));
  const thumbs = el('canvas', { className: 'thumbs' });
  const shadeL = el('div', { className: 'shade' });
  const shadeR = el('div', { className: 'shade' });
  const sel = el('div', { className: 'sel' });
  const hStart = el('div', { className: 'h', title: '시작 (키프레임에 맞춰짐)' });
  const hEnd = el('div', { className: 'h', title: '끝' });
  const ph = el('div', { className: 'ph' });
  const tl = el('div', { className: 'tl' }, thumbs, shadeL, shadeR, sel);
  const keysBar = el('canvas', { className: 'keys' });
  const track = el('div', { className: 'track' }, tl, el('div', { className: 'marks' }, ph, hStart, hEnd), keysBar);
  const startIn = el('input', { type: 'text', title: '시작 (분:초)', spellcheck: false });
  const endIn = el('input', { type: 'text', title: '끝 (분:초)', spellcheck: false });
  const len = el('span', { className: 'len' });
  const saveBtn = el('button', { type: 'button', title: '구간 저장 (Enter)', textContent: `${SAVE_ICON} 구간 저장` });
  const hasAudio = clip.audio.length > 0;
  // 소리 빼기 토글: 두 글자를 한 칸에 겹쳐 하나만 보여서 켜고 꺼도 버튼 폭이 바뀌지 않는다 (바탕색도 그대로)
  const withAudioText = el('span', { textContent: '🎵 소리 포함' });
  // 🎞(U+1F39E)는 기본 표시가 글자라 U+FE0F를 붙여야 컬러 이모지로 그려진다
  const videoOnlyText = el('span', { textContent: '\u{1F39E}️ 영상만' });
  const dropBtn = el('button', { className: 'secondary toggle', type: 'button', disabled: !hasAudio }, withAudioText, videoOnlyText);
  const cancelBtn = el('button', { className: 'secondary icon close', type: 'button', title: '닫기 (Esc)', ariaLabel: '닫기' }, lineIcon(['M4 4l8 8M12 4l-8 8']));

  const player = new ClipPlayer(clip, view, {
    onTime: (t) => {
      state.time = t;
      paint();
    },
    onEnd: () => paint(),
    onError: (e) => showMessage(`미리보기를 표시할 수 없음\n${e.message}\n(구간 저장은 됩니다)`),
  });
  const keyTimes = player.keyTimes;
  const state = { start: 0, end: duration, time: 0, saving: false, previewError: null, audioNote: null, dropAudio: false };

  const showMessage = (text) => {
    state.previewError = text;
    msg.textContent = text;
    msg.hidden = false;
  };

  /** 시작을 t에 가장 가까운 키프레임으로 (끝보다 MIN_LEN 앞까지) */
  const snapStart = (t) => {
    const limit = state.end - MIN_LEN;
    let best = keyTimes[0];
    for (const k of keyTimes) {
      if (k > limit) break;
      if (Math.abs(k - t) < Math.abs(best - t)) best = k;
    }
    return best;
  };
  const setStart = (t) => {
    state.start = snapStart(t);
    paint();
  };
  const setEnd = (t) => {
    state.end = Math.min(duration, Math.max(state.start + MIN_LEN, t));
    paint();
  };
  /** 시험·외부 조작용: 구간을 한 번에 (시작은 키프레임에 맞춘다) */
  const setRange = (from, to) => {
    state.end = Math.min(duration, Math.max(MIN_LEN, to));
    state.start = snapStart(from);
    state.end = Math.max(state.end, state.start + MIN_LEN);
    paint();
  };

  const pct = (t) => `${(Math.max(0, Math.min(duration, t)) / duration) * 100}%`;
  let estimate = null; // 구간이 바뀔 때만 다시 센다 (재생 중에는 프레임마다 paint)
  const estimateMB = () => {
    if (estimate?.start !== state.start || estimate.end !== state.end) {
      const s = sliceSnapshot(clip, clip.start + state.start, clip.start + state.end);
      const sum = (list) => list.reduce((n, p) => n + p.byteLength, 0);
      estimate = { start: state.start, end: state.end, video: sum(s.video), audio: sum(s.audio) };
    }
    return (estimate.video + (state.dropAudio ? 0 : estimate.audio)) / 1048576;
  };
  const paint = () => {
    shadeL.style.cssText = `left:0;width:${pct(state.start)}`;
    shadeR.style.cssText = `left:${pct(state.end)};right:0`;
    sel.style.cssText = `left:${pct(state.start)};width:calc(${pct(state.end)} - ${pct(state.start)})`;
    hStart.style.left = pct(state.start);
    hEnd.style.left = pct(state.end);
    ph.style.left = pct(state.time);
    timeText.textContent = `${formatTime(state.time, 2)} / ${formatTime(duration, 2)}`;
    if (document.activeElement !== layer.host || layer.root.activeElement !== startIn) startIn.value = formatTime(state.start);
    if (document.activeElement !== layer.host || layer.root.activeElement !== endIn) endIn.value = formatTime(state.end);
    len.textContent = `길이 ${(state.end - state.start).toFixed(1)}초 · 약 ${estimateMB().toFixed(1)}MB`;
    playBtn.textContent = player.playing ? '❚❚' : '▶';
    if (player.audio?.usable) {
      const silent = previewMuted || previewVolume === 0;
      muteBtn.disabled = false;
      muteBtn.textContent = silent ? '🔇' : previewVolume < 0.34 ? '🔈' : previewVolume < 0.67 ? '🔉' : '🔊';
      muteBtn.title = `${silent ? '미리보기 소리 켜기' : '미리보기 소리 끄기'} (M) · 휠로 볼륨`;
      volRange.value = String(previewMuted ? 0 : Math.round(previewVolume * 100));
      volNum.textContent = previewMuted ? '끔' : String(Math.round(previewVolume * 100));
      vol.classList.remove('off');
      vol.classList.toggle('muted', silent);
    } else {
      muteBtn.disabled = true;
      muteBtn.textContent = '🔇';
      muteBtn.title = state.audioNote ? `미리보기 소리 없음: ${state.audioNote}` : '소리 확인 중';
      vol.classList.add('off');
    }
    dropBtn.setAttribute('aria-pressed', String(state.dropAudio));
    withAudioText.style.visibility = state.dropAudio ? 'hidden' : '';
    videoOnlyText.style.visibility = state.dropAudio ? '' : 'hidden';
    dropBtn.title = !hasAudio ? '녹화에 소리가 없음' : state.dropAudio ? '소리 넣어 저장 (A)' : '소리 빼고 저장 (A)';
    saveBtn.disabled = state.saving;
    saveBtn.textContent = `${SAVE_ICON} ${state.saving ? '저장 중…' : '구간 저장'}`;
  };

  const seek = (t) => {
    state.time = Math.max(0, Math.min(duration, t));
    paint();
    return player.seek(state.time);
  };
  const play = () => {
    // 재생 위치가 구간 밖이거나 끝 근처면 구간 처음부터
    const from = state.time < state.start || state.time >= state.end - 0.05 ? state.start : state.time;
    player.play(from, state.end);
    paint();
  };
  const pause = () => {
    player.pause();
    paint();
  };
  const togglePlay = () => (player.playing ? pause() : play());

  // 타임라인: 손잡이 근처를 누르면 그 손잡이를, 아니면 재생 위치를 끈다
  const timeAt = (clientX) => {
    const r = tl.getBoundingClientRect();
    return ((clientX - r.left) / Math.max(1, r.width)) * duration;
  };
  let drag = null;
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = tl.getBoundingClientRect();
    const px = (t) => r.left + (t / duration) * r.width;
    const dS = Math.abs(e.clientX - px(state.start));
    const dE = Math.abs(e.clientX - px(state.end));
    drag = dS <= HANDLE_GRAB_PX && dS <= dE ? 'start' : dE <= HANDLE_GRAB_PX ? 'end' : 'time';
    track.setPointerCapture(e.pointerId);
    onDrag(e);
  });
  const onDrag = (e) => {
    if (!drag) return;
    const t = timeAt(e.clientX);
    if (drag === 'start') {
      setStart(t);
      seek(state.start);
    } else if (drag === 'end') {
      setEnd(t);
      seek(Math.max(state.start, state.end - 1e-3)); // 끝 바로 앞 프레임 (끝은 넣지 않는다)
    } else {
      seek(t);
    }
  };
  track.addEventListener('pointermove', onDrag);
  const endDrag = () => (drag = null);
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);

  const applyInput = (input, set) => {
    const t = parseTime(input.value);
    if (t !== null) set(t);
    input.value = formatTime(input === startIn ? state.start : state.end);
  };
  startIn.addEventListener('change', () => {
    applyInput(startIn, setStart);
    seek(state.start);
  });
  endIn.addEventListener('change', () => applyInput(endIn, setEnd));

  const close = () => {
    if (!open) return;
    player.close();
    document.removeEventListener('fullscreenchange', onFullscreen);
    layer.hide();
    open = null;
    onClose?.();
  };
  const onFullscreen = () => layer.show();
  const save = async () => {
    if (state.saving) return false;
    pause();
    state.saving = true;
    paint();
    let ok = false;
    try {
      ok = await onSave(clip.start + state.start, clip.start + state.end, { dropAudio: state.dropAudio });
    } finally {
      state.saving = false;
      if (open === api) {
        if (ok) close();
        else paint();
      }
    }
    return ok;
  };

  playBtn.addEventListener('click', togglePlay);
  const toggleMute = () => {
    if (!player.audio?.usable) return;
    // 볼륨을 0으로 내려 둔 채 켜면 들리지 않으므로 절반으로
    if (!previewMuted && previewVolume === 0) previewVolume = 0.5;
    else previewMuted = !previewMuted;
    player.audio.setVolume(previewVolume);
    player.audio.setMuted(previewMuted);
    paint();
  };
  muteBtn.addEventListener('click', toggleMute);
  /** 미리보기 볼륨 0~1 (음소거도 푼다) */
  const setVolume = (v) => {
    if (!player.audio?.usable) return;
    previewVolume = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
    previewMuted = false;
    player.audio.setVolume(previewVolume);
    player.audio.setMuted(false);
    paint();
  };
  volRange.addEventListener('input', () => setVolume(Number(volRange.value) / 100));
  vol.addEventListener('wheel', (e) => {
    if (!player.audio?.usable) return;
    e.preventDefault();
    setVolume((previewMuted ? 0 : previewVolume) + (e.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP));
  }, { passive: false });
  /** 소리 빼고 저장. on을 주지 않으면 뒤집는다 */
  const setDropAudio = (on = !state.dropAudio) => {
    if (!hasAudio) return;
    state.dropAudio = !!on;
    paint();
  };
  dropBtn.addEventListener('click', () => setDropAudio());
  saveBtn.addEventListener('click', save);
  cancelBtn.addEventListener('click', close);
  const toStart = el('button', { className: 'secondary icon', type: 'button', title: '재생 위치를 시작으로 (I)', ariaLabel: '재생 위치를 시작으로', onclick: () => setStart(state.time) }, edgeIcon(false));
  const toEnd = el('button', { className: 'secondary icon', type: 'button', title: '재생 위치를 끝으로 (O)', ariaLabel: '재생 위치를 끝으로', onclick: () => setEnd(state.time) }, edgeIcon(true));

  const box = el('div', { className: 'box', role: 'dialog', ariaLabel: '녹화 편집' },
    el('div', { className: 'head' },
      el('h2', { textContent: '녹화 편집' }),
      el('span', { className: 'meta', textContent: `${formatTime(duration)} · ${clip.width}x${clip.height}` }),
      el('span', { className: 'space' }), cancelBtn),
    el('div', { className: 'stage' }, view, msg),
    // 가운데 칸에 재생·소리 버튼, 왼쪽 칸에 시간 (양옆 칸 폭이 같아 버튼이 늘 가운데)
    el('div', { className: 'bar' }, timeText, el('span', { className: 'ctrls' }, playBtn, vol), el('span')),
    track,
    el('div', { className: 'range' },
      el('label', {}, '시작', startIn), el('label', {}, '끝', endIn), el('span', { className: 'edges' }, toStart, toEnd), len, el('span', { className: 'space' }), dropBtn, saveBtn),
    el('div', { className: 'hint' }, ...KEY_GROUPS.flatMap(keyGroup)));
  const back = el('div', { className: 'back', tabIndex: -1 }, box);
  back.addEventListener('keydown', (e) => {
    const inInput = e.composedPath()[0] instanceof HTMLInputElement;
    if (e.code === 'Escape') {
      e.preventDefault();
      if (inInput) back.focus();
      else close();
      return;
    }
    if (e.code === 'Enter') {
      if (inInput || e.composedPath()[0] instanceof HTMLButtonElement) return; // 입력란은 change로, 버튼은 click으로
      e.preventDefault();
      save();
      return;
    }
    if (inInput) return;
    const step = (dir) => seek(e.shiftKey ? state.time + dir : player.stepFrom(state.time, dir));
    if (e.code === 'Space') togglePlay();
    else if (e.code === 'ArrowLeft') step(-1);
    else if (e.code === 'ArrowRight') step(1);
    else if (e.code === 'KeyI') setStart(state.time);
    else if (e.code === 'KeyO') setEnd(state.time);
    else if (e.code === 'KeyM') toggleMute();
    else if (e.code === 'KeyA') setDropAudio();
    else return;
    e.preventDefault();
  });
  // 바깥(어두운 곳)을 눌러도 닫지 않는다 (손잡이를 끌다 벗어나 닫히지 않게)
  layer.root.append(back);
  layer.show();
  document.addEventListener('fullscreenchange', onFullscreen);
  back.focus();

  const api = {
    focus: () => back.focus(),
    close,
    save,
    seek,
    play,
    pause,
    setRange,
    setDropAudio,
    setVolume,
    toggleMute,
    player,
    get state() {
      return { ...state, duration, keyTimes, playing: player.playing, stats: { ...player.stats }, audio: player.audio ? { usable: player.audio.usable, muted: player.audio.muted, volume: player.audio.volume, gain: player.audio.out?.gain.value ?? null, ...player.audio.stats } : null };
    },
  };
  open = api;
  paint();

  // 미리보기 준비: 디코딩할 수 없으면 알리고 구간 고르기·저장만 한다
  ClipPlayer.check(clip).then((reason) => {
    if (open !== api) return;
    if (reason) return showMessage(`미리보기를 표시할 수 없음\n${reason}\n(구간 저장은 됩니다)`);
    seek(0);
    drawThumbs();
    // 소리: 디코딩할 수 없으면 이유를 음소거 버튼에 남기고 소리 없이 재생한다
    return ClipAudio.check(clip).then((why) => {
      if (open !== api) return;
      if (why) state.audioNote = why;
      else {
        player.audio = new ClipAudio(clip, {
          onError: (e) => {
            state.audioNote = `소리 디코딩 오류: ${e.message}`;
            paint();
          },
        });
        player.audio.setVolume(previewVolume);
        player.audio.setMuted(previewMuted);
      }
      paint();
    });
  });
  drawKeys();

  function drawKeys() {
    const w = Math.max(1, Math.round(tl.clientWidth * devicePixelRatio));
    keysBar.width = w;
    keysBar.height = Math.round(6 * devicePixelRatio);
    const ctx = keysBar.getContext('2d');
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (const k of keyTimes) ctx.fillRect(Math.min(w - 1, Math.round((k / duration) * w)), 0, Math.max(1, devicePixelRatio), keysBar.height);
  }

  async function drawThumbs() {
    const dpr = devicePixelRatio;
    const h = Math.round(tl.clientHeight * dpr);
    const w = Math.max(1, Math.round(tl.clientWidth * dpr));
    thumbs.width = w;
    thumbs.height = h;
    const ctx = thumbs.getContext('2d');
    const tw = Math.max(1, Math.round((h * clip.width) / clip.height));
    const count = Math.max(1, Math.ceil(w / tw));
    try {
      await player.thumbnails(count, (slots, frame) => {
        for (const s of slots) ctx.drawImage(frame, s * tw, 0, tw, h);
      });
    } catch (e) {
      console.warn('[AfterClip] 썸네일 실패', e);
    }
  }

  return api;
}
