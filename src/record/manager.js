import { loadConfig } from '../prefs/config.js';
import { findTargetVideo, isPreviewVideo } from './detector.js';
import { ReplaySession, precheck } from './replay-session.js';

const TAG = '[AfterClip]';
const MIN_SIZE = 160; // 이보다 작은 영상(미리보기, 광고 썸네일 등)은 무시

// 바뀌면 세션을 다시 시작해야 하는 설정 (인코더·캡처를 만들 때 쓰는 값)
const RESTART_KEYS = ['outputShortSide', 'audioBitrate', 'audioOffsetMs', 'keyFrameInterval', 'maxEncodeQueue'];

const area = (v) => v.clientWidth * v.clientHeight;

/** 녹화 실패 오류 → 사용자에게 보여 줄 이유 */
export function failureReason(e) {
  if (e?.name === 'UnrecordableError') return e.message;
  // 교차 출처 영상(CORS 없이 다른 사이트에서 불러온 영상)은 프레임을 읽을 수 없다
  if (e?.name === 'SecurityError') return '다른 사이트에서 불러온 영상(교차 출처)이라 화면을 읽을 수 없음';
  return `녹화 오류: ${e?.message ?? e}`;
}

/**
 * 지금 소스로 녹화할 수 있는지 녹화를 시작하지 않고 확인한다 (대기 중에 "녹화 불가"를 미리 보여 주려고).
 * 프레임을 한 장 만들어 보고 바로 닫는다. 교차 출처 영상이면 SecurityError가 난다.
 * @returns {string | null} 녹화 불가 이유
 */
function probe(video, guard) {
  const blocked = precheck(video) ?? guard(video);
  if (blocked) return blocked;
  try {
    new VideoFrame(video).close();
  } catch (e) {
    // 아직 그릴 프레임이 없을 때 나는 오류(InvalidStateError 등)는 녹화를 시작할 때 다시 드러난다
    if (e?.name === 'SecurityError') return failureReason(e);
  }
  return null;
}

/**
 * 어떤 video를 녹화할지 정하고 세션을 관리한다. 한 번에 세션 하나만 돌린다.
 *
 * 녹화 켜기(armed): 수동 사이트는 꺼진 채(대기) 시작해 arm()으로 켜고, 자동 사이트는 켜진 채 시작한다 (sites.js).
 * 꺼져 있어도 녹화 대상은 골라 두고(스크린샷·단축키·버튼 상태에 씀), 녹화할 수 있는지 미리 확인한다 (probe).
 * disarm()은 녹화를 멈추되 버퍼를 남긴다(held). disarm({ discard: true })(시작/중단 버튼 오른쪽 클릭)는 남기지 않고 비운다. 남긴 버퍼는 clearHeld()(녹화가 꺼진 시작 버튼 오른쪽 클릭)로도 비운다. 저장처럼 소리가 영상 끝까지 들어오길 최대 1초 기다려 끝을 맞춘다 (ReplaySession.finish). 남긴 버퍼는 저장하거나, 다시 녹화를 켜거나, 대상·소스가 바뀌면 비운다.
 *
 * 대상 전환 규칙: 새로 재생된 video가 지금 대상보다 크거나, 지금 대상이 끝났거나 DOM에서 빠졌을 때만 바꾼다.
 * (YouTube 썸네일 미리보기 같은 작은 영상 때문에 버퍼를 잃지 않도록)
 *
 * 소스 교체: 대상 video에 새 소스가 들어오면(loadstart: 광고 → 본편, 다음 영상 등) 버퍼를 비우고
 * 새 영상이 재생될 때 그 해상도로 새로 녹화한다. 저장 파일에는 현재 영상만 담긴다.
 * 화질 변경은 소스가 그대로라(MSE) 해당하지 않으며, 같은 버퍼에 이어서 녹화된다.
 *
 * 사이트 켜고 끄기(setEnabled): 설정에서 사이트를 '사용 안 함'으로 바꾸면 녹화를 멈추고 버퍼·대상을 비운 뒤 영상을 보지 않는다.
 * 다시 켜면 녹화를 켜지 않은 채(대기) 영상을 고른다. 자동 사이트로 바꿨어도 녹화는 페이지를 새로 불러온 뒤에 켜진 채 시작한다.
 *
 * 유료·멤버 전용 콘텐츠(guard.js, 설정 blockPremium): 녹화 대상이 판별되면 녹화 불가로 표시하고, 녹화 중이면 멈추고 버퍼를 비운다.
 * 페이지를 새로 불러오지 않고 영상이 바뀌는 사이트가 있어 1초마다 대상을 다시 판별하고(#recheck), 저장 직전에도 본다.
 * 판별에서 빠지면(다른 영상으로 이동, 설정을 끔) 녹화 불가를 풀고, 녹화를 켜 두었으면 다시 녹화한다.
 *
 * 탭 숨김: 탭이 백그라운드로 가면 녹화를 끊고 버퍼를 비운다. 다시 보이면 대상 영상이 재생 중일 때 새로 녹화한다.
 * (숨겨진 탭에서는 프레임이 드물게 오고, 한동안 입력이 없는 코덱을 브라우저가 회수한다)
 */
