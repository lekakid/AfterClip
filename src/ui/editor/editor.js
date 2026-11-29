import { createLayer, el } from '../layer.js';
import { ClipPlayer } from './preview.js';
import { ClipAudio } from './preview-audio.js';
import { sliceSnapshot } from '../../record/ring-buffer.js';

/**
 * 녹화 편집 창: 잡아 둔 녹화(ReplaySession.capture)를 미리 보고 저장할 구간을 고른다.
 * - 미리보기는 VideoDecoder로 캔버스에 그리고 (ui/preview.js), 재생하면 소리를 AudioDecoder로 풀어 낸다 (ui/preview-audio.js).
 *   소리를 디코딩할 수 없으면 소리 없이 재생한다.
 * - 구간 시작은 키프레임에 맞춘다 (MP4는 키프레임으로 시작해야 하고, 다시 인코딩하지 않는다). 끝은 프레임 단위.
 * - 창 안의 입력은 페이지로 전달하지 않는다 (layer.js isolate).
 * 키: Space 재생/멈춤, ←/→ 한 프레임 (Shift: 1초), I 시작을 여기로, O 끝을 여기로, M 소리 켜기/끄기, Enter 저장, Esc 닫기
 */
const CSS = `
  .back { position: fixed; inset: 0; background: rgba(0,0,0,.6); display: flex; align-items: center;
          justify-content: center; font: 13px/1.5 system-ui, sans-serif; color: #eee; outline: none; }
  .box { background: #1e1f22; border-radius: 10px; padding: 14px 16px; width: min(960px, calc(100vw - 16px));
         max-height: calc(100vh - 16px); overflow: auto; box-shadow: 0 8px 32px rgba(0,0,0,.5); box-sizing: border-box;
         display: flex; flex-direction: column; gap: 10px; --tlh: 54px; }
  .box > * { flex: none; } /* 창이 작으면 줄어들지 않고 창 안에서 스크롤 */
  .head { display: flex; align-items: center; gap: 10px; }
  .head .space { flex: 1; }
  h2 { font-size: 15px; margin: 0; font-weight: 600; }
  .meta { color: #999; font-size: 12px; }
  .stage { position: relative; background: #000; border-radius: 6px; overflow: hidden; display: flex; justify-content: center; }
  canvas.view { display: block; max-width: 100%; max-height: max(120px, calc(100vh - 300px)); }
  .msg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center;
         padding: 16px; color: #fc6; background: rgba(0,0,0,.6); white-space: pre-wrap; }
  .msg[hidden] { display: none; } /* display: flex가 hidden 속성보다 앞서므로 따로 숨김 */
  .bar { display: flex; align-items: center; gap: 10px; }
  .time { font-variant-numeric: tabular-nums; color: #ccc; min-width: 120px; }
  /* 손잡이가 양 끝(0%·100%)에서도 다 보이고 잡히도록 타임라인 양옆에 여백을 둔다 */
  .track { position: relative; padding: 0 7px; cursor: pointer; touch-action: none; user-select: none; }
  .tl { position: relative; height: var(--tlh); border-radius: 4px; overflow: hidden; background: #111; }
  .marks { position: absolute; top: 0; height: var(--tlh); left: 7px; right: 7px; pointer-events: none; }
  canvas.thumbs { position: absolute; inset: 0; width: 100%; height: 100%; }
  .shade { position: absolute; top: 0; bottom: 0; background: rgba(0,0,0,.62); pointer-events: none; }
  .sel { position: absolute; top: 0; bottom: 0; box-sizing: border-box; border: 2px solid #fc3; border-left: 0; border-right: 0;
         pointer-events: none; }
  .h { position: absolute; top: 0; bottom: 0; width: 12px; margin-left: -6px; background: #fc3; border-radius: 3px;
       cursor: ew-resize; display: flex; align-items: center; justify-content: center; }
  .h::after { content: ''; width: 2px; height: 18px; background: rgba(0,0,0,.45); border-radius: 1px; }
  .ph { position: absolute; top: -2px; bottom: -2px; width: 2px; margin-left: -1px; background: #fff;
        box-shadow: 0 0 3px #000; pointer-events: none; }
  canvas.keys { display: block; width: 100%; height: 6px; margin-top: -6px; }
  .range { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
  .range label { display: flex; align-items: center; gap: 6px; color: #ccc; }
  input { font: inherit; color: #eee; background: #2b2d31; border: 1px solid #444; border-radius: 4px;
          padding: 3px 6px; width: 80px; box-sizing: border-box; font-variant-numeric: tabular-nums; }
  input:focus { outline: 2px solid #3a6ff7; outline-offset: -1px; }
  .len { color: #ddd; font-variant-numeric: tabular-nums; }
  .hint { color: #999; font-size: 12px; }
  button { font: inherit; color: #fff; background: #3a6ff7; border: 0; border-radius: 4px; padding: 5px 14px; cursor: pointer; }
  button.secondary { background: rgba(255,255,255,.14); }
  button.small { padding: 2px 8px; font-size: 12px; }
  button:disabled { opacity: .5; cursor: default; }
  button.play { width: 34px; padding: 5px 0; }
  /* 낮은 창(작은 임베드 iframe): 안내를 빼고 미리보기·타임라인을 줄인다. 닫기·저장은 제목 줄에 있어 늘 보인다 */
  @media (max-height: 480px) {
    .box { padding: 8px 10px; gap: 6px; --tlh: 40px; }
    .hint { display: none; }
    canvas.view { max-height: max(60px, calc(100vh - 190px)); }
    button { padding: 3px 10px; }
  }
`;

