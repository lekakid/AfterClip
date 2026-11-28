import { PlaybackClock } from './capture/clock.js';
import { VideoFrameSource } from './capture/video-source.js';
import { AudioTrackSource } from './capture/audio-source.js';
import { ElementAudioSource } from './capture/element-audio-source.js';
import { RecorderAudioSource } from './capture/recorder-audio-source.js';
import { AvcEncoder, pickAvcConfig } from './encode/video-encoder.js';
import { AudioEncoderWrapper } from './encode/audio-encoder.js';
import { ReplayBuffer, sliceSnapshot } from './ring-buffer.js';
import { muxMp4 } from './mux/mp4.js';
import { analyzePackets } from './diagnose.js';
import { autoBitrate } from './defaults.js';

const TAG = '[AfterClip]';
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
// 소리가 영상보다 이만큼(초) 넘게 늦게 시작하면 영상을 잘라 맞추지 않는다 (소리가 원래 늦게 붙는 영상)
const MAX_ALIGN_SEC = 2;

/** 녹화할 수 없는 영상임을 알리는 오류 (reason은 사용자에게 보여 줄 이유) */
export class UnrecordableError extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'UnrecordableError';
  }
}

/**
 * 꺼낸 구간(snapshot 모양)을 MP4로 묶고 저장 정보를 만든다. 세션이 없어도 된다 (iframe 녹화를 받은 최상위 편집 창).
 * @param {{ video: object[], audio: object[], duration: number }} snap
 * @param {{ video: VideoDecoderConfig, audio: AudioDecoderConfig | null, audioCodec: string | null }} tracks
 * @param {{ extra: object, audio: { issue: string | null, silent: boolean }, status: () => object }} about
 *   extra: 저장 정보 앞에 붙일 값, audio: 소리 상태(ReplaySession #audioState), status: 세션 상태
 */
export async function packSnapshot(snap, tracks, { extra, audio, status }) {
  const { blob, gopFix } = await muxMp4({
    video: { packets: snap.video, decoderConfig: tracks.video },
    audio: tracks.audio && snap.audio.length
      ? { packets: snap.audio, decoderConfig: tracks.audio, codec: tracks.audioCodec }
      : null,
  });
  const base = snap.video[0].timestamp;
  return {
    blob, // MP4 (Blob)
    // 패킷 분석은 진단 로그용이라 디버그 빌드에만 있다 (배포 빌드는 null)
    snapshot: __DEBUG_BUILD__
      ? { video: analyzePackets(snap.video, base), audio: analyzePackets(snap.audio, base) }
      : null,
    info: {
      ...extra, // requestedSec, audioWaitMs(저장 시 소리가 따라오길 기다린 시간), edited(편집 창에서 고른 구간)
      gopFix, // GOP 경계에서 순서가 어긋난 프레임을 옮긴 통계 (Firefox B-프레임)
      durationSec: +snap.duration.toFixed(2),
      hasAudio: !!tracks.audio && snap.audio.length > 0,
      audioNote: audioNoteOf(snap, audio),
      mp4MB: +(blob.size / 1048576).toFixed(1),
      ...status(),
    },
  };
}

/** 저장한 파일에 소리가 없거나 부족할 때, 사용자에게 보여 줄 이유 (정상이면 null) */
function audioNoteOf(snap, { issue, silent }) {
  if (issue) return issue;
  if (!snap.audio.length) return '저장 구간에 소리가 없음';
  const covered = snap.audio.at(-1).timestamp + snap.audio.at(-1).duration - snap.audio[0].timestamp;
  if (covered < snap.duration - 2) return `소리가 일부만 있음 (${covered.toFixed(1)}초 / ${snap.duration.toFixed(1)}초)`;
  if (silent) return '최근 소리가 무음으로 들어오고 있음';
  return null;
}

/** 녹화를 시작하기 전에 알 수 있는 녹화 불가 이유 (없으면 null) */
export function precheck(video) {
  if (typeof video.requestVideoFrameCallback !== 'function' || typeof VideoEncoder === 'undefined') {
    return '이 브라우저는 영상 프레임 캡처(WebCodecs)를 지원하지 않음';
  }
  // EME로 재생 중인 영상은 프레임을 가져오면 검은 화면이거나 오류가 난다
  if (video.mediaKeys) return 'DRM(저작권 보호) 영상';
  return null;
}