export class ReplayManager {
  /**
   * @param {{ getConfig?: () => object, onUnavailable?: (video: HTMLVideoElement, reason: string) => void, mode?: 'manual' | 'auto', enabled?: boolean, premium?: ((video: HTMLVideoElement) => string | null) | null }} [opts]
   *   onUnavailable: 녹화를 켠 상태에서 대상 영상을 녹화할 수 없다고 판단했을 때 (같은 소스에 한 번)
   *   onPremium: 유료·멤버 전용으로 판별되어 녹화를 막았을 때 (app.js가 편집 창을 닫는다)
   *   premium: 이 사이트의 유료·멤버 전용 판별 함수 (guard.js premiumRule). 없으면 막지 않는다
   *   mode: 'auto'면 녹화를 켠 채 시작한다 (사이트별 설정)
   *   enabled: false면 사이트가 꺼진 채 시작한다 (setEnabled(true)로 켬)
   */
  constructor({ getConfig = loadConfig, onUnavailable, onPremium, mode = 'manual', enabled = true, premium = null } = {}) {
    this.getConfig = getConfig;
    this.onUnavailable = onUnavailable;
    this.onPremium = onPremium;
    this.premium = premium;
    this.blockPremium = true; // 설정 blockPremium (init·applyConfig에서 읽음)
    this.premiumBlocked = new WeakSet(); // failed 중 유료·멤버 전용으로 막은 video (판별에서 빠지면 푼다)
    this.enabled = enabled;
    this.initialized = false;
    this.armed = enabled && mode === 'auto';
    this.target = null; // 녹화 대상 video (녹화를 껐거나 소스 교체 중에는 세션 없이 대상만 유지)
    this.session = null;
    this.held = null; // 녹화를 중단하고 버퍼를 남긴 세션
    this.failed = new WeakMap(); // 지금 소스로는 녹화가 불가능한 video → 이유 (교차 출처, DRM 등)
    this.stats = { sourceChanges: 0, hiddenStops: 0 };
  }

  /** 문서 이벤트를 붙인다 (한 번만). 사이트가 꺼져 있으면 켤 때 붙인다 */
  init() {
    if (this.initialized || !this.enabled) return;
    this.initialized = true;
    // 미디어 이벤트는 버블링되지 않으므로 캡처 단계에서 받는다
    document.addEventListener('playing', (e) => {
      if (e.target instanceof HTMLVideoElement) this.consider(e.target);
    }, true);
    document.addEventListener('loadstart', (e) => {
      if (e.target instanceof HTMLVideoElement) this.#onSourceChange(e.target);
    }, true);
    // 녹화 중이면 세션이 직접 받는다. 녹화하지 않을 때도 녹화 불가로 표시해 두려고 받는다
    document.addEventListener('encrypted', (e) => {
      const v = e.target;
      if (this.enabled && v instanceof HTMLVideoElement && this.session?.video !== v && !this.failed.has(v)) this.#markFailed(v, 'DRM(저작권 보호) 영상');
    }, true);
    document.addEventListener('visibilitychange', () => this.#onVisibility());
    if (this.premium) {
      this.blockPremium = this.getConfig().blockPremium !== false;
      setInterval(() => this.#recheck(), 1000);
    }
    this.#considerInitial();
  }

  #considerInitial() {
    const initial = findTargetVideo();
    if (initial && !initial.paused) this.consider(initial);
  }

  /**
   * 사이트를 켜거나 끈다 (설정의 사이트별 동작이 바뀌었을 때).
   * 끄면 녹화를 멈추고 남긴 버퍼·대상을 비운다. 켜면 녹화를 켜지 않은 채 재생 중인 영상을 대상으로 고른다.
   */
  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    this.armed = false;
    if (on) {
      console.log(TAG, '사이트를 켬 (녹화 대기)');
      if (this.initialized) this.#considerInitial();
      else this.init();
      return;
    }
    console.log(TAG, '사이트를 끔 → 녹화를 멈추고 버퍼를 비움');
    this.session?.stop('사이트를 사용 안 함으로 바꿈');
    this.session = null;
    this.#dropHeld();
    this.target = null;
  }

