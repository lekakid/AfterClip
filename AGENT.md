# ReplayRecorder 작업 안내

페이지의 `<video>`를 항상 녹화해 링 버퍼에 담아 두고, 요청하면 최근 N초를 MP4로 저장하는 유저스크립트.
순수 JS(UI 라이브러리 없음), Vite + vite-plugin-monkey, MP4 묶기는 Mediabunny. 진행 상황과 남은 작업은 [PROGRESS.md](PROGRESS.md).

## 규칙
- 응답, 코드 주석, 화면 문구, 커밋 메시지는 한국어로 쓴다.
- UI 라이브러리는 쓰지 않는다. 외부 의존성은 Mediabunny만 쓴다 (추가하려면 먼저 묻는다).
- 기능을 고친 뒤에는 `test/replay.html`로 재현·검증하고, 수치(길이, 빈 구간, 삐 소리 간격)로 확인한다.
- 브라우저 시험을 시작하기 전에 사용자에게 Claude 앱의 브라우저 창을 열어 달라고 먼저 요청하고, 열렸다고 하면 시작한다. 창이 숨겨져 있으면 프레임이 드물게 담겨 수치를 믿을 수 없다 (아래 참고).
- 커밋과 푸시는 요청받았을 때만 한다.

## 명령
- `npm run dev`: 개발 서버 (포트 3100). `.claude/launch.json`의 `dev` 설정과 같다.
- `npm run build`: `dist/ReplayRecorder.user.js` 생성. 빌드마다 `@version`이 `package.json 버전.YYYYMMDDHHmm`으로 올라간다 (Tampermonkey가 같은 버전이면 업데이트로 인식하지 않기 때문).
- 콘솔의 `[ReplayRecorder] 버전 …` 줄과 상태·저장 로그의 `version`으로 어느 빌드가 돌고 있는지 확인한다.

## 구조
```
src/
  main.js            진입점. 모든 프레임에서 동작. 메뉴(저장, 설정, 상태 보기, 환경 점검)는 최상위만, 설정 변경 반영, 프레임 사이 명령 통로(GM 저장소)
  frames.js          iframe 지원: iframe → 최상위 상태 보고(postMessage), 최상위 → iframe 저장·상태 명령(GM 저장소)
  app.js             사용자 기능 연결: 저장, 단축키, 영상 위 버튼, 설정 창 (GM API는 넘겨받음 → 시험 페이지에서도 사용)
  defaults.js        설정 기본값, 해상도 선택지(480/720/1080), 저장 길이 상한(5분), 비트레이트 계산(설정 없이 해상도로 정함), 예전 설정 보정 (GM API 없음)
  config.js          GM_getValue/GM_setValue로 설정 읽기·저장 (main.js 말고 '$' 모듈을 쓰는 유일한 곳)
  manager.js         녹화 대상 video 선택, 소스 교체(loadstart) 시 버퍼 비우고 새 세션
  replay-session.js  video 하나에 대한 상시 녹화 세션: 시계·캡처·인코더·링 버퍼 연결, MP4 내보내기, 상태
  ring-buffer.js     GOP 단위로 인코딩된 패킷 보관, 최근 N초 꺼내기
  capture/
    clock.js         영상·소리 공통 재생 시계 (재생 중일 때만 흐름, 멈춤 구간 잘라냄)
    video-source.js  requestVideoFrameCallback → VideoFrame, 출력 크기로 확대·축소
    audio-source.js  captureStream + MediaStreamTrackProcessor → AudioData, 트랙 전환·형식 변환·공백 채우기
    element-audio-source.js  Firefox용: createMediaElementSource + ScriptProcessor (위 클래스를 상속해 공백 채우기 등 공유)
  encode/
    video-encoder.js H.264 설정 선택, 키프레임 강제, 대기열 밀림 시 프레임 버림
    audio-encoder.js AAC(안 되면 Opus), restart(), 오류 시 자동 재시작
  mux/mp4.js         Mediabunny로 MP4 묶기 (첫 영상 키프레임을 0초로)
  exporter.js        파일 이름, 다운로드
  diagnose.js        패킷 분석, MP4 다시 읽어 검증 (진단용)
  probe.js           환경 점검 메뉴 (진단용)
  ui/layer.js        Shadow DOM + popover 최상위 층 (전체 화면 대응, 입력이 페이지로 새지 않게)
  ui/toast.js        페이지를 멈추지 않는 알림
  ui/overlay.js      영상 오른쪽 위 녹화 상태·저장·설정 버튼 (영상 위에서 마우스를 움직일 때만)
  ui/settings.js     설정 창
  ui/hotkey.js       단축키 문자열('Alt+KeyS', e.code 기준)과 전역 단축키
test/replay.html     개발 서버용 재현 시험 페이지
test/frame.html      iframe 시험: 최상위 프레임 쪽 연결만 붙이고 replay.html을 iframe으로 띄움 (파라미터는 그대로 넘김)
```