/**
 * 소리 캡처 경로 고르기.
 * - Chrome: captureStream + MediaStreamTrackProcessor (AudioTrackSource)
 * - 그게 없는 Firefox: 캡처 스트림 소리 트랙 → MediaRecorder (RecorderAudioSource, Opus를 바로 받음)
 * - MediaRecorder도 없으면: Web Audio 그래프 → ScriptProcessor (ElementAudioSource)
 * path: 'auto' | 'track' | 'recorder' | 'element' (시험용으로 경로를 강제할 때)
 */
function pickAudioSource(video, path = 'auto') {
  if (path === 'auto' || path === 'track') {
    if (AudioTrackSource.isSupported(video)) return AudioTrackSource;
    if (path === 'track') return null;
  }
  if ((path === 'auto' || path === 'recorder') && RecorderAudioSource.isSupported()) return RecorderAudioSource;
  if ((path === 'auto' || path === 'element') && ElementAudioSource.isSupported()) return ElementAudioSource;
  return null;
}

/** 원본 비율을 유지하며 짧은 변을 shortSide에 맞춘 출력 크기 (짝수) */
export function outputSize(srcW, srcH, shortSide = 720) {
  if (!shortSide) return { width: even(srcW), height: even(srcH) };
  const scale = shortSide / Math.min(srcW, srcH);
  return { width: even(srcW * scale), height: even(srcH * scale) };
}

/**
 * video 하나에 붙어 계속 녹화하며 최근 N초를 링 버퍼에 담아 두는 세션.
 * 영상이 실패하면 세션 전체가 멈추고, 소리가 실패하면 영상만 계속 담는다.
 */
export class ReplaySession {
  constructor(video, cfg, { onFatal } = {}) {
    this.video = video;
    this.cfg = cfg;
    this.onFatal = onFatal;
    this.state = 'idle'; // idle → starting → recording → stopped
    this.audioError = null;
    this.stopReason = null; // stop(reason)의 이유
    this.resets = 0; // 녹화 중 버퍼를 비운 횟수 (저장 중에 비워졌는지 알려고)
    this.resetReason = null;
    this.buffer = new ReplayBuffer({
      maxSeconds: cfg.bufferSeconds,
      maxBytes: cfg.maxBufferMB * 1024 * 1024,
    });
  }

