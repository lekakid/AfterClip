// 설정 기본값과 계산 (GM API를 쓰지 않으므로 시험 페이지에서도 불러올 수 있다)
import { DEFAULT_FILE_NAME, normalizeFileName } from '../output/file-name.js';

export const DEFAULTS = {
  bufferSeconds: 30, // 저장할 길이(초), 최대 MAX_BUFFER_SECONDS
  maxBufferMB: 500, // 버퍼 메모리 상한(MB). 넘으면 오래된 부분부터 버림
  outputShortSide: 720, // 출력 해상도: 짧은 변 기준 (가로 1280x720, 세로 720x1280). 원본이 작으면 확대, 크면 축소. SHORT_SIDES 중 하나
  keyFrameInterval: 1, // 키프레임 강제 간격(초) = 잘라내기 오차 상한
  maxEncodeQueue: 5, // 인코더 대기열이 이보다 길면 프레임을 버림
  audioBitrate: 128_000, // 소리 비트레이트(bps)
  audioOffsetMs: 0, // 소리 싱크 보정(ms). +면 소리가 늦게, -면 빠르게
  hotkey: '', // 녹화 저장 단축키 (ui/hotkey.js 형식): 최근 N초를 바로 저장. 녹화 중인 영상 위에서만. 빈 문자열이면 끔 (기본)
  editHotkey: '', // 편집 창 단축키: 녹화를 편집 창으로 연다. 녹화 중인 영상 위에서만. 빈 문자열이면 끔 (기본)
  recordFileName: DEFAULT_FILE_NAME, // 녹화 파일 이름 틀 (output/file-name.js). '<제목>'처럼 항목을 < >로 감싼다
  saveButtonSwap: false, // 저장 버튼: false면 클릭은 바로 저장·오른쪽 클릭은 편집 창, true면 서로 바꿈
  recordHotkey: '', // 녹화 시작/중단 단축키. 마우스 아래 영상. 빈 문자열이면 끔 (기본)
  screenshotVolume: 100, // 스크린샷 셔터음 크기 0~100 (ui/shutter.js). 0이면 내지 않음 (예전 screenshotSound: false는 0으로 옮김)
  burstShutter: 'every', // 연사 셔터음 (BURST_SHUTTERS): 'every' 장마다 (기본), 'first' 처음 한 장만, 'off' 내지 않음. 크기는 screenshotVolume
  screenshotFileHotkey: 'Ctrl+KeyS', // 스크린샷을 파일로 저장하는 단축키. 영상 위에서만 브라우저의 '페이지 저장'을 가로챔. 빈 문자열이면 끔
  screenshotHotkey: 'Ctrl+KeyC', // 스크린샷을 클립보드에 복사하는 단축키. 선택한 글자가 있으면 가로채지 않음. 빈 문자열이면 끔
  screenshotStamp: '', // 스크린샷 구석에 캡쳐 시각(HH:MM:SS)을 찍을 위치 (STAMP_CORNERS 중 하나). 빈 문자열이면 찍지 않음 (기본)
  screenshotStampSource: 'video', // 찍을 캡쳐 시각 (STAMP_SOURCES): 'video' 영상 재생 위치 (기본), 'clock' 캡쳐한 때의 날짜·시계 시각, 'clock-time' 날짜를 뺀 시계 시각
  screenshotFormat: 'png', // 스크린샷 파일 유형 (SHOT_FORMATS 중 하나). 클립보드는 늘 PNG
  screenshotFileName: DEFAULT_FILE_NAME, // 스크린샷 파일 이름 틀
  screenshotAlsoFile: false, // 클립보드에 복사할 때(버튼·단축키) 같은 이미지를 파일(screenshotFormat)로도 저장
  burstEnabled: true, // 연사: 스크린샷 버튼·파일 저장 키를 길게 누르면 연사. 끄면 길게 눌러도 한 장만 찍음
  burstWhileRecording: false, // 녹화 중인 영상도 연사 (끄면 녹화 중에는 길게 눌러도 한 장만 찍음)
  screenshotButtonSwap: false, // 스크린샷 버튼: false면 클릭은 클립보드·오른쪽 클릭은 PNG 파일, true면 서로 바꿈 (예전 screenshotTarget은 버림)
  showOverlay: true, // 영상 위에 녹화 상태와 저장 버튼 표시. false면 Shift를 누른 채 영상에 마우스를 올릴 때만 (ui/overlay.js)
  showGrip: true, // 버튼 줄의 위치 손잡이 표시. false면 Shift를 누른 동안만 (ui/overlay.js)
  blockPremium: true, // 유료·멤버 전용 콘텐츠(YouTube 멤버십 등)는 녹화·스크린샷을 막는다 (record/guard.js)
  debug: false, // 디버그 모드: 저장 뒤 MP4를 다시 읽어 분석하고, 진단 로그 복사 알림을 띄운다
};

