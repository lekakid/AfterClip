// 설정 기본값과 계산 (GM API를 쓰지 않으므로 시험 페이지에서도 불러올 수 있다)
export const DEFAULTS = {
  bufferSeconds: 30, // 저장할 길이(초)
  maxBufferMB: 500, // 버퍼 메모리 상한(MB). 넘으면 오래된 부분부터 버림
  outputShortSide: 720, // 출력 해상도: 짧은 변 기준 (가로 1280x720, 세로 720x1280). 원본이 작으면 확대, 크면 축소. 0이면 원본 크기
  videoBitrate: 0, // 목표 영상 비트레이트(bps). 0이면 출력 해상도에 맞춰 자동 (autoBitrate)
  keyFrameInterval: 1, // 키프레임 강제 간격(초) = 잘라내기 오차 상한
  maxEncodeQueue: 5, // 인코더 대기열이 이보다 길면 프레임을 버림
  audioBitrate: 128_000, // 소리 비트레이트(bps)
  audioOffsetMs: 0, // 소리 싱크 보정(ms). +면 소리가 늦게, -면 빠르게
  hotkey: 'Alt+KeyS', // 저장 단축키 (ui/hotkey.js 형식). 빈 문자열이면 끔
  showOverlay: true, // 영상 위에 녹화 상태와 저장 버튼 표시
};

/** 설정 메뉴의 출력 해상도 선택지 (짧은 변) */
export const SHORT_SIDES = [480, 720, 1080, 1440, 0];

// 자동 비트레이트 기준: 720p(1280x720)에서 6Mbps. 30/60fps 모두 무난한 값 (30초 ≈ 23MB)
const BASE_BITRATE = 6_000_000;
const BASE_PIXELS = 1280 * 720;

/** 출력 크기에 맞춘 비트레이트(bps). 720p 6Mbps의 픽셀당 비트를 유지하고 0.1Mbps 단위로 맞춘다 */
export function autoBitrate(width, height) {
  return Math.max(500_000, Math.round((BASE_BITRATE * (width * height)) / BASE_PIXELS / 100_000) * 100_000);
}
