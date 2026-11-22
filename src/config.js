import { GM_getValue, GM_setValue } from '$';

export const DEFAULTS = {
  bufferSeconds: 30, // 저장할 길이(초)
  maxBufferMB: 500, // 버퍼 메모리 상한(MB). 넘으면 오래된 부분부터 버림
  outputShortSide: 720, // 출력 해상도: 짧은 변 기준 (가로 1280x720, 세로 720x1280). 원본이 작으면 확대, 크면 축소
  videoBitrate: 6_000_000, // 목표 영상 비트레이트(bps). 720p 30/60fps 모두 무난한 값 (30초 ≈ 23MB)
  keyFrameInterval: 1, // 키프레임 강제 간격(초) = 잘라내기 오차 상한
  maxEncodeQueue: 5, // 인코더 대기열이 이보다 길면 프레임을 버림
  audioBitrate: 128_000, // 소리 비트레이트(bps)
  audioOffsetMs: 0, // 소리 싱크 보정(ms). +면 소리가 늦게, -면 빠르게
};

export function loadConfig() {
  return { ...DEFAULTS, ...GM_getValue('config', {}) };
}

export function saveConfig(patch) {
  const next = { ...loadConfig(), ...patch };
  GM_setValue('config', next);
  return next;
}