/**
 * 출력 해상도 선택지 (짧은 변). 1440p·원본 크기는 지원하지 않는다 (사용자 결정):
 * 자동 비트레이트로 버퍼가 커서(1440p 24Mbps, 4K 54Mbps) 메모리 상한에 걸려 저장 길이가 크게 줄기 때문이다.
 */
export const SHORT_SIDES = [480, 720, 1080];

/** 스크린샷 캡쳐 시각 위치 (output/screenshot.js) */
export const STAMP_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

/** 스크린샷 캡쳐 시각 기준: 영상 재생 위치·캡쳐한 때의 날짜·시계 시각·날짜를 뺀 시계 시각 (output/screenshot.js) */
export const STAMP_SOURCES = ['video', 'clock', 'clock-time'];

/** 연사 셔터음: 장마다·처음 한 장만·내지 않음 (ui/shutter.js openBurstShutter) */
export const BURST_SHUTTERS = ['every', 'first', 'off'];

/** 스크린샷 파일 유형 (output/screenshot.js SHOT_TYPES) */
export const SHOT_FORMATS = ['png', 'jpg', 'webp'];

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
  out.bufferSeconds = num(out.bufferSeconds, 'bufferSeconds', { min: MIN_BUFFER_SECONDS, max: MAX_BUFFER_SECONDS, int: true });

  // 설정 창에 없는 항목도 저장소를 직접 고치거나 값이 깨지면 이상한 값이 올 수 있다.
  // 형식이 다르면 기본값으로 되돌린다 (숫자는 숫자 문자열까지 받고 범위를 맞춘다)
  out.audioOffsetMs = num(out.audioOffsetMs, 'audioOffsetMs', { min: -2000, max: 2000, int: true });
  out.maxBufferMB = num(out.maxBufferMB, 'maxBufferMB', { positive: true }); // NaN이면 메모리 상한이 사라진다
  out.audioBitrate = num(out.audioBitrate, 'audioBitrate', { positive: true, int: true });
  out.maxEncodeQueue = num(out.maxEncodeQueue, 'maxEncodeQueue', { positive: true, int: true });
  out.screenshotVolume = num(out.screenshotVolume, 'screenshotVolume', { min: 0, max: 100, int: true });
  out.keyFrameInterval = num(out.keyFrameInterval, 'keyFrameInterval', { positive: true }); // 0이면 모든 프레임이 키프레임
  // 문자열이 아니면 설정 창의 hotkeyLabel()에서 오류가 나 창이 열리지 않는다
  for (const k of HOTKEY_KEYS) {
    if (out[k] !== '' && !(typeof out[k] === 'string' && HOTKEY_RE.test(out[k]))) out[k] = DEFAULTS[k];
  }
  // 단축키가 겹치면 HOTKEY_KEYS에서 뒤의 것을 끈다 (설정 창에서는 같은 키를 고를 수 없다)
  const used = new Set();
  for (const k of HOTKEY_KEYS) {
    if (!out[k]) continue;
    if (used.has(out[k])) out[k] = '';
    else used.add(out[k]);
  }
  if (out.screenshotStamp !== '' && !STAMP_CORNERS.includes(out.screenshotStamp)) out.screenshotStamp = DEFAULTS.screenshotStamp;
  if (!STAMP_SOURCES.includes(out.screenshotStampSource)) out.screenshotStampSource = DEFAULTS.screenshotStampSource;
  if (!BURST_SHUTTERS.includes(out.burstShutter)) out.burstShutter = DEFAULTS.burstShutter;
  if (!SHOT_FORMATS.includes(out.screenshotFormat)) out.screenshotFormat = DEFAULTS.screenshotFormat;
  for (const k of ['recordFileName', 'screenshotFileName']) out[k] = normalizeFileName(out[k]);
  for (const k of ['showOverlay', 'showGrip', 'saveButtonSwap', 'screenshotButtonSwap', 'screenshotAlsoFile', 'burstEnabled', 'burstWhileRecording', 'blockPremium', 'debug']) if (typeof out[k] !== 'boolean') out[k] = DEFAULTS[k];
  return out;
}