## 재현 시험 페이지
`npm run dev` 후 `http://localhost:3100/test/replay.html`을 열고 "시작"을 누른다. 90초짜리 시험 영상(화면에 시간 표시, 1초마다 0.1초 삐 소리)을 만들어 재생하고, `record`초 녹화한 뒤 최근 30초를 저장해 분석한다.

| 파라미터 | 뜻 |
|---|---|
| `record=40` | 녹화 시간(초) |
| `manager=1` | 실제 스크립트처럼 `ReplayManager`를 거친다 (소스 교체 처리 확인용) |
| `block=25&blockMs=5000` | 녹화 25초 시점에 메인 스레드를 5초 멈춤 (alert 흉내) |
| `load=250&every=400` | 400ms마다 250ms짜리 긴 작업 (YouTube 같은 무거운 페이지 흉내) |
| `switchAt=20&switchRate=44100&switchCh=2` | 20초 시점에 소리 형식이 다른 영상으로 소스 교체 |
| `gapAt=20&gapSec=5` | 20초 시점에 소리만 5초 끊김 |
| `ui=1` | 영상 위 버튼·단축키·설정 창까지 붙임 (`manager=1` 포함). 자동 저장하지 않으므로 버튼·단축키·`window.__app.save()`로 저장 |
| `audio=element` | Firefox용 소리 경로(Web Audio)를 Chromium에서 강제 |
| `drm=1` | Clear Key MediaKeys를 붙여 DRM 영상 흉내 (녹화 불가 표시 확인, `ui=1`과 함께) |
| `cross=1` | 개발 서버 `/__clip`에 올려 다른 출처(localhost ↔ 127.0.0.1)에서 재생 → 교차 출처 영상 |
| `child=1` | iframe 안에서 최상위의 명령을 받음 (`test/frame.html`이 붙여 줌, `ui=1` 포함) |

결과는 `window.__result`(저장 정보, 패킷 분석, MP4 재분석)와 `await window.__beeps()`(디코딩한 소리의 삐 소리 개수와 간격. `oddIntervals`가 비어 있으면 정상), `await window.__sync()`(배경색이 바뀌는 시각과 삐 소리 시작의 차이, +면 소리가 늦음)로 확인한다.
iframe 시험은 `test/frame.html?record=15`에서 iframe 안의 "시작"을 누르고, 최상위에 초점을 둔 채 Alt+S → iframe의 `__result` 확인.
테스트 페이지에서는 GM API가 없으므로 `ReplayManager`에 `getConfig`를 넣어 준다.