const MIN_LEN = 0.5; // 저장 구간 최소 길이(초)
const HANDLE_GRAB_PX = 10; // 손잡이를 잡는 거리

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

/** 이 프레임에 편집 창이 떠 있는지 */
export const isEditorOpen = () => !!open;

/** 열린 편집 창 (시험용 조작 포함). 없으면 null */
export const currentEditor = () => open;

/**
 * @param {{ clip: import('../../record/replay-session.js').Clip,
 *           onSave: (from: number, to: number) => Promise<boolean>, onClose?: () => void }} opts
 *   onSave: 고른 구간(절대 시각, 초)을 저장한다. 저장했으면 true (창을 닫는다)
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
  const saveBtn = el('button', { type: 'button', textContent: '구간 저장' });
  const cancelBtn = el('button', { className: 'secondary', type: 'button', textContent: '닫기' });

  const player = new ClipPlayer(clip, view, {
    onTime: (t) => {
      state.time = t;
      paint();
    },
    onEnd: () => paint(),
    onError: (e) => showMessage(`미리보기를 표시할 수 없음\n${e.message}\n(구간 저장은 됩니다)`),
  });
  const keyTimes = player.keyTimes;
  const state = { start: 0, end: duration, time: 0, saving: false, previewError: null, audioNote: null };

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
      const bytes = [...s.video, ...s.audio].reduce((n, p) => n + p.byteLength, 0);
      estimate = { start: state.start, end: state.end, mb: bytes / 1048576 };
    }
    return estimate.mb;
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
      muteBtn.disabled = false;
      muteBtn.textContent = previewMuted ? '🔇' : '🔊';
      muteBtn.title = previewMuted ? '미리보기 소리 켜기 (M)' : '미리보기 소리 끄기 (M)';
    } else {
      muteBtn.disabled = true;
      muteBtn.textContent = '🔇';
      muteBtn.title = state.audioNote ? `미리보기 소리 없음: ${state.audioNote}` : '소리 확인 중';
    }
    saveBtn.disabled = state.saving;
    saveBtn.textContent = state.saving ? '저장 중…' : '구간 저장';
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
      ok = await onSave(clip.start + state.start, clip.start + state.end);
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
    previewMuted = !previewMuted;
    player.audio.setMuted(previewMuted);
    paint();
  };
  muteBtn.addEventListener('click', toggleMute);
  saveBtn.addEventListener('click', save);
  cancelBtn.addEventListener('click', close);
  const toStart = el('button', { className: 'secondary small', type: 'button', textContent: '여기서 시작 (I)', onclick: () => setStart(state.time) });
  const toEnd = el('button', { className: 'secondary small', type: 'button', textContent: '여기서 끝 (O)', onclick: () => setEnd(state.time) });

  const box = el('div', { className: 'box', role: 'dialog', ariaLabel: '녹화 편집' },
    el('div', { className: 'head' },
      el('h2', { textContent: '녹화 편집' }),
      el('span', { className: 'meta', textContent: `${formatTime(duration)} · ${clip.width}x${clip.height}` }),
      el('span', { className: 'space' }), cancelBtn, saveBtn),
    el('div', { className: 'stage' }, view, msg),
    el('div', { className: 'bar' }, playBtn, muteBtn, timeText),
    track,
    el('div', { className: 'range' },
      el('label', {}, '시작', startIn), el('label', {}, '끝', endIn), toStart, toEnd, len),
    el('div', { className: 'hint', textContent: '시작은 키프레임(약 1초 간격, 타임라인 아래 눈금)에 맞춰집니다. Space 재생 · ←/→ 한 프레임(Shift: 1초) · I/O 시작/끝 · M 소리 · Enter 저장' }));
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
    player,
    get state() {
      return { ...state, duration, keyTimes, playing: player.playing, stats: { ...player.stats }, audio: player.audio ? { usable: player.audio.usable, ...player.audio.stats } : null };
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
