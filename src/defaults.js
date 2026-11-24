// 설정 기본값과 계산 (GM API를 쓰지 않으므로 시험 페이지에서도 불러올 수 있다)
export const DEFAULTS = {
  bufferSeconds: 30, // 저장할 길이(초), 최대 MAX_BUFFER_SECONDS
  maxBufferMB: 500, // 버퍼 메모리 상한(MB). 넘으면 오래된 부분부터 버림
  outputShortSide: 720, // 출력 해상도: 짧은 변 기준 (가로 1280x720, 세로 720x1280). 원본이 작으면 확대, 크면 축소. SHORT_SIDES 중 하나
  keyFrameInterval: 1, // 키프레임 강제 간격(초) = 잘라내기 오차 상한
  maxEncodeQueue: 5, // 인코더 대기열이 이보다 길면 프레임을 버림
  audioBitrate: 128_000, // 소리 비트레이트(bps)
  audioOffsetMs: 0, // 소리 싱크 보정(ms). +면 소리가 늦게, -면 빠르게
  hotkey: 'Ctrl+KeyS', // 녹화 저장 단축키 (브라우저의 '페이지 저장'을 가로챔) (ui/hotkey.js 형식). 빈 문자열이면 끔
  screenshotTarget: 'file', // 스크린샷: 'file'(PNG 파일 저장) 또는 'clipboard'(클립보드에 복사). 버튼 Ctrl+클릭은 반대
  showOverlay: true, // 영상 위에 녹화 상태와 저장 버튼 표시
  debug: false, // 디버그 모드: 저장 뒤 MP4를 다시 읽어 분석하고, 진단 로그 복사 알림을 띄운다
};

/**
 * 출력 해상도 선택지 (짧은 변). 1440p·원본 크기는 지원하지 않는다 (사용자 결정):
 * 자동 비트레이트로 버퍼가 커서(1440p 24Mbps, 4K 54Mbps) 메모리 상한에 걸려 저장 길이가 크게 줄기 때문이다.
 */
export const SHORT_SIDES = [480, 720, 1080];

/** 저장 길이 상한(초). 1080p 자동 13.5Mbps로 5분이면 약 490MB로 메모리 상한(500MB) 안에 든다 */
export const MAX_BUFFER_SECONDS = 300;
export const MIN_BUFFER_SECONDS = 5;

/**
 * 저장된 설정을 지금 지원하는 범위로 맞춘다 (예전 버전에서 고른 1440p·원본 크기, 5분 넘는 저장 길이, 없어진 비트레이트 설정 등).
 * 해상도는 지원하는 값 중 가장 가까운 것 (원본 크기(0)는 가장 큰 1080p).
 */
export function normalizeConfig(cfg) {
  // 지금 없는 항목(예전의 videoBitrate 등)은 버린다
  const out = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, k in cfg ? cfg[k] : DEFAULTS[k]]));
  if (!SHORT_SIDES.includes(out.outputShortSide)) {
    const want = Number(out.outputShortSide);
    out.outputShortSide = want > 0
      ? SHORT_SIDES.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a))
      : SHORT_SIDES.at(-1);
  }
  if (!['file', 'clipboard'].includes(out.screenshotTarget)) out.screenshotTarget = DEFAULTS.screenshotTarget;
  const sec = Number(out.bufferSeconds);
  out.bufferSeconds = Number.isFinite(sec)
    ? Math.min(MAX_BUFFER_SECONDS, Math.max(MIN_BUFFER_SECONDS, Math.round(sec)))
    : DEFAULTS.bufferSeconds;
  return out;
}

// 자동 비트레이트 기준: 720p(1280x720)에서 6Mbps. 30/60fps 모두 무난한 값 (30초 ≈ 23MB)
const BASE_BITRATE = 6_000_000;
const BASE_PIXELS = 1280 * 720;

/** 영상 비트레이트(bps). 설정 항목은 없고 항상 출력 크기에 맞춰 정한다 (사용자 결정). 720p 6Mbps의 픽셀당 비트를 유지하고 0.1Mbps 단위로 맞춘다 */
export function autoBitrate(width, height) {
  return Math.max(500_000, Math.round((BASE_BITRATE * (width * height)) / BASE_PIXELS / 100_000) * 100_000);
}