## 꼭 알아야 할 브라우저 동작 (실험으로 확인함)
- **Chrome AAC 인코더는 입력 타임스탬프를 무시하고 샘플 수로만 시간을 매긴다.** 소리가 빠지면 뒤 소리가 앞당겨진다. 그래서 인코더 입력은 항상 빈틈없이 이어야 하고, 공백은 무음 샘플로 채운다.
- **MP4 소리 트랙은 빈 구간을 표현하지 못한다.** 패킷 타임스탬프에 공백을 두면 묶을 때 사라져 뒤 소리가 앞당겨진다.
- **`MediaStreamTrackProcessor`의 기본 대기열은 약 10조각(200ms)이다.** 페이지의 긴 작업 동안 오래된 소리 조각이 조용히 버려지므로 `maxBufferSize`를 크게(500) 준다.
- **도착 시각으로 소리 위치를 정하면 안 된다.** 메인 스레드 상태에 따라 수백 ms씩 흔들린다.
- **44.1kHz 캡처 트랙은 512샘플(11.6ms) 조각에 20ms 단위로 끊긴 타임스탬프가 붙어** 조각마다 ±20ms씩 흔들린다. 소리 위치는 받은 샘플 수로 이어 가고, 타임스탬프는 60ms 넘게 벌어질 때만 빠진 구간으로 본다.
- **video 소스가 바뀌면 `captureStream` 스트림에 새 소리 트랙이 추가되고, 이전 트랙은 `live`인 채 데이터만 끊긴다.** 새 트랙이 생기면 갈아타야 한다. 캡처 트랙의 샘플레이트는 원본을 따른다 (44.1kHz 소스면 44.1kHz).
- **`alert()`는 메인 스레드를 막아 녹화를 끊는다.** 알림은 `ui/toast.js`를 쓴다.
- **Claude 앱 브라우저 창이 숨겨져 있으면** 프레임 콜백이 드물게 와서(30초에 100여 장) 화면 갱신·CSS 전환도 멈춘다. 프레임 수·fps 관련 수치는 창이 보일 때 잰다.
- **YouTube는 Trusted Types를 써서 `innerHTML` 대입이 막힌다.** DOM은 `createElement`로 만든다.
- **YouTube는 페이지 CSP 때문에 blob URL로 AudioWorklet 모듈을 불러올 수 없다.**
- **`captureStream` 소리는 요소의 볼륨·음소거가 적용되기 전 소리다.** 음소거나 볼륨 0.2에서도 원래 크기로 녹화된다 (시험 페이지에서 확인). Web Audio 경로(`createMediaElementSource`)는 적용된 뒤 소리라 음소거하면 무음.
- **ScriptProcessor(Web Audio 경로)는 메인 스레드에서 두 버퍼를 번갈아 쓴다.** 조각이 짧으면(2048) 250ms짜리 긴 작업마다 소리가 덮어써져 사라진다 → 최대 16384.
- **Chromium의 ScriptProcessor는 받은 샘플이 `playbackTime`보다 초당 약 5ms 모자란다.** 빈 구간 판정을 60ms로 두면 싱크가 톱니처럼 어긋나므로 이 경로는 5ms.
- **`createMediaElementSource`는 요소마다 한 번만 되고, 연결한 뒤에는 그 요소 소리가 항상 그 그래프를 거친다.** AudioContext가 멈춘 상태에서 연결하면 원래 소리가 끊긴다.
- 1080p 하드웨어 H.264(`avc1.640033`)는 설정 비트레이트를 거의 그대로 따른다 (8Mbps 설정 → 실측 7.83Mbps).

## 설계 요점
- 영상과 소리는 같은 `PlaybackClock`을 쓴다. 이 시계는 일시정지·버퍼링·탐색·탭 숨김 중에는 멈춘다. 100ms마다 스스로 확인해서, 300ms 넘게 확인하지 못했으면 그 구간을 잘라낸다. 소리는 잘라낸 길이만큼 뒤이어 들어오는 소리를 버린다.
- 링 버퍼는 키프레임 단위(GOP)로 버리므로 꺼낸 데이터는 항상 키프레임으로 시작한다. 키프레임은 1초마다 강제한다.
- 출력 해상도는 세션 시작 때 정한다 (짧은 변 `outputShortSide`). MP4 영상 트랙 하나에서 해상도를 바꾸기 어려우므로, 원본 화질이 바뀌어도 프레임을 그 크기로 맞춰 그린다.
- 소리 형식(샘플레이트·채널)은 세션의 첫 소리로 고정하고, 다른 형식은 `FormatConverter`로 변환한다.
- 영상 실패는 세션 전체를 멈추고, 소리 실패는 영상만 계속 녹화한다. 저장 결과의 `info.audioNote`에 소리가 없거나 부족한 이유가 담긴다.
