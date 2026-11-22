import { loadConfig } from './config.js';
import { findTargetVideo } from './detector.js';
import { ReplaySession } from './replay-session.js';

const TAG = '[ReplayRecorder]';
const MIN_SIZE = 160; // 이보다 작은 영상(미리보기, 광고 썸네일 등)은 무시

// 바뀌면 세션을 다시 시작해야 하는 설정 (인코더·캡처를 만들 때 쓰는 값)
const RESTART_KEYS = ['outputShortSide', 'videoBitrate', 'audioBitrate', 'audioOffsetMs', 'keyFrameInterval', 'maxEncodeQueue'];

const area = (v) => v.clientWidth * v.clientHeight;

/**
 * 어떤 video를 녹화할지 정하고 세션을 관리한다. 한 번에 세션 하나만 돌린다.
 *
 * 대상 전환 규칙: 새로 재생된 video가 지금 대상보다 크거나, 지금 대상이 끝났거나 DOM에서 빠졌을 때만 바꾼다.
 * (YouTube 썸네일 미리보기 같은 작은 영상 때문에 버퍼를 잃지 않도록)
 *
 * 소스 교체: 대상 video에 새 소스가 들어오면(loadstart: 광고 → 본편, 다음 영상 등) 버퍼를 비우고
 * 새 영상이 재생될 때 그 해상도로 새로 녹화한다. 저장 파일에는 현재 영상만 담긴다.
 * 화질 변경은 소스가 그대로라(MSE) 해당하지 않으며, 같은 버퍼에 이어서 녹화된다.
 *
 * 탭 숨김: 탭이 백그라운드로 가면 녹화를 끊고 버퍼를 비운다. 다시 보이면 대상 영상이 재생 중일 때 새로 녹화한다.
 * (숨겨진 탭에서는 프레임이 드물게 오고, 한동안 입력이 없는 코덱을 브라우저가 회수한다)
 */
export class ReplayManager {
  constructor({ getConfig = loadConfig } = {}) {
    this.getConfig = getConfig;
    this.target = null; // 녹화 대상 video (소스 교체 중에는 세션 없이 대상만 유지)
    this.session = null;
    this.failed = new WeakSet(); // 지금 소스로는 녹화가 불가능한 video (교차 출처 등)
    this.stats = { sourceChanges: 0, hiddenStops: 0 };
  }

  init() {
    // 미디어 이벤트는 버블링되지 않으므로 캡처 단계에서 받는다
    document.addEventListener('playing', (e) => {
      if (e.target instanceof HTMLVideoElement) this.consider(e.target);
    }, true);
    document.addEventListener('loadstart', (e) => {
      if (e.target instanceof HTMLVideoElement) this.#onSourceChange(e.target);
    }, true);
    document.addEventListener('visibilitychange', () => this.#onVisibility());
    const initial = findTargetVideo();
    if (initial && !initial.paused) this.consider(initial);
  }

  consider(video) {
    if (document.hidden) return; // 다시 보일 때 #onVisibility()가 시작한다
    if (this.failed.has(video)) return;
    if (video.videoWidth < MIN_SIZE || video.videoHeight < MIN_SIZE / 2) return;
    if (this.session?.video === video) return;
    const cur = this.target;
    if (cur && cur !== video && cur.isConnected && !cur.ended && area(cur) >= area(video)) return;
    this.#startFor(video);
  }

  #onSourceChange(video) {
    this.failed.delete(video); // 소스가 바뀌었으니 다시 시도해 볼 수 있다
    if (this.target !== video || !this.session) return;
    this.stats.sourceChanges++;
    console.log(TAG, '영상 소스가 바뀜 → 버퍼를 비우고 새 영상이 재생되면 다시 녹화');
    this.session.stop();
    this.session = null; // 대상(target)은 유지 → 다른 작은 영상이 끼어들지 못함
  }

  #onVisibility() {
    if (document.hidden) {
      if (!this.session) return;
      this.stats.hiddenStops++;
      console.log(TAG, '탭이 숨겨짐 → 녹화를 끊고 버퍼를 비움');
      this.session.stop();
      this.session = null; // 대상(target)은 유지
      return;
    }
    const video = this.target;
    if (video && !this.session && video.isConnected && !video.paused && !video.ended && video.videoWidth) {
      console.log(TAG, '탭이 다시 보임 → 새로 녹화');
      this.#startFor(video);
    }
  }

  #startFor(video) {
    this.session?.stop();
    this.target = video;
    const session = new ReplaySession(video, this.getConfig(), {
      onFatal: (e) => {
        this.failed.add(video);
        if (this.session === session) this.session = null;
        console.warn(TAG, '이 영상은 녹화할 수 없음', e.message);
      },
    });
    this.session = session;
    session.start().catch((e) => {
      session.stop();
      session.onFatal(e);
    });
  }

  /** 설정이 바뀌면 지금 영상으로 세션을 다시 시작한다 (버퍼는 비워짐) */
  restart() {
    const video = this.target;
    if (!video) return;
    this.session?.stop();
    this.session = null;
    if (video.videoWidth && !document.hidden) this.#startFor(video);
  }

  /**
   * 설정이 바뀌었을 때 녹화에 반영한다. 인코딩에 관계된 항목이 바뀌면 세션을 다시 시작하고(버퍼가 비워짐),
   * 저장 길이·메모리 상한만 바뀌면 지금 버퍼를 그대로 둔 채 바꾼다.
   * @returns {boolean} 세션을 다시 시작했는지
   */
  applyConfig(prev, next) {
    if (RESTART_KEYS.some((k) => prev[k] !== next[k])) {
      const had = !!this.session;
      this.restart();
      return had;
    }
    if (prev.bufferSeconds !== next.bufferSeconds || prev.maxBufferMB !== next.maxBufferMB) this.session?.setLimits(next);
    return false;
  }

  /** 영상 위 표시용 간단한 상태 */
  brief() {
    if (this.session) return this.session.brief();
    return { state: this.target ? 'waiting' : 'none' };
  }

  async exportMp4(seconds) {
    if (!this.session || this.session.state !== 'recording') {
      if (this.target && !this.session && document.hidden) throw new Error('탭이 숨겨져 녹화를 멈춤');
      throw new Error(this.target && !this.session ? '새 영상의 녹화를 준비 중' : '녹화 중인 영상이 없음');
    }
    return this.session.exportMp4(seconds);
  }

  status() {
    const base = { sourceChanges: this.stats.sourceChanges, hiddenStops: this.stats.hiddenStops };
    return this.session ? { ...base, ...this.session.status() } : { ...base, state: this.target ? '새 영상 대기 중' : '녹화 대상 없음' };
  }
}