  consider(video) {
    if (!this.enabled) return;
    if (document.hidden) return; // 다시 보일 때 #onVisibility()가 시작한다
    if (this.failed.has(video) || isPreviewVideo(video)) return;
    if (video.videoWidth < MIN_SIZE || video.videoHeight < MIN_SIZE / 2) return;
    if (this.session?.video === video) return;
    const cur = this.target;
    if (cur && cur !== video && cur.isConnected && !cur.ended && area(cur) >= area(video)) return;
    if (this.armed) this.#startFor(video);
    else this.#choose(video);
  }

  /** 녹화를 켜지 않은 채 대상으로 고르고, 녹화할 수 있는지 미리 본다 */
  #choose(video) {
    if (this.target !== video) this.#dropHeld();
    this.target = video;
    const reason = probe(video, this.#guardMark);
    if (reason) this.#markFailed(video, reason);
  }

  /** 유료·멤버 전용이면 그 이유 (설정을 껐거나 판별기가 없으면 null) */
  #guard(video) {
    return this.blockPremium && this.premium ? this.premium(video) : null;
  }

  /** #guard와 같고, 막으면 녹화 불가를 유료·멤버 전용으로 표시한 것으로 적어 둔다 (판별에서 빠지면 #recheck가 푼다) */
  #guardMark = (video) => {
    const reason = this.#guard(video);
    if (reason) this.premiumBlocked.add(video);
    return reason;
  };

  /**
   * 영상을 찍거나 녹화할 수 없으면 그 이유 (스크린샷·연사가 쓴다). 녹화 대상이 아닌 영상도 유료·멤버 전용인지 본다
   * @returns {string | null}
   */
  blockedReason(video) {
    if (!video) return null;
    return this.failed.get(video) ?? (this.enabled ? this.#guard(video) : null);
  }

  /**
   * 녹화 대상을 유료·멤버 전용인지 다시 판별한다 (1초마다, 저장 직전, 설정이 바뀔 때).
   * 새로 해당하면 녹화를 멈추고 버퍼를 비운 뒤 녹화 불가로 표시하고, 빠지면 녹화 불가를 풀고 녹화를 켜 두었으면 다시 녹화한다.
   */
  #recheck() {
    const video = this.target;
    if (!this.enabled || !video) return;
    const blocked = this.premiumBlocked.has(video) && this.failed.has(video);
    const reason = this.#guard(video);
    if (reason && !this.failed.has(video)) {
      this.premiumBlocked.add(video);
      if (this.session || this.held) console.log(TAG, '유료·멤버 전용 콘텐츠 → 녹화를 멈추고 버퍼를 비움');
      this.session?.stop(reason);
      this.session = null;
      this.#dropHeld();
      this.#markFailed(video, reason);
      this.onPremium?.(video, reason);
    } else if (!reason && blocked) {
      this.failed.delete(video);
      this.premiumBlocked.delete(video);
      console.log(TAG, '유료·멤버 전용이 아님 → 녹화 불가를 풂');
      if (this.armed && video.isConnected && !video.paused && !video.ended && video.videoWidth && !document.hidden) this.#startFor(video);
    }
  }

  #markFailed(video, reason) {
    this.failed.set(video, reason);
    console.warn(TAG, '이 영상은 녹화할 수 없음:', reason);
    if (this.armed && this.target === video) this.onUnavailable?.(video, reason);
  }

  /**
   * 녹화를 켠다. 남겨 둔 버퍼는 비운다.
   * @param {HTMLVideoElement} [video] 녹화할 영상 (영상 위 버튼을 누른 영상). 없으면 지금 대상
   * @returns {boolean} 켰는지 (녹화할 수 없는 영상이면 false)
   */
  arm(video = this.target) {
    if (!this.enabled) return false;
    if (this.armed) return true;
    if (video) {
      // 재생 전이라 미리 확인하지 못한 영상도 여기서 본다
      const reason = this.failed.get(video) ?? (video.videoWidth ? probe(video, this.#guardMark) : null);
      if (reason) {
        this.target = video;
        if (!this.failed.has(video)) this.#markFailed(video, reason);
        return false;
      }
    }
    this.armed = true;
    this.#dropHeld();
    console.log(TAG, '녹화를 켬');
    if (!video) return true; // 영상이 재생되면 consider()가 시작한다
    this.target = video;
    if (video.isConnected && video.videoWidth && !document.hidden) this.#startFor(video);
    return true;
  }

  /**
   * 녹화를 끈다. 녹화한 것이 있으면 버퍼를 남겨 저장할 수 있게 한다.
   * @param {{ discard?: boolean }} [opts] discard: 버퍼를 남기지 않고 비운다
   * @returns {boolean} 버퍼를 남겼는지
   */
  disarm({ discard = false } = {}) {
    if (!this.armed) return false;
    this.armed = false;
    const s = this.session;
    this.session = null;
    console.log(TAG, '녹화를 끔');
    if (!s) return false;
    if (discard || s.state !== 'recording') {
      s.stop(discard ? '녹화를 중단하고 비움' : '녹화를 중단함');
      return false;
    }
    // 저장할 때처럼 소리가 영상 끝까지 들어오길 잠깐(최대 1초) 기다려 끝을 맞춘 뒤 남긴다
    this.held = s;
    s.finish('녹화를 중단함').then(() => {
      if (this.held === s && !s.hasKept) this.held = null;
    });
    return true;
  }

  /**
   * 중단하고 남긴 버퍼를 비운다 (녹화 꺼진 시작/중단 버튼 오른쪽 클릭).
   * @returns {boolean} 비운 것이 있었는지
   */
  clearHeld() {
    if (this.armed || !this.held) return false;
    this.#dropHeld();
    console.log(TAG, '남은 녹화를 비움');
    return true;
  }

  #dropHeld() {
    this.held?.release();
    this.held = null;
  }

  #onSourceChange(video) {
    this.failed.delete(video); // 소스가 바뀌었으니 다시 시도해 볼 수 있다
    this.premiumBlocked.delete(video);
    if (!this.enabled) return;
    if (this.target !== video) return;
    this.#dropHeld();
    if (!this.session) return;
    this.stats.sourceChanges++;
    console.log(TAG, '영상 소스가 바뀜 → 버퍼를 비우고 새 영상이 재생되면 다시 녹화');
    this.session.stop('영상 소스가 바뀜');
    this.session = null; // 대상(target)은 유지 → 다른 작은 영상이 끼어들지 못함
  }

  #onVisibility() {
    if (document.hidden) {
      if (!this.session) return;
      this.stats.hiddenStops++;
      console.log(TAG, '탭이 숨겨짐 → 녹화를 끊고 버퍼를 비움');
      this.session.stop('탭이 숨겨짐');
      this.session = null; // 대상(target)은 유지
      return;
    }
    const video = this.target;
    if (this.armed && video && !this.session && video.isConnected && !video.paused && !video.ended && video.videoWidth) {
      console.log(TAG, '탭이 다시 보임 → 새로 녹화');
      this.#startFor(video);
    }
  }

  #startFor(video) {
    this.session?.stop('녹화 대상 영상이 바뀜');
    this.#dropHeld();
    this.target = video;
    const blocked = this.#guardMark(video);
    if (blocked) {
      this.#markFailed(video, blocked);
      return;
    }
    const session = new ReplaySession(video, this.getConfig(), {
      onFatal: (e) => {
        if (this.session === session) this.session = null;
        console.warn(TAG, '녹화 오류', e);
        this.#markFailed(video, failureReason(e));
      },
    });
    this.session = session;
    session.start().catch((e) => {
      session.stop(failureReason(e));
      session.onFatal(e);
    });
  }

  /** 설정이 바뀌면 지금 영상으로 세션을 다시 시작한다 (버퍼는 비워짐). 녹화를 껐으면 아무것도 안 함 */
  restart() {
    const video = this.target;
    if (!video || !this.armed) return;
    this.session?.stop('설정이 바뀌어 녹화를 다시 시작함');
    this.session = null;
    if (video.videoWidth && !document.hidden) this.#startFor(video);
  }

  /**
   * 설정이 바뀌었을 때 녹화에 반영한다. 인코딩에 관계된 항목이 바뀌면 세션을 다시 시작하고(버퍼가 비워짐),
   * 저장 길이·메모리 상한만 바뀌면 지금 버퍼를 그대로 둔 채 바꾼다.
   * @returns {boolean} 세션을 다시 시작했는지
   */
  applyConfig(prev, next) {
    if (prev.blockPremium !== next.blockPremium) {
      this.blockPremium = next.blockPremium !== false;
      this.#recheck();
    }
    if (RESTART_KEYS.some((k) => prev[k] !== next[k])) {
      const had = !!this.session;
      this.restart();
      return had;
    }
    if (prev.bufferSeconds !== next.bufferSeconds || prev.maxBufferMB !== next.maxBufferMB) this.session?.setLimits(next);
    return false;
  }

  /**
   * 영상 위 표시용 간단한 상태. armed: 녹화를 켰는지.
   * state: recording·starting(세션) | finishing(중단하며 끝을 맞추는 중)·stopped(중단하고 버퍼를 남김) | unavailable | waiting(켰지만 세션 없음) | idle(꺼짐) | none
   */
  brief() {
    const armed = this.armed;
    if (this.session) return { ...this.session.brief(), armed };
    const reason = this.unavailableReason;
    if (reason) return { state: 'unavailable', reason, armed };
    if (this.held) return { ...this.held.brief(), armed };
    if (!armed) return { state: this.target ? 'idle' : 'none', armed };
    return { state: this.target ? 'waiting' : 'none', armed };
  }

  /** 대상 영상을 녹화할 수 없으면 그 이유 */
  get unavailableReason() {
    return (!this.session && this.target && this.failed.get(this.target)) || null;
  }

  get recording() {
    return this.session?.state === 'recording';
  }

  /** 저장할 것이 있는지 (녹화 중이거나, 중단하고 남긴 버퍼) */
  get canSave() {
    return this.recording || !!this.held;
  }

  /** 녹화 중이면 최근 seconds초를 저장한다. 중단하고 남긴 버퍼면 저장한 뒤 비운다 */
  async exportMp4(seconds) {
    this.#recheck(); // 영상이 바뀐 직후라 아직 다시 판별하지 않았을 수 있다
    if (this.recording) return this.session.exportMp4(seconds);
    const held = await this.#heldToSave();
    const result = await held.exportMp4(seconds);
    if (this.held === held) this.#dropHeld();
    return result;
  }

  /**
   * 편집 창: 지금 저장할 수 있는 녹화 전체를 잡아 둔다 (ReplaySession.capture). 녹화 중이면 녹화는 계속된다.
   * 중단하고 남긴 버퍼면 잡은 구간을 저장할 때 비운다 (편집 창을 그냥 닫으면 남겨 둔다).
   */
  async captureClip() {
    this.#recheck();
    if (this.recording) return this.session.capture();
    const held = await this.#heldToSave();
    const clip = await held.capture();
    const drop = this.#heldDropper(held);
    const exportRange = clip.export;
    clip.export = async (from, to, opts) => {
      const result = await exportRange(from, to, opts);
      drop();
      return result;
    };
    clip.markSaved = drop; // 최상위 편집 창이 받은 사본으로 저장했을 때
    return clip;
  }

  /**
   * 남겨 둔 세션 held를 비우는 함수. 잡아 둔 녹화(clip)를 참조하지 않게 따로 만든다:
   * iframe은 최상위에 사본을 보낸 뒤 이 함수만 들고 있어 녹화 패킷이 풀린다.
   */
  #heldDropper(held) {
    return () => {
      if (this.held === held) this.#dropHeld();
    };
  }

  /** 중단하고 남긴 세션. 없으면 저장할 수 없는 이유로 실패한다 */
  async #heldToSave() {
    const held = this.held;
    if (held) {
      await held.finished; // 중단 직후면 끝을 맞출 때까지 기다린다
      if (!held.hasKept) throw new Error('남은 녹화가 없음');
      return held;
    }
    if (this.unavailableReason) throw new Error(`이 영상은 녹화할 수 없음 - ${this.unavailableReason}`);
    if (!this.armed) throw new Error('녹화하고 있지 않음');
    if (this.target && !this.session && document.hidden) throw new Error('탭이 숨겨져 녹화를 멈춤');
    if (this.session) throw new Error('녹화를 준비 중');
    throw new Error(this.target ? '새 영상의 녹화를 준비 중' : '녹화 중인 영상이 없음');
  }

  status() {
    const base = { armed: this.armed, sourceChanges: this.stats.sourceChanges, hiddenStops: this.stats.hiddenStops };
    if (this.session) return { ...base, ...this.session.status() };
    const reason = this.unavailableReason;
    if (reason) return { ...base, state: `녹화 불가 - ${reason}` };
    if (this.held) return { ...base, ...this.held.status(), state: '중단 (버퍼 남김)' };
    if (!this.armed) return { ...base, state: '대기 (녹화 꺼짐)' };
    return { ...base, state: this.target ? '새 영상 대기 중' : '녹화 대상 없음' };
  }
}