  async start() {
    if (this.state !== 'idle') return;
    this.state = 'starting';
    const { video, cfg } = this;
    const blocked = precheck(video);
    if (blocked) return this.#fatal(new UnrecordableError(blocked));
    // 녹화 중에 암호화된 스트림이 시작되면(광고 → DRM 본편 등) 멈춘다
    this.onEncrypted = () => this.#fatal(new UnrecordableError('DRM(저작권 보호) 영상'));
    video.addEventListener('encrypted', this.onEncrypted);

    // 출력 크기: 원본 비율을 유지하며 짧은 변을 outputShortSide에 맞춘다 (작으면 확대, 크면 축소).
    // 줄이거나 키우는 것은 인코더가 한다. 녹화 중에 원본 해상도가 바뀌어도 출력 크기는 그대로다 (비율이 바뀌면 늘어남).
    ({ width: this.width, height: this.height } = outputSize(video.videoWidth, video.videoHeight, cfg.outputShortSide));
    this.sourceSize = `${video.videoWidth}x${video.videoHeight}`;
    // 하드웨어 인코더는 framerate로 프레임당 비트를 정하므로 실제와 다르면 비트레이트가 그 비율만큼 어긋난다.
    // 30으로 시작하고, 실제로 더 많이 받으면 #watchFps()가 60으로 올린다 (내리지는 않는다).
    this.fps = cfg.initialFps ?? 30; // initialFps: 시험용
    this.fpsChanges = 0;
    // 비트레이트는 출력 크기에 맞춰 정한다 (720p 6Mbps 기준)
    this.bitrate = autoBitrate(this.width, this.height);
    const config = await pickAvcConfig({ width: this.width, height: this.height, bitrate: this.bitrate, framerate: this.fps });
    if (this.state !== 'starting') return; // 준비 중에 stop() 됨
    if (!config) return this.#fatal(new Error(`${this.width}x${this.height}에서 쓸 수 있는 H.264 설정이 없음`));
    this.encoderConfig = config;

    this.clock = new PlaybackClock(video);
    this.videoEncoder = new AvcEncoder({
      config,
      keyFrameInterval: cfg.keyFrameInterval,
      maxQueue: cfg.maxEncodeQueue,
      onPacket: (p) => {
        this.buffer.pushVideo(p);
        this.#alignStart();
      },
      onConfigChange: () => {
        console.log(TAG, '인코더 설정이 바뀌어 이전 영상을 버림');
        this.#reset('영상 인코더 설정이 바뀌어 이전 영상을 버림');
        this.buffer.dropVideo();
      },
      onRevive: () => this.#discardAfterReclaim('영상'),
      onError: (e) => this.#fatal(e),
    });

    this.videoSource = new VideoFrameSource(video, this.clock, {
      onFrame: (f) => {
        this.videoEncoder.encode(f);
        this.#watchFps(f.timestamp);
      },
      onError: (e) => this.#fatal(e),
    });
    const onAudioPacket = (p) => {
      this.firstAudioTs ??= p.timestamp;
      this.#alignStart();
      this.buffer.pushAudio(p);
    };
    const AudioSource = pickAudioSource(video, cfg.audioPath);
    if (AudioSource === RecorderAudioSource) {
      // 인코딩된 Opus 패킷을 바로 받으므로 소리 인코더를 따로 두지 않는다
      this.audioSource = new RecorderAudioSource(video, this.clock, {
        offsetUs: cfg.audioOffsetMs * 1000,
        onPacket: onAudioPacket,
        onError: (e) => this.#audioFail(e),
      });
      this.audioEncoder = this.audioSource.encoderView();
      this.audioSource.start();
    } else if (AudioSource) {
      this.audioEncoder = new AudioEncoderWrapper({
        bitrate: cfg.audioBitrate,
        onPacket: onAudioPacket,
        onRevive: () => this.#discardAfterReclaim('소리'),
        onError: (e) => this.#audioFail(e),
      });
      this.audioSource = new AudioSource(video, this.clock, {
        offsetUs: cfg.audioOffsetMs * 1000,
        onData: (d) => this.audioEncoder.encode(d),
        onDiscontinuity: () => this.audioEncoder.restart(),
        onError: (e) => this.#audioFail(e),
      });
      this.audioSource.start();
    } else {
      this.#audioFail(new Error('이 브라우저에는 소리 캡처 경로(MediaStreamTrackProcessor, Web Audio)가 없음'));
    }
    this.videoSource.start();
    this.state = 'recording';
    console.log(TAG, '상시 녹화 시작', `${config.codec} ${this.width}x${this.height} ${this.fps}fps ${this.bitrate / 1e6}Mbps`, video);
  }

  /** 저장 길이·메모리 상한은 녹화를 다시 시작하지 않고 바꾼다 (줄이면 다음 키프레임 때 오래된 부분을 버림) */
  setLimits({ bufferSeconds, maxBufferMB }) {
    this.cfg = { ...this.cfg, bufferSeconds, maxBufferMB };
    this.buffer.maxSeconds = bufferSeconds;
    this.buffer.maxBytes = maxBufferMB * 1024 * 1024;
  }

  /** 영상 위 표시용 간단한 상태 (자주 불리므로 가볍게) */
  brief() {
    return {
      state: this.state,
      bufferedSec: this.buffer.duration,
      targetSec: this.cfg.bufferSeconds,
      audioOk: !this.audioError && !!this.audioSource,
    };
  }