/** 단축키 설정 항목. 겹치면 앞의 것이 이긴다 */
const HOTKEY_KEYS = ['hotkey', 'editHotkey', 'recordHotkey', 'screenshotFileHotkey', 'screenshotHotkey'];

/**
 * 예전 버전에서 저장한 항목을 지금 항목으로 옮긴다. 저장소에 든 값(기본값과 다른 것만)을 받는다.
 * - 저장 단축키 동작(saveHotkeyAction): 편집 창으로 두었으면 쓰던 저장 단축키(예전 기본 Ctrl+S)를 편집 창 단축키로 옮기고 녹화 저장 단축키는 끈다.
 * - 셔터음 켜고 끄기(screenshotSound): 껐으면 셔터음 크기(screenshotVolume)를 0으로 둔다.
 */
export function migrateConfig(stored) {
  if (!stored || typeof stored !== 'object') return stored;
  if (!('saveHotkeyAction' in stored) && !('screenshotSound' in stored)) return stored;
  const { saveHotkeyAction, screenshotSound, ...rest } = stored;
  if (saveHotkeyAction === 'edit' && !('editHotkey' in rest)) {
    rest.editHotkey = 'hotkey' in rest ? rest.hotkey : 'Ctrl+KeyS';
    rest.hotkey = '';
  }
  if (screenshotSound === false && !('screenshotVolume' in rest)) rest.screenshotVolume = 0;
  return rest;
}

// 단축키 형식 (ui/hotkey.js): 수정 키 0개 이상 + e.code (예: 'Ctrl+KeyS', 'F9', 'Alt+Shift+Digit1')
const HOTKEY_RE = /^(?:(?:Ctrl|Alt|Shift|Meta)\+)*[A-Za-z][A-Za-z0-9]*$/;

/**
 * 숫자 설정값 보정. 숫자(또는 숫자 문자열)가 아니면 기본값.
 * @param {{ min?: number, max?: number, int?: boolean, positive?: boolean }} opts
 *   min/max: 이 범위로 맞춘다. int: 정수로 반올림. positive: 0 이하이면 기본값
 */
function num(value, key, { min = -Infinity, max = Infinity, int = false, positive = false } = {}) {
  let v = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;
  if (!Number.isFinite(v) || (positive && v <= 0)) return DEFAULTS[key];
  if (int) v = Math.round(v);
  if (positive && v <= 0) return DEFAULTS[key]; // 반올림해 0이 된 경우 (0.3 → 0)
  return Math.min(max, Math.max(min, v));
}

// 자동 비트레이트 기준: 720p(1280x720)에서 6Mbps (60fps 원본 30초 ≈ 23MB). 인코더 framerate가 늘 60이라 30fps 원본은 실제로 약 절반
const BASE_BITRATE = 6_000_000;
const BASE_PIXELS = 1280 * 720;

/** 영상 비트레이트(bps). 설정 항목은 없고 항상 출력 크기에 맞춰 정한다 (사용자 결정). 720p 6Mbps의 픽셀당 비트를 유지하고 0.1Mbps 단위로 맞춘다 */
export function autoBitrate(width, height) {
  return Math.max(500_000, Math.round((BASE_BITRATE * (width * height)) / BASE_PIXELS / 100_000) * 100_000);
}
