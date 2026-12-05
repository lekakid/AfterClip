import { muxMp4 } from './mp4.js';
import { analyzePackets } from '../output/diagnose.js';

/**
 * 꺼낸 구간(snapshot 모양)을 MP4로 묶고 저장 정보를 만든다. 세션이 없어도 된다 (iframe 녹화를 받은 최상위 편집 창).
 * @param {{ video: object[], audio: object[], duration: number }} snap
 * @param {{ video: VideoDecoderConfig, audio: AudioDecoderConfig | null, audioCodec: string | null }} tracks
 * @param {{ extra: object, audio: { issue: string | null, silent: boolean }, status: () => object, dropAudio?: boolean }} about
 *   extra: 저장 정보 앞에 붙일 값, audio: 소리 상태(ReplaySession #audioState), status: 세션 상태,
 *   dropAudio: 소리 트랙을 빼고 묶는다 (편집 창 "소리 빼기"). 소리가 없다는 알림(audioNote)도 내지 않는다
 */
export async function packSnapshot(snap, tracks, { extra, audio, status, dropAudio = false }) {
  if (dropAudio) {
    snap = { ...snap, audio: [] };
    tracks = { ...tracks, audio: null };
  }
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
      audioDropped: dropAudio, // 사용자가 소리를 빼고 저장함
      audioNote: dropAudio ? null : audioNoteOf(snap, audio),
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