  /**
   * @param {string} [reason] 멈춘 이유 (저장하는 동안 멈추면 저장 실패 알림에 쓴다). 예: '영상 소스가 바뀜'
   * @param {{ keepBuffer?: boolean }} [opts] keepBuffer: 녹화만 멈추고 버퍼는 남긴다 (사용자가 녹화를 중단함).
   *   남긴 버퍼는 exportMp4()로 저장할 수 있고, release()로 비운다
   */
  stop(reason, { keepBuffer = false } = {}) {
    if (this.state === 'stopped') return;
    this.state = 'stopped';
    this.stopReason = reason ?? null;
    this.kept = keepBuffer && this.buffer.videoEnd !== null;
    if (this.onEncrypted) this.video.removeEventListener('encrypted', this.onEncrypted);
    this.videoSource?.stop();
    this.audioSource?.stop();
    this.clock?.dispose();
    this.videoEncoder?.close();
    this.audioEncoder?.close();
    if (!this.kept) this.buffer.clear();
  }

  /**
   * 녹화를 끝내고 버퍼를 남긴다 (사용자가 녹화를 중단함). 저장과 같은 방식으로 끝을 맞춘다:
   * 영상 입력을 먼저 멈추고 인코더에 남은 프레임을 받아 영상 끝을 정한 뒤, 소리가 그 끝까지 들어오길
   * 최대 timeoutMs 기다리고 그 뒤의 소리를 잘라 낸다. 그동안 state는 'finishing'이다.
   * @returns {Promise<void>} 끝나면 풀린다 (finished와 같음)
   */
  finish(reason, timeoutMs = 1000) {
    if (this.finished) return this.finished;
    if (this.state !== 'recording') {
      this.stop(reason);
      return (this.finished = Promise.resolve());
    }
    this.state = 'finishing';
    const resets = this.resets;
    this.finished = (async () => {
      const t0 = performance.now();
      this.videoSource?.stop();
      await this.videoEncoder.flush().catch(() => {});
      const until = this.buffer.videoEnd;
      if (until !== null && this.state === 'finishing') {
        this.finishWaitMs = await this.#waitAudio(until, Math.max(0, timeoutMs - (performance.now() - t0)), resets);
        await this.audioEncoder?.flush?.().catch(() => {});
        this.buffer.trimAudioAfter(until);
      }
      // 기다리는 동안 버퍼를 비웠으면(release, 인코더 회수 등) 남길 것이 없다
      this.stop(reason, { keepBuffer: this.state === 'finishing' && this.resets === resets });
      console.log(TAG, '녹화를 끝냄', { reason, keptSec: this.kept ? +this.buffer.duration.toFixed(2) : 0, waitMs: Math.round(performance.now() - t0) });
    })();
    return this.finished;
  }

  /** 멈춘 뒤 남겨 둔 버퍼가 있는지 (stop(reason, { keepBuffer: true }), finish()) */
  get hasKept() {
    return !!this.kept;
  }

  /** 남겨 둔 버퍼를 비운다. 끝내는 중(finish)이면 남기지 않고 바로 멈춘다 */
  release() {
    if (this.state === 'finishing') {
      this.stop('남겨 둔 녹화를 비움');
      return;
    }
    if (!this.kept) return;
    this.kept = false;
    this.#reset('남겨 둔 녹화를 비움');
    this.buffer.clear();
  }

  /** 최근 seconds초를 MP4로 묶어 돌려준다 (녹화는 계속된다). 멈춘 뒤 남겨 둔 버퍼도 저장할 수 있다 */
  async exportMp4(seconds = this.cfg.bufferSeconds) {
    const { snap, waitedMs, tracks } = await this.#take(seconds);
    return this.#pack(snap, tracks, { requestedSec: seconds, audioWaitMs: waitedMs });
  }

