import { PlaybackClock } from './capture/clock.js';
import { VideoFrameSource } from './capture/video-source.js';
import { AudioTrackSource } from './capture/audio-source.js';
import { AvcEncoder, pickAvcConfig } from './encode/video-encoder.js';
import { AudioEncoderWrapper } from './encode/audio-encoder.js';
import { ReplayBuffer } from './ring-buffer.js';
import { muxMp4 } from './mux/mp4.js';
import { analyzePackets } from './diagnose.js';

const TAG = '[ReplayRecorder]';
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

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
    this.buffer = new ReplayBuffer({
      maxSeconds: cfg.bufferSeconds,
      maxBytes: cfg.maxBufferMB * 1024 * 1024,
    });
  }

  async start() {
    if (this.state !== 'idle') return;
    this.state = 'starting';
    const { video, cfg } = this;

    // 출력 크기: 원본 비율을 유지하며 짧은 변을 outputShortSide에 맞춘다 (작으면 확대, 크면 축소).
    // 녹화 중에 원본 화질이 바뀌어도 출력 크기는 그대로이고, 프레임만 이 크기로 맞춰 그린다.
    ({ width: this.width, height: this.height } = outputSize(video.videoWidth, video.videoHeight, cfg.outputShortSide));
    this.sourceSize = `${video.videoWidth}x${video.videoHeight}`;
    const config = await pickAvcConfig({ width: this.width, height: this.height, bitrate: cfg.videoBitrate });
    if (this.state !== 'starting') return; // 준비 중에 stop() 됨
    if (!config) return this.#fatal(new Error(`${this.width}x${this.height}에서 쓸 수 있는 H.264 설정이 없음`));
    this.encoderConfig = config;

    this.clock = new PlaybackClock(video);
    this.videoEncoder = new AvcEncoder({
      config,
      keyFrameInterval: cfg.keyFrameInterval,
      maxQueue: cfg.maxEncodeQueue,
      onPacket: (p) => this.buffer.pushVideo(p),
      onError: (e) => this.#fatal(e),
    });
    this.audioEncoder = new AudioEncoderWrapper({
      bitrate: cfg.audioBitrate,
      onPacket: (p) => this.buffer.pushAudio(p),
      onError: (e) => this.#audioFail(e),
    });

    this.videoSource = new VideoFrameSource(video, this.clock, { width: this.width, height: this.height }, {
      onFrame: (f) => this.videoEncoder.encode(f),
      onError: (e) => this.#fatal(e),
    });
    if (AudioTrackSource.isSupported(video)) {
      this.audioSource = new AudioTrackSource(video, this.clock, {
        offsetUs: cfg.audioOffsetMs * 1000,
        onData: (d) => this.audioEncoder.encode(d),
        onDiscontinuity: () => this.audioEncoder.restart(),
        onError: (e) => this.#audioFail(e),
      });
      this.audioSource.start();
    } else {
      this.#audioFail(new Error('이 브라우저에서는 소리 캡처 경로(MediaStreamTrackProcessor)가 없음'));
    }
    this.videoSource.start();
    this.state = 'recording';
    console.log(TAG, '상시 녹화 시작', `${config.codec} ${this.width}x${this.height}`, video);
  }

  stop() {
    if (this.state === 'stopped') return;
    this.state = 'stopped';
    this.videoSource?.stop();
    this.audioSource?.stop();
    this.clock?.dispose();
    this.videoEncoder?.close();
    this.audioEncoder?.close();
    this.buffer.clear();
  }

  /** 최근 seconds초를 MP4로 묶어 돌려준다 (녹화는 계속된다) */
  async exportMp4(seconds = this.cfg.bufferSeconds) {
    const snap = this.buffer.snapshot(seconds);
    if (!snap || !snap.video.length) throw new Error('아직 녹화된 영상이 없음');

    const audioConfig = this.audioEncoder.decoderConfig;
    const buffer = await muxMp4({
      video: { packets: snap.video, decoderConfig: this.videoEncoder.decoderConfig },
      audio: audioConfig && snap.audio.length
        ? { packets: snap.audio, decoderConfig: audioConfig, codec: this.audioEncoder.codec }
        : null,
    });
    const base = snap.video[0].timestamp;
    return {
      buffer,
      snapshot: {
        video: analyzePackets(snap.video, base),
        audio: analyzePackets(snap.audio, base),
      },
      info: {
        requestedSec: seconds,
        durationSec: +snap.duration.toFixed(2),
        hasAudio: !!audioConfig && snap.audio.length > 0,
        audioNote: this.#audioNote(snap, audioConfig),
        mp4MB: +(buffer.byteLength / 1048576).toFixed(1),
        ...this.status(),
      },
    };
  }

  status() {
    const v = this.videoEncoder?.stats;
    const dur = this.buffer.duration;
    return {
      state: this.state,
      size: `${this.width}x${this.height}`,
      sourceSize: `${this.video.videoWidth}x${this.video.videoHeight}`, // 지금 원본 해상도
      startSourceSize: this.sourceSize, // 녹화 시작 때 원본 해상도
      bufferedSec: +dur.toFixed(1),
      bufferedMB: +(this.buffer.bytes / 1048576).toFixed(1),
      // 실제 평균 비트레이트 (버퍼 기준)
      actualMbps: dur > 0 ? +((this.buffer.videoBytes * 8) / dur / 1e6).toFixed(2) : 0,
      dropped: v?.dropped ?? 0,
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

  /** 저장한 파일에 소리가 없거나 부족할 때, 사용자에게 보여 줄 이유 (정상이면 null) */
  #audioNote(snap, audioConfig) {
    if (this.audioError) return `소리 녹화 실패: ${this.audioError.message}`;
    if (!this.audioSource) return '이 브라우저에서는 소리를 녹화할 수 없음';
    const d = this.audioSource.diag();
    if (!audioConfig) return d.attached ? '소리 데이터가 아직 들어오지 않음' : '영상에 소리 트랙이 없음';
    if (!snap.audio.length) return '저장 구간에 소리가 없음';
    const covered = snap.audio.at(-1).timestamp + snap.audio.at(-1).duration - snap.audio[0].timestamp;
    if (covered < snap.duration - 2) return `소리가 일부만 있음 (${covered.toFixed(1)}초 / ${snap.duration.toFixed(1)}초)`;
    if (d.recentPeak === 0) return '최근 소리가 무음으로 들어오고 있음';
    return null;
  }

  #fatal(e) {
    if (this.state === 'stopped') return;
    console.error(TAG, '녹화 중단', e);
    this.stop();
    this.onFatal?.(e);
  }

  #audioFail(e) {
    if (this.audioError) return;
    this.audioError = e;
    console.warn(TAG, '소리 녹화 실패, 영상만 계속 녹화', e);
    this.audioSource?.stop();
  }
}
