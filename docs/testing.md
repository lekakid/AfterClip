# 시험

기능을 고친 뒤 재현·검증하는 방법. 잰 수치 중 브라우저 동작이나 되풀이될 현상의 근거만 [TESTLOG.md](../TESTLOG.md)에 남긴다 (기준은 [AGENTS.md](../AGENTS.md) "문서 갱신").

**Claude 앱(데스크톱)의 브라우저 창에서는 시험하지 않는다.** 시험은 모두 설치된 Chrome·Firefox를 `puppeteer-core`로 띄워 직접 잰다.

## 처음 준비 (클론한 뒤)

1. Node.js와 pnpm(`package.json`의 `packageManager` 버전. `corepack enable`로 맞출 수 있다)을 준비하고 `pnpm install`을 한다. 여기까지 하면 `pnpm dev`·`pnpm dev:test`와 [재현 시험 페이지](#재현-시험-페이지)를 브라우저에서 바로 쓸 수 있다
2. 자동 측정(puppeteer)·Tampermonkey 시험에는 Chrome·Firefox가 필요하다. `pnpm browser:setup --check`로 찾은 실행 파일·창 위치·프로필 상태를 본다
   - 이 PC에 맞출 값은 `tools/.env`에 적는다. `tools/.env.example`을 같은 폴더에 `.env`로 복사해 필요한 줄만 푼다 (`tools/.env`는 git에 올리지 않음). 시험 도구가 시작할 때 `tools/env.mjs`가 읽는다
     - 셸에서 준 환경 변수가 먼저고, 워크트리에서는 그 작업 폴더의 `tools/.env` → 메인 작업 폴더의 `tools/.env` 순으로 읽는다. 그래서 워크트리마다 `tools/.env`를 만들지 않아도 된다 (`AFTERCLIP_DEV_PORT`만은 메인 작업 폴더에서 가져오지 않음)
   - 실행 파일은 흔한 설치 위치(Windows `Program Files`·`LOCALAPPDATA`, macOS `/Applications`, 리눅스 `PATH`)에서 찾는다. 못 찾으면 `AFTERCLIP_CHROME`·`AFTERCLIP_FIREFOX`로 경로를 준다
   - 시험 창은 기본으로 주 모니터 왼쪽 위(x=0, y=0, 1600×1000)에 뜬다. 다른 모니터에 띄우려면 `AFTERCLIP_WINDOW="x,y[,너비,높이]"`로 정한다
   - 그 밖에 `AFTERCLIP_PROFILES`(프로필 폴더), `AFTERCLIP_DEV_PORT`(시험 서버 포트). 한 번만 쓰는 `AFTERCLIP_LOCK_STEAL`·`RR_NO_FISSION`은 `tools/.env`에 두지 않고 명령에 붙인다
3. `pnpm browser:setup`(한쪽만이면 `--chrome`·`--firefox`)으로 Tampermonkey 전용 프로필을 만든다. 시험 브라우저를 띄워 설치 페이지를 열어 주고, 사람이 아래를 누를 때까지 기다린다 (단계마다 최대 10분)
   - Chrome: 웹 스토어 "Chrome에 추가" → 확장 세부정보 "사용자 스크립트 허용"
   - Firefox: AMO "Firefox에 추가"와 권한 허용
   - 두 브라우저 모두 Tampermonkey 대시보드 → 설정 → 설정 모드 "상급자" → "사이트에 만약 콘텐츠 보안 정책(CSP)가 있다면 거기에 Tampermonkey 추가"를 "Remove entirely"로 바꾼다 (자동 확인은 하지 않음. 아래 "시험 서버" 참고)
4. `pnpm dev:test`를 띄우고 `pnpm build:debug` → `pnpm browser:install`(Firefox는 `--firefox`)로 스크립트를 설치하면 아래 시험을 모두 쓸 수 있다

- `tools/browser/meter.ps1`(소리 크기)과 시험 브라우저 프로세스 정리의 Windows 경로는 PowerShell을 쓴다. 다른 OS에서는 `pkill -f <프로필 경로>`로 정리하고, 소리 크기 측정은 쓸 수 없다
- 시험 브라우저는 디버그 포트 9333(Chrome)·9334(Firefox)를 쓴다. 다른 프로그램이 쓰고 있으면 비운다

## 시험 서버 (`pnpm dev:test`)

`pnpm dev`(포트 3100)는 사용자가 직접 띄우는 서버라 에이전트는 끄거나 시험에 쓰지 않는다. 시험은 `pnpm dev:test`로 띄운 서버로 한다.

- 3101부터 빈 포트를 골라 띄우고 포트를 `node_modules/.cache/afterclip-dev-test.json`에 적는다 (`tools/dev-test.mjs`. `status`, `stop`은 `pnpm dev:test:stop`). 시험할 때는 백그라운드로 띄우고, 시험 도구(`tools/browser/profiles.mjs`의 `devPort`·`devOrigin`)가 이 작업 폴더에서 띄운 포트를 읽어 쓴다
- 시험 서버가 없으면 시험 도구는 오류를 내고 멈춘다 (사용자 서버나 다른 작업 폴더의 서버에 붙지 않게). 의존성 캐시는 `node_modules/.vite-test`로 사용자 서버와 나눈다. 포트를 정해 쓰려면 `AFTERCLIP_DEV_PORT` (3100은 받지 않음). 아래에서 `<시험 서버>`는 `http://localhost:<이 포트>`다
- 개발 서버 설치본: `http://127.0.0.1:<시험 서버 포트>/__vite-plugin-monkey.install.user.js`(`install-script.mjs --dev`)
  - 시험 서버를 다른 포트로 다시 띄웠으면 다시 설치한다. Tampermonkey의 스크립트가 페이지에 `<script type=module>`로 개발 서버의 `src/main.js`를 끼워 넣어, 한 번 설치하면 빌드·재설치 없이 고친 코드가 돈다
  - `src`를 고치면 **페이지를 새로 고친다** (`main.js`의 `import.meta.hot.decline()`. 녹화 중인 인코더·캡처 트랙·Web Audio 그래프(`createMediaElementSource`는 요소마다 한 번)를 새 코드로 옮길 수 없어 모듈만 바꿔 끼우지 않음)
  - 이름·namespace가 같아(`server.prefix: false`) 설치한 빌드를 덮어쓴다. 시험이 끝나면 시험 서버를 내리기 전에 `pnpm build:debug` → `install-script.mjs`로 디버그 빌드를 다시 설치해 둔다 (다른 시험이 YouTube 등에서 스크립트를 기대함. 순서는 [parallel-work.md](parallel-work.md) "작업 하나를 마칠 때")
  - 코드가 Tampermonkey 샌드박스가 아니라 **페이지 문맥**에서 돈다. GM API는 설치본이 `document['__monkeyWindow-<머리글 해시>']`에 넘긴 샌드박스 창에서 `$` 모듈이 꺼내 쓴다 (Chrome·Firefox 모두 저장소 읽기·쓰기·변경 알림·메뉴·클립보드 확인). 그래서 개발 서버는 머리글 버전을 `<package.json 버전>.0`으로 고정한다 (서버를 켤 때마다 버전이 바뀌면 설치본과 해시가 어긋나 `GM_*`가 `undefined`). 같은 이유로 `noCacheMonkeyClient`가 `$` 모듈을 `no-cache`로 내보낸다 (Vite 기본 `immutable`이면 옛 해시의 모듈이 캐시에 남음). `userscript.meta.js`를 바꾸면 다시 설치한다
  - **페이지 CSP가 있는 사이트(YouTube·임베드 포함)에서는 Tampermonkey 상급자 설정 "사이트에 만약 콘텐츠 보안 정책(CSP)가 있다면 거기에 Tampermonkey 추가"가 "Remove entirely"여야 개발 서버 설치본이 돈다** (Chrome·Firefox. "자동"이면 CSP가 `127.0.0.1:<포트>` 모듈을 막는다). 이 값은 나중에 "자동"으로 돌아가 있을 때가 있으므로, 막히면 먼저 이 값을 확인한다. Chrome 콘솔에 모듈마다 "Unsafe attempt to load URL … Domains, protocols and ports must match" 오류가 찍혀도 모듈은 불러와 돈다

## 재현 시험 페이지

`pnpm dev:test` 후 `<시험 서버>/test/replay.html`을 열고 "시작"을 누른다. 90초짜리 시험 영상(화면에 시간 표시, 1초마다 0.1초 삐 소리)을 만들어 재생하고, `record`초 녹화한 뒤 최근 30초를 저장해 분석한다.

| 파라미터                                  | 뜻                                                                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record=40`                               | 녹화 시간(초)                                                                                                                                                                |
| `fps=60&clip=40`                          | 시험 영상 fps(기본 30). 60fps는 만드는 데 오래 걸리므로 영상 길이(`clip`, 기본 90초)를 줄인다                                                                              |
| `src=1080`, `src=2160&clip=20&loop=1`     | 시험 영상 세로(기본 360, 가로는 16:9). 큰 영상의 스크린샷·녹화 부하를 볼 때 `noise=1`과 함께. 4K 노이즈 영상은 길면 메모리가 모자라 짧게 만들어 반복 |
| `manager=1`                               | 실제 스크립트처럼 `ReplayManager`를 거친다 (소스 교체 처리 확인용)                                                                                                           |
| `block=25&blockMs=5000`                   | 녹화 25초 시점에 메인 스레드를 5초 멈춤 (alert 시뮬레이션)                                                                                                                   |
| `load=250&every=400`                      | 400ms마다 250ms짜리 긴 작업 (YouTube 같은 무거운 페이지 시뮬레이션)                                                                                                          |
| `switchAt=20&switchRate=44100&switchCh=2` | 20초 시점에 소리 형식이 다른 영상으로 소스 교체                                                                                                                              |
| `gapAt=20&gapSec=5`                       | 20초 시점에 소리만 5초 끊김                                                                                                                                                  |
| `ui=1`                                    | 영상 위 버튼·단축키·설정 창까지 붙임 (`manager=1` 포함). 자동 저장하지 않으므로 버튼·단축키·`window.__app.save()`로 저장. 스크린샷은 내려받지 않고 `window.__shots`에 기록(파일 이름 `name`, 파일 유형을 가릴 첫 12바이트 `magic` 포함. iframe 시험의 최상위 `__topDownloads`도 같음), 녹화 MP4 파일 이름은 `window.__savedNames`. 편집 창은 `window.__app.edit()`, 조작은 `window.__app.editor`(`setRange`·`setDropAudio`·`setVolume`·`toggleMute`·`seek`·`play`·`save`·`state`. `state.audio`에 미리보기 `volume`·`muted`·`gain`) |
| `mode=manual`                             | (`manager=1`) 수동 사이트처럼 녹화 대기로 시작. 시작/중단은 버튼·`window.__app.toggle()`. 없으면 자동 (예전 시험 그대로)                                                       |
| `audio=recorder`                          | Firefox 기본 소리 파이프라인(캡처 트랙 → MediaRecorder)을 Chromium에서 강제. Chromium에서 잰 싱크(40초 녹화 +8ms)는 Firefox 수치를 대신하지 못한다 (실제로는 쓰지 않는 조합) |
| `muted=1`                                 | 요소를 음소거한 채 녹화 (음소거해도 원래 소리가 녹음되는지)                                                                                                                  |
| `audio=element`                           | 폴백 소리 파이프라인(Web Audio → ScriptProcessor)를 강제. 녹화 초반 몇 초는 싱크가 흔들리므로 `record=40` 이상으로 잰다                                                      |
| `drm=1`                                   | Clear Key MediaKeys를 붙여 DRM 영상 시뮬레이션 (녹화 불가 표시 확인, `ui=1`과 함께)                                                                                          |
| `premium=1`                               | 영상을 YouTube 시청 페이지 구조(`ytd-watch-flexy` > `#movie_player`, 제목 줄 멤버십 배지)에 넣어 유료·멤버 전용 영상 흉내 (`guard.js`의 YouTube 판별 그대로, `manager=1`·`ui=1`과 함께). `window.__premium(false/true)`로 배지만 떼고 다는 페이지 안 이동 흉내, `premium=0`이면 배지 없이 시작 |
| `premiumApi=MEMBER_ONLY`                  | 사이트 API로 판별하는 사이트 흉내: 치지직 다시보기 주소로 판별하고 API 응답(`membershipBenefitType`)은 300ms 뒤 흉내 낸 값으로 (`manager=1`·`ui=1`과 함께). `window.__premiumApi('NONE')`으로 응답 값을 바꾸고 받아 둔 결과를 비움, 받은 횟수 `window.__premiumApiCalls` |
| `cross=1`                                 | 개발 서버 `/__clip`에 올려 다른 출처(localhost ↔ 127.0.0.1)에서 재생 → 교차 출처 영상                                                                                        |
| `short=1080&buffer=120&loop=1`            | 출력 해상도(짧은 변)·저장 길이(초)를 정하고 시험 영상을 반복 재생 (긴 녹화의 저장 메모리·시간 측정용, `noise=1`과 함께 쓰면 비트레이트를 다 씀) |
| `passive=1`                               | (`test/frame.html`) 최상위를 지원 사이트가 아닌 페이지처럼: 녹화·버튼 없이 iframe만 돕는다 (`window.__topConnects`)                                                          |
| `noclip=1`                                | (`test/frame.html`) iframe의 클립보드 쓰기를 권한 정책으로 막음 (allow 속성이 없는 교차 출처 iframe 흉내, 최상위 대행 확인)                                                  |
| `child=1`                                 | iframe 안에서 최상위의 명령을 받음 (`test/frame.html`이 붙여 줌, `ui=1` 포함)                                                                                                |

`test/embed.html`은 위 시험 페이지와 달리 스크립트를 삽입하지 않는다. Tampermonkey에 설치한 빌드가 실제로 돌 때 쓴다 (localhost 최상위 + YouTube iframe, `?v=영상ID`). 아래 "Tampermonkey 실제 환경 시험"의 `check-embed.mjs` 참고. 기본 영상은 긴 영상(`aqz-KE-bpKQ`. 19초 영상은 끝나면 YouTube가 영상을 화면 밖으로 옮겨 시험이 실패).

편집 창 미리보기는 `window.__previewColor()`(미리보기 배경색)와 `await window.__mp4Colors(초 목록)`(저장본 배경색)를 같은 프레임끼리 비교해 확인한다 (미리보기 시각 − 구간 시작 = 저장본 시각).
미리보기 소리는 `editor.player.audio.out`(GainNode) 뒤에 AudioWorklet을 붙여 삐 소리 시작을 `run.from + (currentTime − run.startAt)`으로 클립 시각에 옮기고, 구간 전체를 저장한 뒤 `await window.__beepTimes()`(저장본 삐 소리 시각)와 비교한다. ScriptProcessor로 엿들으면 Chromium에서 `playbackTime`이 약 65ms 어긋나 쓸 수 없다. 영상이 소리 시계를 따라가는지는 `editor.player.stats.lagMs`(그린 프레임이 재생 시각보다 늦은 정도)로 본다.
결과는 `window.__result`(저장 정보, 편집 창에서 저장하면 `info.edited`, 패킷 분석, MP4 재분석)와 `await window.__beeps()`(디코딩한 소리의 삐 소리 개수와 간격. `oddIntervals`가 비어 있으면 정상), `await window.__sync()`(배경색이 바뀌는 시각과 삐 소리 시작의 차이, +면 소리가 늦음)로 확인한다.
iframe 시험은 `test/frame.html?record=15`에서 iframe 안의 "시작"을 누르고, 최상위에 포커스를 두고 마우스는 iframe 영상 위에서 녹화 저장 단축키(기본 꺼짐. `window.__top.applyConfig({ ...window.__top.config, hotkey: 'Alt+KeyQ' })`로 켬) → iframe의 `__result` 확인. Ctrl+S는 스크린샷 파일이라 최상위 `window.__topSelfSaves`가 는다 (최상위 앱이 직접 내려받은 횟수. 최상위 편집 창 저장도 센다). iframe 영상 위 설정 버튼은 최상위에 창을 띄운다 (`window.__topSettingsOpened`). iframe의 `window.__app.edit()`은 최상위에 편집 창을 띄우고(`window.__topEditorOpened`, 조작은 최상위 `window.__top.editor`), 저장은 최상위가 하고 결과는 iframe의 `__result`(최상위가 알린 저장 정보와 MP4 분석), 파일은 최상위 `window.__topDownloads`. 최상위가 묶은 MP4는 `test/frame.js`가 iframe의 `#out`에 넣어 주므로 iframe의 `__beeps()`·`__sync()`로 잰다.
테스트 페이지에는 GM API가 없으므로 `app.js`에는 GM API 대용을, `ReplayManager`에는 `getConfig`를 넣어 준다.
시험 영상의 소리는 AAC로 만들고, 인코딩할 수 없으면(Firefox) Opus로 만든다.
MP4 먹싱의 GOP 보정은 `await (await import('/test/mux-gop.js')).run()`로 따로 시험한다 (Firefox B-프레임 시뮬레이션).

## 실제 브라우저 시험 (Firefox·Chrome)

브라우저 시험은 모두 설치된 Firefox·Chrome을 `puppeteer-core`로 새 프로필로 띄워 시험 페이지를 돌린다.

- 공통
  - Firefox·Chrome 동작은 사용자에게 수치를 부탁하지 않고 직접 잰다
  - `puppeteer-core`는 이 저장소의 `devDependencies`다. scratchpad에서 짠 스크립트는 `createRequire('<작업 폴더>/')('puppeteer-core')`로 불러오고, 도구는 `<작업 폴더>/tools/browser/*.mjs`를 절대 경로(`pathToFileURL`)로 import한다. `<작업 폴더>`는 지금 세션의 작업 폴더(워크트리)다. 다른 작업 폴더의 도구를 부르면 그쪽 시험 서버·잠금을 쓰게 된다
  - 시험 페이지 주소는 `profiles.mjs`의 `devOrigin()`(교차 출처는 `devOrigin('127.0.0.1')`)으로 얻는다. 포트를 적어 넣지 않는다
  - 실행 전 이 작업 폴더의 시험 서버(`pnpm dev:test`)가 켜져 있어야 하고, 시험 중에는 띄운 창이 가려지지 않아야 한다
  - 시험 중 상태(`#status`)를 주기적으로 출력하고, 진행이 멈추면 스스로 끝내게 짠다
  - 사용자가 평소 쓰는 Firefox·Chrome 프로필은 건드리지 않는다. 남은 프로세스를 정리할 때 시험용으로 띄운 프로필 것만 본다
  - 창은 `profiles.mjs`의 `WINDOW`(`AFTERCLIP_WINDOW`, 위 "처음 준비") 자리에 띄우고, 띄운 뒤 `screenX`가 `WINDOW.x`인지 확인한다. `tools/browser/` 스크립트도 이 위치로 띄운다
  - 실행 파일은 `profiles.mjs`의 `browserPath('chrome' | 'firefox')`로 얻는다. 경로를 적어 넣지 않는다
- Firefox (WebDriver BiDi)
  - Firefox 동작(싱크, fps, 소리 파이프라인)을 잴 때 쓴다
  - `puppeteer.launch({ browser: 'firefox', executablePath: browserPath('firefox'), headless: false, userDataDir, defaultViewport: null, extraPrefsFirefox: { ...QUIET_FIREFOX_PREFS, 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } })` (Firefox 160. `extraPrefsFirefox`는 자동 재생 허용. `QUIET_FIREFOX_PREFS`(`profiles.mjs`)는 작업 표시줄 고정·기본 브라우저 안내(Windows 알림 포함)를 끈다)
  - 창 위치 실행 옵션이 없으므로, 새 프로필 폴더에 `xulstore.json`을 `JSON.stringify(firefoxXulstore())`(`profiles.mjs`)로 써 두고 `userDataDir`로 넘긴다
  - **`puppeteer.launch`로 띄운 Firefox는 `requestFullscreen()`이 거부된다** (`document.hasFocus()`가 false. OS 전경 창으로 올리거나 `focusmanager.testmode`를 꺼도 같음). 같은 까닭으로 키 입력(`page.keyboard`의 Space·Enter로 단추·체크박스 누르기)이 먹지 않고, 화면 갱신이 거의 멈춰 CSS transition·`requestAnimationFrame`이 돌지 않는다 (펼침 애니메이션이 중간 없이 끝 값으로 보임). 애니메이션은 Chrome이나 헤드리스 Firefox(`headless: true`)로 잰다. 전체 화면 시험은 `tools/browser/firefox.mjs`의 `start()`·`connect()`로 전용 프로필에서 하고, 버튼을 붙여 `click()`으로 요청한다 (Chrome은 `page.bringToFront()` 뒤 같은 방법으로 됨). CDP·BiDi의 Escape 입력은 전체 화면을 풀지 못하므로 해제는 `document.exitFullscreen()`으로 재현한다
- Chrome
  - Chrome 동작(기본 소리 파이프라인, 길이·빈 구간·삐 소리 간격, 실제 전체 화면, `framerate` 관련 비트레이트)을 잴 때 쓴다
  - `puppeteer.launch({ executablePath: browserPath('chrome'), headless: false, defaultViewport: null, args })`, `args`에 `--autoplay-policy=no-user-gesture-required`와 `...chromeWindowArgs()`(`profiles.mjs`)

## Tampermonkey 실제 환경 시험 (Chrome·Firefox 전용 프로필)

빌드한 유저스크립트를 실제 사이트에서 Tampermonkey로 돌려 볼 때 쓴다. 도구 스크립트는 저장소의 `tools/browser/`에, 프로필(브라우저 데이터)은 용량이 커서 저장소 밖 `~/.browser-test-profiles/afterclip/`에 둔다 (`root.mjs`의 `ROOT`, 환경 변수 `AFTERCLIP_PROFILES`로 바꿀 수 있다). 이 작업 폴더의 시험 서버(`pnpm dev:test`)가 켜져 있어야 스크립트를 설치할 수 있다. 명령은 저장소 루트에서 `node tools/browser/<스크립트>` 또는 `pnpm browser:chrome|firefox|install|check|stop|setup <인자>`로 실행한다.

- 프로필 `afterclip/chrome/`, `afterclip/firefox/`: 전용 프로필. Tampermonkey는 `pnpm browser:setup`(위 "처음 준비")으로 사람이 직접 눌러 설치하고 프로필에 남는다. 프로필이 없거나 지웠으면 사용자에게 `pnpm browser:setup`을 부탁해야 한다. Firefox 프로필의 `user.js`(자동 재생 허용 등)와 `xulstore.json`(창 위치)은 `firefox.mjs`가 띄울 때마다 다시 쓴다
- `tools/browser/` 스크립트
  - `node tools/browser/chrome.mjs start [url...]` / `status`(탭·잠금) / `stop`: chrome.exe를 직접 띄우고 디버그 포트 9333으로 연결한다 (puppeteer.launch의 기본 옵션 `--disable-extensions`가 확장을 끄기 때문)
  - `node tools/browser/firefox.mjs start [url...]` / `status`(탭·잠금) / `stop` / `restart`: firefox.exe(`-no-remote -profile`)를 직접 띄우고 WebDriver BiDi 포트 9334로 연결한다. `stop`은 명령줄에 이 프로필 경로가 있는 프로세스만 끝낸다
  - `node tools/browser/setup.mjs [--check | --chrome | --firefox]`: 프로필 준비 (위 "처음 준비"). `--check`는 브라우저를 띄우지 않고 실행 파일·창 위치·Tampermonkey 설치 여부만 보여 준다
  - `node tools/browser/stop.mjs [--chrome | --firefox] [--force]`: 시험 브라우저를 닫는다 (기본은 둘 다, 꺼져 있으면 건너뜀, 다른 작업 폴더가 잠금을 잡았으면 `--force` 없이는 건너뜀)
  - `node tools/browser/install-script.mjs [--firefox] [--dev] [url]`: Tampermonkey에 스크립트를 설치·업데이트한다 (두 브라우저 모두 설치 버튼까지 누름, 사용자 확인 불필요). 기본은 이 작업 폴더에서 빌드한 디버그 빌드(`<시험 서버>/dist/AfterClip.debug.user.js`). 빌드한 뒤 다시 실행한다. 배포 빌드는 `<시험 서버>/dist/AfterClip.user.js`, `--dev`는 개발 서버 설치본(버전 `….0`). 다른 작업 폴더가 잠금을 잡고 있으면 설치하지 않는다
  - 개발 서버 설치본이 https 사이트에서 `127.0.0.1`을 부르므로 시험 프로필은 로컬 네트워크 접근 검사를 끈다 (`chrome.mjs` `--disable-features=LocalNetworkAccessChecks`, `firefox.mjs` `network.lna.*`)
  - `node tools/browser/check-site.mjs [--firefox] [--keep] [url] [초]`: 지원 사이트를 열어 `[AfterClip]` 콘솔 로그와 video 상태를 출력한다. 끝나면 연 탭을 치운다 (`--keep`이면 남김)
  - `node tools/browser/check-embed-shot.mjs`: `test/embed.html`(Chrome)에서 YouTube iframe 영상 위 스크린샷 버튼과 iframe 초점 Ctrl+C가 클립보드에 이미지를 넣는지 본다 (iframe은 `clipboard-write`가 막혀 최상위가 대신 씀)
  - `node tools/browser/check-embed.mjs [--firefox] [--save=단축키] [녹화초]`: `test/embed.html`(지원 사이트가 아닌 최상위 localhost + YouTube iframe)을 열고, 최상위에 포커스를 두고 마우스는 iframe 위에서 Ctrl+S → iframe 영상의 스크린샷 PNG가 최상위로 넘어와 내려받아지는지 본다. 녹화본(MP4)은 시험 프로필 설정 창에서 녹화 저장 단축키를 정해 두고 `--save=Alt+KeyQ`처럼 그 키를 넘긴다. 파일은 `afterclip\downloads\chrome\`·`afterclip\downloads\firefox\`에 생긴다 (Chrome은 CDP로, Firefox는 프로필 설정으로 폴더를 정함). 녹화가 이미 돌고 있어야 한다: 프로필의 YouTube 동작이 수동이면 영상 위 녹화 시작 버튼을 먼저 누른다
- 시험 스크립트는 `withBrowser(async (browser) => { … })`(`chrome.mjs`·`firefox.mjs`)로 붙는다. 붙을 때 시험 브라우저 잠금을 잡는다 ([parallel-work.md](parallel-work.md) "시험 브라우저 잠금"). `connect()`를 직접 쓰면 **오류가 나도 `browser.disconnect()`를 부르도록 try/finally**로 감싼다. 출력을 `| head`로 자르면 쓰기 오류로 죽어 끊지 못하므로 `process.stdout.on('error', () => {})`를 둔다. Firefox BiDi는 세션을 하나만 열고, 끊지 않고 죽은 스크립트의 세션은 Firefox를 다시 띄울 때까지 남아 다음 연결이 "Maximum number of active sessions"로 막힌다 → `node tools/browser/firefox.mjs restart`
- 탭은 `browser.newPage()` 대신 `profiles.mjs`의 `openPage(browser)`로 얻고, 다 쓰면 `releasePage(browser, page)`로 치운다. 브라우저를 띄울 때 생긴 빈 탭을 시험 탭으로 쓰고, 마지막 탭은 닫지 않고 빈 탭으로 되돌린다 (빈 탭만 남은 창이 따로 남지 않게)
- **시험 스크립트는 브라우저를 닫지 않는다. 닫을지는 에이전트가 턴이 끝날 때 정한다.** 사용자가 화면 확인·조작으로 거들어야 할 때 창이 닫히면 안 되기 때문이다
  - `.claude/settings.json`의 Stop 훅(`tools/browser/turn-end.mjs`)이 턴 끝에 시험 브라우저(9333·9334)가 떠 있으면 한 번 종료를 막고 알린다. 꺼져 있거나 다른 작업 폴더가 잠금을 잡은 브라우저면 아무것도 하지 않는다
  - 사용자가 거들어야 하면(화면을 보거나 조작해 달라고 함, 띄워 두라고 함 등) 그대로 두고 그 이유를 응답에 적는다. 그 밖에는 `pnpm browser:stop`으로 닫는다
- Firefox BiDi로 확장 페이지(`moz-extension://…`, Tampermonkey 설치 창)에서 스크립트를 실행하려면 환경 변수 `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`로 띄워야 한다 (Firefox 160. 없으면 "System access is required"). `firefox.mjs`가 넣어 띄운다. 확장 페이지 주소는 `about:blank`로 알려질 때가 있어 탭 안의 `location.href`로 찾는다
- **Firefox BiDi 입력(`page.mouse`·`page.keyboard`)은 Fission이 켜져 있으면 교차 출처 iframe에 닿지 않는다** (이벤트가 최상위 문서에만 옴). iframe 영상 위 버튼·단축키(마우스가 영상 위여야 함)를 시험할 때는 `RR_NO_FISSION=1 node tools/browser/firefox.mjs restart`로 시험 프로필의 Fission을 끄고, 끝나면 `node tools/browser/firefox.mjs restart`로 되돌린다. `check-embed.mjs --firefox`도 이렇게 띄워야 한다
- **시험 Firefox에서는 YouTube 본 페이지가 약 45초·2분마다 영상 소스를 갈아 끼우고, 60초 넘게 재생하면 무한 로딩으로 멈춘다** (영상·녹화와 관계없음. `navigator.webdriver`가 true). 긴 녹화는 `timeupdate`에서 30초를 넘으면 0초로 되돌려 반복하거나 임베드(`test/embed.html`, 소스 교체 없음)에서 한다. 소스가 바뀌면 버퍼가 비므로 Firefox 본 페이지 버퍼는 2분을 넘지 못한다
- **puppeteer의 Firefox BiDi `evaluate`·`$eval`은 사용자 활성화를 준다** (부를 때마다 `navigator.userActivation`이 켜짐). 자동 재생 정책(사용자 동작 전 AudioContext 정지)을 시험할 때는 `evaluateOnNewDocument`로 페이지 안에서 진행하고 콘솔로만 읽는다. Firefox의 `media.autoplay.block-webaudio`는 `media.autoplay.default`가 0(모두 허용)이면 적용되지 않는다 → 1(Firefox 기본, 소리 있는 자동 재생 차단)
- `tools/browser/meter.ps1 -Seconds 20 -IntervalMs 500`: Windows 소리 세션별 출력 피크 (`시각 pid:피크`). 페이지 소리 크기 비교에 쓴다. Firefox는 메인 프로세스 pid로 나오고, 사용자의 다른 프로그램 소리도 섞이므로 pid로 걸러 본다
- 사용자가 창을 함께 조작하면 오류 원인을 잘못 짚기 쉽다. 오류가 사람 조작과 겹칠 수 있으면 조작하지 말아 달라고 부탁하고 다시 잰다
- Chrome Tampermonkey(MV3)는 서비스 워커가 유휴·종료 상태이면 첫 탐색을 가로채지 못해 스크립트 글자가 그대로 뜰 때가 있다 → `install-script.mjs`가 다시 연다
- 개발 서버가 `dist/*.user.js`를 손대지 않고 내준다 (`vite.config.js`의 `distUserScripts`). Vite 기본 처리로는 코드에서 받을 때 소스맵이 덧붙는다