  /**
   * 편집 창: 지금 버퍼에 담긴 것 전체를 잡아 둔다 (녹화는 계속된다). 잡은 뒤 버퍼가 비워지거나
   * 세션이 멈춰도 잡아 둔 패킷은 그대로라 나중에 일부만 저장할 수 있다.
   * @returns {Promise<Clip>}
   *
   * @typedef {{ video: import('mediabunny').EncodedPacket[], audio: import('mediabunny').EncodedPacket[],
   *   start: number, end: number, duration: number, width: number, height: number,
   *   decoderConfig: VideoDecoderConfig, audioConfig: AudioDecoderConfig | null, audioWaitMs: number,
   *   audioCodec: string | null, audioState: { issue: string | null, silent: boolean }, status: object,
   *   export: (from: number, to: number) => Promise<{ blob: Blob, info: object, snapshot: object | null }>,
   *   markSaved?: () => void }} Clip
   *   markSaved: 다른 프레임이 이 녹화를 저장했을 때 부른다 (manager.captureClip: 남겨 둔 버퍼를 비움)
   *   video는 디코딩 순서, start·end·from·to는 절대 시각(초). export는 from 이전의 마지막 키프레임부터 to까지 MP4로 묶는다
   */
  async capture() {
    const { snap, waitedMs, tracks } = await this.#take(Infinity);
    return {
      ...snap,
      width: this.width,
      height: this.height,
      decoderConfig: tracks.video,
      audioConfig: tracks.audio, // 소리 디코더 설정 (소리가 없으면 null). 편집 창 미리보기 소리에 쓴다
      audioWaitMs: waitedMs,
      // 다른 프레임이 packSnapshot으로 직접 묶을 때 쓴다 (iframe 녹화를 받은 최상위 편집 창). 잡은 때의 값이다
      audioCodec: tracks.audioCodec,
      audioState: this.#audioState(tracks.audio),
      status: this.status(),
      export: async (from, to) => this.#pack(sliceSnapshot(snap, from, to), tracks, {
        requestedSec: +(to - from).toFixed(3),
        edited: { fromSec: +(from - snap.start).toFixed(3), toSec: +(to - snap.start).toFixed(3) },
        audioWaitMs: waitedMs,
      }),
    };
  }

  /**
   * 저장할 구간을 꺼낸다. 소리는 캡처·인코딩을 거치며 영상보다 늦게 들어오므로, 저장을 요청한 시점의 영상 끝까지
   * 소리가 들어오길 최대 1초 기다린 뒤 그 시점에서 자른다 (기다리는 동안 들어온 영상은 넣지 않는다).
   * tracks: 그때의 디코더 설정 (나중에 인코더를 새로 만들어도 꺼낸 패킷과 맞는 설정)
   */
  async #take(seconds) {
    const until = this.buffer.videoEnd;
    if (until === null) throw new Error('아직 녹화된 영상이 없음');
    // 기다리는 동안 버퍼가 비워지면(세션이 멈춤, 인코더를 새로 만듦) 잡아 둔 구간이 없어진다
    const resets = this.resets;
    const waitedMs = await this.#waitAudio(until, 1000, resets);
    this.#checkNotReset(resets);
    const snap = this.buffer.snapshot(seconds, until);
    if (!snap || !snap.video.length) throw new Error('아직 녹화된 영상이 없음');
    const audioConfig = this.audioEncoder?.decoderConfig ?? null;
    const tracks = {
      video: this.videoEncoder.decoderConfig,
      audio: audioConfig,
      audioCodec: this.audioEncoder?.codec ?? null,
    };
    return { snap, waitedMs, tracks };
  }

  #pack(snap, tracks, extra) {
    return packSnapshot(snap, tracks, { extra, audio: this.#audioState(tracks.audio), status: () => this.status() });
  }

  status() {
    const v = this.videoEncoder?.stats;
    const dur = this.buffer.duration;
    return {
      state: this.state,
      size: `${this.width}x${this.height}`,
      bitrateMbps: this.bitrate ? this.bitrate / 1e6 : null, // 인코더에 준 목표 비트레이트
      fps: this.fps ?? null, // 인코더에 준 framerate (30으로 시작, 더 많이 받으면 60)
      fpsChanges: this.fpsChanges ?? 0, // 녹화 중 framerate를 올린 횟수 (0 또는 1)
      // 버퍼에 실제로 담긴 fps. fps와 크게 다르면 actualMbps가 그 비율만큼 어긋난다
      frameVia: this.videoSource ? { ...this.videoSource.via } : null, // 새 프레임을 안 경로별 수 (Firefox raf, 그 밖 rvfc)
      capturedFps: dur > 0 ? +(this.buffer.gops.reduce((n, g) => n + g.packets.length, 0) / dur).toFixed(1) : 0,
      alignedSec: this.alignedSec ?? 0, // 소리 시작에 맞추려고 잘라 낸 영상 앞부분(초)
      sourceSize: `${this.video.videoWidth}x${this.video.videoHeight}`, // 지금 원본 해상도
      startSourceSize: this.sourceSize, // 녹화 시작 때 원본 해상도
      bufferedSec: +dur.toFixed(1),
      bufferedMB: +(this.buffer.bytes / 1048576).toFixed(1),
      // 실제 평균 비트레이트 (버퍼 기준)
      actualMbps: dur > 0 ? +((this.buffer.videoBytes * 8) / dur / 1e6).toFixed(2) : 0,
      dropped: v?.dropped ?? 0,
      videoReclaims: v?.reclaims ?? 0, // 오래 입력이 없어 브라우저가 영상 인코더를 회수한 횟수 (다음 프레임 때 새로 만듦)
      audio: this.audioError ? `실패: ${this.audioError.message}` : this.audioEncoder?.codec ?? '대기 중',
      audioStats: this.audioSource ? { ...this.audioSource.stats } : null,
      audioSource: this.audioSource?.diag() ?? null,
      audioEncoder: this.audioEncoder
        ? {
            state: this.audioEncoder.state,
            ...this.audioEncoder.stats,
            lastError: this.audioEncoder.lastError ? `${this.audioEncoder.lastError.name}: ${this.audioEncoder.lastError.message}` : null,
          }
        : null,
      bufferedAudioSec: this.buffer.audio.length
        ? +(this.buffer.audio.at(-1).timestamp - this.buffer.audio[0].timestamp).toFixed(1)
        : 0,
      clockStats: this.clock ? { ...this.clock.stats } : null,
    };
  }

  /**
   * 소리가 until(초)까지 들어오길 최대 timeoutMs 기다리고, 기다린 시간(ms)을 돌려준다.
   * 그사이 세션이 멈추거나 버퍼가 비워지면(resets가 바뀜) 바로 그만둔다 (비워진 버퍼의 audioEnd는 null이라 끝까지 기다리게 된다).
   */
  async #waitAudio(until, timeoutMs, resets) {
    const t0 = performance.now();
    // 소리를 녹화하지 않거나 아직 한 번도 안 들어왔으면 기다리지 않는다
    // 녹화를 멈춘 뒤(남겨 둔 버퍼)에는 더 들어올 소리가 없다
    const live = () => this.state === 'recording' || this.state === 'finishing';
    if (!live() || this.audioError || !this.audioSource || this.buffer.audioEnd === null) return 0;
    this.audioSource.flush?.(); // MediaRecorder 경로: 쌓인 소리를 바로 내보내게 한다
    while (performance.now() - t0 < timeoutMs && live() && this.resets === resets
      && this.buffer.audioEnd < until - 0.025) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return Math.round(performance.now() - t0);
  }

  /** 버퍼를 비우기 직전에 부른다: 저장 중이면 그 저장이 이유를 알고 실패하도록 */
  #reset(reason) {
    this.resets = (this.resets ?? 0) + 1;
    this.resetReason = reason;
  }

  /** 저장을 시작한 뒤(resets) 버퍼가 비워졌으면, 그 이유로 저장을 실패시킨다 */
  #checkNotReset(resets) {
    if (this.state === 'stopped' && !this.kept) {
      throw new Error(`저장하는 동안 녹화가 멈춤${this.stopReason ? ` (${this.stopReason})` : ''}`);
    }
    if (this.resets !== resets) {
      throw new Error(`저장하는 동안 녹화를 새로 시작함 (${this.resetReason}). 잠시 뒤 다시 저장하세요`);
    }
  }

  /**
   * 저장 구간과 관계없는 소리 상태 (audioNoteOf가 구간과 함께 본다).
   * issue: 소리를 녹화하지 못한 이유 (없으면 null), silent: 최근 소리가 무음으로 들어옴
   */
  #audioState(audioConfig) {
    const issue = (reason) => ({ issue: reason, silent: false });
    if (this.audioError) return issue(`소리 녹화 실패: ${this.audioError.message}`);
    if (!this.audioSource) return issue('이 브라우저에서는 소리를 녹화할 수 없음');
    const d = this.audioSource.diag();
    if (d.waitingGesture) return issue('소리 녹화는 페이지를 한 번 클릭하거나 키를 누른 뒤에 시작됨 (브라우저 자동 재생 정책)');
    if (!audioConfig) return issue(d.attached ? '소리 데이터가 아직 들어오지 않음' : '영상에 소리 트랙이 없음');
    return { issue: null, silent: d.recentPeak === 0 };
  }

  /**
   * 최근 1.5초 동안 실제로 받은 fps를 0.5초마다 확인해, framerate보다 20% 넘게 많이 받으면
   * framerate를 60으로 올려 인코더를 다시 설정한다. 받는 fps는 페이지가 바쁘면 아래로만 흔들리므로
   * (프레임 콜백은 새 프레임이 나올 때만 불린다) 한 번 올리면 내리지 않는다.
   * 타임스탬프는 재생 시계 기준이라 일시정지·멈춤 구간은 셈에 들어가지 않는다.
   */
  #watchFps(tsUs) {
    if (this.fps >= 60) return;
    const w = (this.fpsWindow ??= []);
    w.push(tsUs);
    while (w[0] < tsUs - 1.5e6) w.shift();
    if (tsUs - (this.lastFpsCheckUs ?? -Infinity) < 0.5e6) return;
    this.lastFpsCheckUs = tsUs;
    if (tsUs - w[0] < 1.2e6) return;
    const fps = (w.length - 1) / ((tsUs - w[0]) / 1e6);
    if (fps <= this.fps * 1.2) return;
    this.fpsChanges++;
    console.log(TAG, `받는 fps ${fps.toFixed(1)} → framerate ${this.fps} → 60, 인코더 다시 설정`);
    this.fps = 60;
    this.fpsWindow = null;
    this.encoderConfig = { ...this.encoderConfig, framerate: 60 };
    this.videoEncoder.reconfigure(this.encoderConfig);
  }

  /**
   * 첫 소리 패킷이 영상 시작보다 늦으면, 그 전 영상을 버리고 소리 시각 이후 첫 프레임을
   * 키프레임으로 만들어 영상을 거기서 다시 시작한다. 저장 파일의 앞부분에 소리 없는 구간이 생기지 않는다.
   * 인코더 지연 때문에 어느 쪽 첫 패킷이 먼저 도착할지 모르므로, 둘 다 도착한 뒤 한 번만 판단한다.
   * 소리가 더 이르면 MP4로 묶을 때 앞선 소리를 버려 맞춘다.
   */
  #alignStart() {
    if (this.aligned) return;
    const audioStart = this.firstAudioTs;
    const videoStart = this.buffer.gops[0]?.start;
    if (audioStart === undefined || videoStart === undefined) return;
    this.aligned = true;
    const lead = audioStart - videoStart;
    if (lead <= 0.01 || lead > MAX_ALIGN_SEC) return;
    this.#reset('녹화 시작 직후 영상 시작을 소리에 맞춤');
    this.buffer.alignTo(audioStart);
    this.videoEncoder.forceKeyFrom(audioStart * 1e6);
    this.alignedSec = +lead.toFixed(3);
  }

  /**
   * 회수된 인코더를 새로 만들 때 이전 녹화를 모두 버리고 새로 담는다.
   * 회수와 다음 입력 사이 시간 차가 커서, 이어 붙이면 그 사이가 어색하게 이어진다 (사용자 확인).
   */
  #discardAfterReclaim(kind) {
    console.log(TAG, `${kind} 인코더가 회수된 뒤 새로 만들어 이전 녹화를 버림`);
    this.#reset(`브라우저가 ${kind} 인코더를 회수해 새로 만듦`);
    this.buffer.clear();
    this.aligned = false;
    this.firstAudioTs = undefined;
    this.videoEncoder.forceKeyFrom(0); // 다음 프레임부터 새 GOP
  }

  #fatal(e) {
    if (this.state === 'stopped') return;
    console.error(TAG, '녹화 중단', e);
    this.stop(e?.name === 'UnrecordableError' ? e.message : `녹화 오류: ${e?.message ?? e}`);
    this.onFatal?.(e);
  }

  #audioFail(e) {
    if (this.audioError) return;
    this.audioError = e;
    console.warn(TAG, '소리 녹화 실패, 영상만 계속 녹화', e);
    this.audioSource?.stop();
  }
}
