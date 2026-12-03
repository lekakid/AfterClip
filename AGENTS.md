# AfterClip 작업 안내

페이지의 `<video>`를 녹화해 링 버퍼에 담아 두고, 요청하면 최근 N초를 MP4로 저장하는 유저스크립트. 저장 버튼은 편집 창(미리보기, 구간을 골라 저장)을 연다. 사이트별로 수동(시작 버튼으로 녹화, 기본)·자동(재생하면 바로 녹화)·사용 안 함을 고른다.
순수 JS(UI 라이브러리 없음), Vite + vite-plugin-monkey, MP4 먹싱은 Mediabunny. 진행 상황과 남은 작업은 [PROGRESS.md](PROGRESS.md), 시험 수치는 [TESTLOG.md](TESTLOG.md).

## 규칙

- 응답, 코드 주석, 화면 문구, 커밋 메시지는 한국어로 쓴다.
- UI 라이브러리는 쓰지 않는다. 외부 의존성은 Mediabunny만 쓴다 (추가하려면 먼저 묻는다). 개발 도구(`devDependencies`)는 Vite·vite-plugin-monkey와 시험용 `puppeteer-core`.
- 기능을 고친 뒤에는 `test/replay.html`로 재현·검증하고, 수치(길이, 빈 구간, 삐 소리 간격)로 확인한다.
- **Claude 앱(데스크톱)의 브라우저 창에서는 시험하지 않는다.** 시험은 모두 설치된 Chrome·Firefox를 `puppeteer-core`로 띄워 직접 잰다 띄우는 방법은 아래 "실제 브라우저 시험 (Firefox·Chrome)" 절과 "Tampermonkey 실제 환경 시험" 절에 있다.
- 푸시는 요청받았을 때만 한다. 커밋은 `develop`·`main`에서는 요청받았을 때만 하고, **워크트리의 기능 브랜치에서는 요청이 없어도 작업 단위마다 커밋한다** (커밋하지 않은 워크트리 변경은 사용자에게 보이지 않는다. "사용자가 다른 워크트리의 브랜치를 볼 때").
- 패키지 관리자는 **pnpm**이다(`package.json`의 `packageManager`). 워크트리마다 설치가 오래 걸리지 않게 패키지는 공용 store(`pnpm store path`)에 한 번만 받고 작업 폴더에는 하드 링크로 건다. `npm install`은 쓰지 않는다(`package-lock.json`이 다시 생긴다).
  - 스크립트는 `pnpm <스크립트> [인자]`로 부른다. pnpm은 `--`를 스크립트에 그대로 넘기므로 `npm run`처럼 `--`를 붙이지 않는다. 패키지에 딸린 실행 파일은 `npx` 대신 `pnpm exec`로 부른다.
  - `git config core.longpaths true`를 켜 두었다. pnpm의 `node_modules`는 경로가 깊어 이 설정이 없으면 `git worktree remove`가 "Filename too long"으로 실패한다. 새로 clone할 때는 `git clone -c core.symlinks=true -c core.longpaths=true`로 받는다.
- 여러 세션이 함께 작업할 때는 맨 아래 "여러 세션이 동시에 작업할 때"를 따른다.
- **이 안내 문서는 `AGENTS.md`를 고친다.** `CLAUDE.md`는 `AGENTS.md`를 가리키는 심볼릭 링크라, `CLAUDE.md`를 `sed -i` 등으로 고치면 링크가 일반 파일로 바뀐다. 고친 뒤 `CLAUDE.md`가 여전히 링크인지(`ls -l CLAUDE.md` → `CLAUDE.md -> AGENTS.md`) 확인한다.
- PROGRESS.md 갱신
  - "지금 되는 것"은 기능 영역별로 지금 동작을 한 줄씩만 적는다. 기능을 바꾸면 그 영역의 줄을 고치고, 새 줄은 새 기능일 때만 붙인다.
  - 예전 동작이나 바뀐 경위("~에서 ~로 바꿈")는 적지 않는다 (git에 있다). 어떻게 동작하는지는 이 문서의 구조·설계 절에 적는다.
  - 시험 수치·날짜·빌드 크기는 TESTLOG.md 맨 위에 `## 날짜 기능` 제목으로 붙인다.

## 명령

- `pnpm dev`: 개발 서버 (포트 3100). **사용자가 직접 띄우는 서버**라 에이전트는 끄거나 시험에 쓰지 않는다. `.claude/launch.json`의 `dev` 설정과 같다. `preview_start`로 띄우면 Claude 앱 브라우저 창에 탭이 열리지만 그 탭에서는 시험하지 않는다.
- `pnpm dev:test`: **자동화 시험용** 개발 서버. 3101부터 빈 포트를 골라 띄우고 포트를 `node_modules/.cache/afterclip-dev-test.json`에 적는다 (`tools/dev-test.mjs`. `status`, `stop`은 `pnpm dev:test:stop`). 시험할 때는 백그라운드로 띄우고, 시험 도구(`tools/browser/profiles.mjs`의 `devPort`·`devOrigin`)가 이 작업 폴더에서 띄운 포트를 읽어 쓴다. 시험 서버가 없으면 시험 도구는 오류를 내고 멈춘다 (사용자 서버나 다른 작업 폴더의 서버에 붙지 않게). 의존성 캐시는 `node_modules/.vite-test`로 사용자 서버와 나눈다. 포트를 정해 쓰려면 `AFTERCLIP_DEV_PORT` (3100은 받지 않음). 아래에서 `<시험 서버>`는 `http://localhost:<이 포트>`다
  - 개발 서버 설치본: `http://127.0.0.1:<시험 서버 포트>/__vite-plugin-monkey.install.user.js`(`install-script.mjs --dev`). 시험 서버를 다른 포트로 다시 띄웠으면 다시 설치한다. Tampermonkey의 스크립트가 페이지에 `<script type=module>`로 개발 서버의 `src/main.js`를 끼워 넣어, 한 번 설치하면 빌드·재설치 없이 고친 코드가 돈다. `src`를 고치면 **페이지를 새로 고친다** (`main.js`의 `import.meta.hot.decline()`. 녹화 중인 인코더·캡처 트랙·Web Audio 그래프(`createMediaElementSource`는 요소마다 한 번)를 새 코드로 옮길 수 없어 모듈만 바꿔 끼우지 않음). 이름·namespace가 같아(`server.prefix: false`) 설치한 빌드를 덮어쓴다. 시험이 끝나면 시험 서버를 내리기 전에 `pnpm build:debug` → `install-script.mjs`로 디버그 빌드를 다시 설치해 둔다 (다른 시험이 YouTube 등에서 스크립트를 기대함. 순서는 "여러 세션이 동시에 작업할 때"의 마무리)
  - 코드가 Tampermonkey 샌드박스가 아니라 **페이지 문맥**에서 돈다. GM API는 설치본이 `document['__monkeyWindow-<머리글 해시>']`에 넘긴 샌드박스 창에서 `$` 모듈이 꺼내 쓴다 (Chrome·Firefox 모두 저장소 읽기·쓰기·변경 알림·메뉴·클립보드 확인). 그래서 개발 서버는 머리글 버전을 `<package.json 버전>.0`으로 고정한다 (서버를 켤 때마다 버전이 바뀌면 설치본과 해시가 어긋나 `GM_*`가 `undefined`). 같은 이유로 `noCacheMonkeyClient`가 `$` 모듈을 `no-cache`로 내보낸다 (Vite 기본 `immutable`이면 옛 해시의 모듈이 캐시에 남음). `userscript.meta.js`를 바꾸면 다시 설치한다
  - **페이지 CSP가 있는 사이트(YouTube·임베드 포함)에서는 Tampermonkey 상급자 설정 "사이트에 만약 콘텐츠 보안 정책(CSP)가 있다면 거기에 Tampermonkey 추가"가 "Remove entirely"여야 개발 서버 설치본이 돈다** (Chrome·Firefox. "자동"이면 CSP가 `127.0.0.1:<포트>` 모듈을 막는다). 두 시험 프로필은 지금 "Remove entirely"다. 예전에 스크립트로 바꿨을 때는 나중에 "자동"으로 돌아가 있었으므로, 막히면 먼저 이 값을 확인한다. Chrome 콘솔에 모듈마다 "Unsafe attempt to load URL … Domains, protocols and ports must match" 오류가 찍혀도 모듈은 불러와 돈다
- `pnpm build`: 배포 빌드 `dist/AfterClip.user.js` 생성. `@version`은 `package.json` 버전 그대로다 (Tampermonkey는 버전이 올라가야 업데이트로 인식하므로 배포할 때 올린다).
- 배포: `main`에 푸시하면 GitHub Actions(`.github/workflows/release.yml`, pnpm 버전은 `packageManager`를 따름)가 배포 빌드를 만들어 release `v버전`으로 올린다 (`AfterClip.user.js`·`.meta.js`). 그 버전의 release가 이미 있으면 건너뛰므로, 배포하려면 `package.json` 버전을 올려 푸시한다. Actions에서 빌드할 때만 `@updateURL`(`.meta.js`)·`@downloadURL`이 `https://github.com/<저장소>/releases/latest/download/…`로 들어가고, 로컬·디버그 빌드에는 없다.
- `pnpm build:debug`: 디버그 빌드 `dist/AfterClip.debug.user.js` 생성. 스크립트 이름·namespace가 같아 설치하면 배포 빌드를 덮어쓴다 (둘이 함께 돌지 않음).
  - 코드에서는 `__DEBUG_BUILD__`(vite.config.js `define`)로 나눈다. 개발 서버(시험 페이지)와 디버그 빌드는 `true`, 배포 빌드는 `false`라 그 분기 코드가 빠진다.
  - 디버그 빌드에만 있는 것: 설정 창 "디버그 모드"(저장 뒤 MP4 재분석·진단 로그 복사), `diagnose.js`(Mediabunny 읽기 기능), 저장 정보의 패킷 분석(`snapshot`). 스크린샷 PNG(ArrayBuffer)는 배포 빌드만 iframe에서 최상위로 transfer한다 (MP4는 Blob이라 두 빌드 모두 복사 없이 보냄).
- 콘솔의 `[AfterClip] 버전 …` 줄과 상태·저장 로그의 `version`으로 어느 빌드가 돌고 있는지 확인한다.

## 구조

```
src/
  main.js              진입점, 프레임·사이트별 시작
  app.js               사용자 기능 연결 (createApp)
  app/                 shot 스크린샷 · save 저장·편집 창 · settings-flow 설정 창
  prefs/               sites 사이트 목록·동작 · defaults 기본값 · config GM 저장소
  link/                frames iframe ↔ 최상위 · tabs 다른 탭
  record/              manager 녹화 관리 · replay-session 세션 · ring-buffer · detector
  capture/             시계, 영상·소리 캡처
  encode/              H.264·AAC/Opus 인코더
  mux/                 mp4 먹싱 · pack 저장 정보
  output/              download · screenshot PNG · diagnose 진단
  ui/                  layer · toast · hotkey · pointer · overlay · settings · shutter
  ui/editor/           editor 편집 창 · preview 영상 · preview-audio 소리
test/                  replay.html · frame.html · blank.html · embed.html
tools/                 dev-test.mjs 시험 서버 · browser/ 시험 브라우저 도구
```

### 진입점·기능 연결

- `main.js`: 진입점. 모든 페이지·프레임에서 돈다(@match 전체).
  - 지원 사이트(sites.js)만 녹화·버튼·단축키. 그 밖의 최상위는 지원 사이트 iframe이 연결해 오면 설정 창·저장 대행(passive), 그 밖의 iframe은 아무것도 안 함
  - Tampermonkey 메뉴는 최상위에 "설정" 하나만, 사이트와 관계없이 모든 최상위에 등록 (사이트를 꺼도 설정 창을 열 수 있게)
  - 설정 변경 반영, 프레임 사이 명령 채널(GM 저장소)
- `app.js`: 사용자 기능 연결 (GM API는 넘겨받음). 스크린샷·저장·설정 창 흐름은 `app/`의 모듈이 맡고, `createApp`은 공유 상태(설정·버튼 위치·사이트 켜짐)를 들고 버튼·단축키·다른 프레임 요청을 그 흐름에 잇는다.
  - 녹화 시작/중단: 버튼 오른쪽 클릭은 버퍼를 비우고 중단
  - 저장: 저장 버튼 클릭은 바로 저장·오른쪽 클릭은 편집 창 (설정 saveButtonSwap이면 서로 바꿈). 저장 단축키는 설정 saveHotkeyAction으로 바로 저장(기본)·편집 창. 편집 창이 떠 있으면 저장 단축키는 고른 구간 저장이고 다른 단축키는 쉰다
  - 스크린샷: 버튼 클릭은 클립보드·오른쪽 클릭은 PNG 파일 (설정 screenshotButtonSwap이면 서로 바꿈)
  - 단축키: 마우스가 영상 위일 때만. 저장 Ctrl+S는 녹화 중일 때만, 시작/중단은 기본 없음, 스크린샷 Ctrl+C는 항상 클립보드·글자를 선택해 두었으면 가로채지 않음
- `app/shot.js`: 스크린샷 흐름 `createShots`
  - 이 프레임 영상 → 클립보드(못 넣으면 파일)·파일, 셔터음
  - iframe·다른 탭 영상은 이 프레임이 클립보드 쓰기를 시작하고 PNG를 받아 채움. 권한 정책에 막힌 iframe은 최상위에 맡김
  - 다른 프레임·탭에 보낼 PNG(`capturePng`)
- `app/save.js`: 저장 흐름 `createSaver`
  - 바로 저장, 편집 창 (iframe이면 최상위에 사본을 보내 띄우고, 못 맡기면 이 프레임)
  - iframe이 보낸 사본으로 띄우는 최상위 편집 창(`openFrameEditor`)
  - 저장 알림, 디버그 보고 (MP4 재분석·진단 로그 복사, 배포 빌드에서는 빠짐)
- `app/settings-flow.js`: 설정 창 띄우기 `createSettingsFlow`
  - 띄울 프레임(최상위·전체 화면 iframe·이 프레임), 저장한 설정·사이트별 동작 반영
  - 전체 화면이 풀리면 iframe에 띄운 창을 입력 중이던 값째 최상위로 옮김

### prefs/ 설정

- `sites.js`: 기능을 켤 사이트 목록(`SITES`, 이름·호스트 묶음)과 사이트별 동작 `siteModeOf`
  - 설정 창에서 사이트마다 사용 안 함(off)·수동(manual, 기본)·자동(auto)을 고르고 GM 저장소 `siteModes`에 둔다
  - 목록에 없는 사이트는 사용자가 호스트로 추가한다 (GM 저장소 `customSites` 호스트 패턴 목록, id `custom:<호스트>`, main.js가 `setCustomSites`로 넣음)
  - 켜고 끄기는 main.js가 (목록에 없는 페이지도) `siteModes`·`customSites` 변화를 듣고 바로 반영(`app.setSiteOn`, 켜면 녹화 대기). 자동 녹화는 페이지를 새로 불러올 때만 켠 채 시작
- `defaults.js`: 설정 기본값, 해상도 선택지(480/720/1080), 저장 길이 상한(5분), 비트레이트 계산(설정 없이 해상도로 정함), 예전 설정 보정 (GM API 없음)
- `config.js`: GM_getValue/GM_setValue로 설정 읽기·저장 (main.js 말고 '$' 모듈을 쓰는 유일한 곳)

### link/ 프레임·탭 사이

- `frames.js`: iframe 지원
  - iframe → 최상위 상태 보고(postMessage), 최상위 → iframe 저장·상태 명령(GM 저장소), iframe → 최상위 파일 저장·설정 창 요청. iframe은 시작하자마자 최상위와 연결(키 확인)한다
  - 스크린샷 단축키는 키를 받은 최상위가 클립보드 쓰기를 시작하고 iframe에서 PNG를 받아 채운다 (iframe에는 초점·사용자 활성화가 없음). iframe이 권한 정책(`clipboard-write`)에 막혀 있으면 iframe 버튼·단축키 스크린샷도 PNG를 보내 최상위가 대신 클립보드에 쓴다
  - 편집 창은 iframe이 잡은 녹화를 복사해 최상위에 넘기고(iframe은 그 뒤 잡은 녹화를 놓음) 최상위가 미리보기·구간 저장(MP4 묶기·내려받기)을 한 뒤 저장 정보만 iframe에 알린다. iframe이 전체 화면이거나 최상위와 연결되지 않았으면 iframe 안에 띄우고 iframe이 저장
- `tabs.js`: 초점이 다른 창에 있어도 마우스 아래 영상을 저장·스크린샷 단축키로 다룸
  - 녹화 중이거나 마우스가 영상 위인 탭의 최상위가 GM 저장소 `videoTabs`에 마우스가 녹화 중인 영상 위인지(save)·녹화 대상 영상 위인지(shot)를 올린다 (iframe 포함. 바뀌면 바로, 아니면 2초마다. 6초 넘게 안 쓰면 없는 것으로 봄)
  - 키를 받은 최상위는 마우스가 자기 영상 위가 아니어도 그런 다른 탭이 있으면 단축키를 가로채 `tabCommand`로 넘긴다 (초점이 없는 창도 마우스 이동은 받는다)
  - 스크린샷은 키를 받은 탭이 클립보드 쓰기를 바로 시작하고, 영상 탭이 `tabShot`으로 PNG를 보낸다 (받으면 바로 지움). Chrome은 압축 없는 PNG의 blob URL만 싣고 받는 탭이 `GM_xmlhttpRequest`로 읽는다 (2.5초 안에 못 읽으면 base64로 다시 받음). Firefox는 압축한 PNG를 base64로 싣는다 ("탭 사이 blob URL")

### record/ 녹화

- `detector.js`: 처음 녹화할 video 찾기 (재생 중인 것 중 가장 큰 것, 없으면 그냥 가장 큰 것), 썸네일 미리보기 영상 판정 `isPreviewVideo` (링크 `<a>`·YouTube `ytd-video-preview` 안. 녹화 대상·버튼 줄·단축키에서 뺌)
- `manager.js`: 녹화 관리
  - 사이트 켜고 끄기(`setEnabled`: 끄면 녹화·버퍼·대상을 비움), 녹화 켜기·끄기(`armed`, 수동 사이트는 꺼진 채 시작), 녹화 대상 video 선택
  - 꺼져 있을 때 녹화 가능 여부 미리 확인(`probe`: DRM·프레임 한 장)
  - 중단하면 버퍼를 남김(`held`): 저장처럼 소리가 영상 끝까지 들어오길 최대 1초 기다려 끝을 맞춤(`ReplaySession.finish`). 저장하거나 다시 켜면 비움, 편집 창을 그냥 닫으면 남김
  - 편집 창에 넘길 녹화 잡기(`captureClip`), 소스 교체(loadstart) 시 버퍼 비우고 새 세션
- `replay-session.js`: video 하나에 대한 상시 녹화 세션
  - 시계·캡처·인코더·링 버퍼 연결, 상태
  - 녹화 가능 여부 미리 확인(`precheck`)·출력 크기(`outputSize`), 저장(mux/pack.js로 묶음)
  - 편집 창용 녹화 잡기(`capture`): 그때의 패킷 참조와 디코더 설정을 들고 있어 녹화가 이어지거나 버퍼가 비워져도 구간 저장 가능
- `ring-buffer.js`: GOP 단위로 인코딩된 패킷 보관, 최근 N초 꺼내기, 꺼낸 것에서 구간 다시 자르기(`sliceSnapshot`: 시작은 그 이전 키프레임, 끝은 디코딩 순서로)

### capture/ 캡처

- `clock.js`: 영상·소리 공통 재생 시계 `PlaybackClock` (동작은 "설계 요점")
- `video-source.js`: 새 프레임 → VideoFrame (원본 크기 그대로, 출력 크기로 맞추는 것은 인코더). 새 프레임은 requestVideoFrameCallback으로, Firefox는 매 rAF에서 `mozPaintedFrames`가 늘었을 때 (rAF로 0.25초 못 잡거나 통계가 꺼져 있으면 rVFC). 상태 `frameVia`
- `audio-source.js`: captureStream + MediaStreamTrackProcessor → AudioData, 트랙 전환·형식 변환·공백 채우기 (Chrome)
- `recorder-audio-source.js`: Firefox 기본. 캡처 스트림 소리 트랙 → MediaRecorder(Opus), 폴백은 Web Audio 그래프. 인코딩된 패킷을 바로 내놓아 세션의 소리 인코더 자리도 맡음
- `webm-opus.js`: MediaRecorder WebM 조각에서 Opus 패킷·OpusHead를 꺼내는 스트리밍 파서
- `element-graph.js`: 요소당 한 번만 만드는 Web Audio 그래프(createMediaElementSource), 자동 재생 대기
- `element-audio-source.js`: 폴백. Web Audio + ScriptProcessor (MediaRecorder가 없을 때, audio-source.js를 상속)

### encode/·mux/ 인코딩·먹싱

- `encode/video-encoder.js`: H.264 설정 선택, 키프레임 강제, 대기열 밀림 시 프레임 버림
- `encode/avcc.js`: 깨진 avcC(Firefox)를 키프레임 안 SPS·PPS로 다시 만듦
- `encode/audio-encoder.js`: AAC(안 되면 Opus), restart(), 오류 시 자동 재시작
- `encode/common.js`: 두 인코더가 함께 쓰는 설정 지원 확인(`isConfigSupported`)·코덱 회수 판정(`isReclaimError`)
- `mux/mp4.js`: Mediabunny로 MP4 먹싱 (첫 영상 키프레임을 0초로). 결과는 Blob: fastStart 'reserve'(앞에 moov 자리, 패킷 수로 크기를 정함) + StreamTarget으로 나오는 조각을 바로 Blob에 모은다 (MP4 한 덩어리 ArrayBuffer와 Blob 사본을 만들지 않음)
- `mux/pack.js`: 꺼낸 구간을 MP4로 묶고 저장 정보(소리 없음·부족 이유 `audioNote` 포함)를 만듦(`packSnapshot`). 세션 없이도 됨: iframe 녹화를 받은 최상위 편집 창

### output/ 파일·진단

- `download.js`: 파일 이름, 다운로드
- `screenshot.js`: 스크린샷(현재 프레임 → PNG). 클립보드용은 조금씩 나눠 만드는 압축 없는 PNG, 파일·다른 탭에 보낼 것은 toBlob
- `diagnose.js`: 패킷 분석, MP4 다시 읽어 검증 (진단용)

### ui/ 화면

- `layer.js`: Shadow DOM + popover 최상위 레이어 (전체 화면 대응, 입력이 페이지로 새지 않게)
- `toast.js`: 페이지를 멈추지 않는 알림
- `hotkey.js`: 단축키 문자열('Ctrl+KeyS', e.code 기준)과 전역 단축키
- `pointer.js`: 마지막 마우스 위치가 녹화 대상 영상 위인지와 그 변화, 마우스 아래 영상(대상이 아니면 보이는 영상 중 가장 작은 것). 영상은 화면에 보이는 부분만 본다(`visibleRect`, 영상 높이의 1/4 넘게 보여야 함. 오버레이도 씀)
- `overlay.js`: 마우스를 올린 영상의 오른쪽 위에 녹화 상태와 아이콘 버튼(녹화 시작/중단·녹화 저장·스크린샷·설정)
  - 영상을 벗어나면 바로 숨김. 설정에서 숨기면 Shift를 누른 채 올릴 때만 뜸 (메뉴가 없는 스크립트 관리자에서도 설정 창을 열 수 있게)
  - 왼쪽 손잡이로 끌어 위치를 옮기면 사이트(호스트)별로 GM 저장소 `overlayPositions`에 영상 안 비율로 저장 (iframe은 `<호스트> (iframe)` 키로 따로. YouTube watch와 embed가 같은 호스트라), 두 번 누르면 기본 위치
  - 버튼 줄이 안 보일 때 단축키 스크린샷 결과는 영상 오른쪽 아래에 짧게 띄우고, 버튼 줄 자리와 겹치면 다른 구석(왼쪽 아래 → 오른쪽 위 → 왼쪽 위)으로
- `settings.js`: 설정 창
  - 탭: 일반(영상 위 버튼·사이트별 동작·사이트 추가/삭제)·녹화·스크린샷·단축키 (저장 버튼·스크린샷 버튼의 클릭·오른쪽 클릭 동작 바꾸기 포함)
  - 저장·취소는 모든 탭 공통, "이 탭 기본값"은 보고 있는 탭만. 탭 내용을 한 칸에 겹쳐 창 높이를 가장 긴 탭에 맞춤
- `shutter.js`: 스크린샷 셔터음 (설정 screenshotSound)
  - 녹음(shutter-sound.js, Ogg Opus 32kbps 모노 base64 약 2.3KB)을 decodeAudioData로 풀어 냄 (<audio>+data URL은 페이지 CSP에 막힐 수 있음)
  - 사용자 동작 안에서 AudioContext를 깨워 두고 성공하면 냄. iframe 영상의 단축키는 키를 받은 최상위가 냄

### ui/editor/ 편집 창

- `editor.js`: 녹화 편집 창
  - 미리보기, 썸네일 타임라인, 시작·끝 손잡이(시작은 키프레임에 맞춤, 끝은 프레임 단위), 시간 입력, 구간 재생(소리 포함, 음소거 버튼), 예상 크기
  - 최상위에 띄움 (iframe 영상이면 frames.js로 녹화를 받아서. iframe이 전체 화면이거나 최상위와 연결되지 않았으면 iframe 안). 낮은 창은 안내를 빼고 줄임
  - 키: Space·←/→(Shift 1초)·I/O·M·Enter·Esc
- `preview.js`: 편집 창 미리보기 `ClipPlayer`
  - 잡아 둔 H.264 패킷을 VideoDecoder로 캔버스에 (blob URL·MP4 사본 없음)
  - 옮기기는 그 GOP 키프레임부터 그 프레임까지 디코딩, 재생은 이어서 디코딩하며 소리 시각(없으면 실제 시간)에 맞춰 그림, 썸네일은 키프레임만
- `preview-audio.js`: 편집 창 미리보기 소리 `ClipAudio`
  - 소리 패킷(AAC·Opus)을 AudioDecoder로 재생 위치 앞 1.5초씩만 풀어 0.25초씩 모아 AudioContext에 패킷 시각대로 예약
  - `now()`는 getOutputTimestamp로 지금 들리는 소리의 시각. AudioContext는 재생 버튼·Space 안에서 깨움. 디코딩할 수 없으면 소리 없이 재생

### test/·tools/

- `test/replay.html`: 개발 서버용 재현 시험 페이지 ("재현 시험 페이지")
- `test/frame.html`: iframe 시험. 최상위 프레임 쪽 연결만 붙이고 replay.html을 iframe으로 띄움 (파라미터는 그대로 넘김)
- `test/blank.html`: 영상 없는 페이지 (다른 창 영상 저장·스크린샷 시험에서 초점을 둘 창. 개발 서버 `/`는 Tampermonkey 설치 페이지로 넘어가므로 쓰지 않음)
- `tools/dev-test.mjs`: 자동화 시험용 개발 서버 (3101부터 빈 포트, 작업 폴더마다 따로)
- `tools/browser/`: 시험 브라우저 도구 ("Tampermonkey 실제 환경 시험")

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
| `ui=1`                                    | 영상 위 버튼·단축키·설정 창까지 붙임 (`manager=1` 포함). 자동 저장하지 않으므로 버튼·단축키·`window.__app.save()`로 저장. 스크린샷은 내려받지 않고 `window.__shots`에 기록. 편집 창은 `window.__app.edit()`, 조작은 `window.__app.editor`(`setRange`·`seek`·`play`·`save`·`state`) |
| `mode=manual`                             | (`manager=1`) 수동 사이트처럼 녹화 대기로 시작. 시작/중단은 버튼·`window.__app.toggle()`. 없으면 자동 (예전 시험 그대로)                                                       |
| `audio=recorder`                          | Firefox 기본 소리 파이프라인(캡처 트랙 → MediaRecorder)을 Chromium에서 강제. Chromium에서 잰 싱크(40초 녹화 +8ms)는 Firefox 수치를 대신하지 못한다 (실제로는 쓰지 않는 조합) |
| `muted=1`                                 | 요소를 음소거한 채 녹화 (음소거해도 원래 소리가 녹음되는지)                                                                                                                  |
| `audio=element`                           | 폴백 소리 파이프라인(Web Audio → ScriptProcessor)를 강제. 녹화 초반 몇 초는 싱크가 흔들리므로 `record=40` 이상으로 잰다                                                      |
| `drm=1`                                   | Clear Key MediaKeys를 붙여 DRM 영상 시뮬레이션 (녹화 불가 표시 확인, `ui=1`과 함께)                                                                                          |
| `cross=1`                                 | 개발 서버 `/__clip`에 올려 다른 출처(localhost ↔ 127.0.0.1)에서 재생 → 교차 출처 영상                                                                                        |
| `short=1080&buffer=120&loop=1`            | 출력 해상도(짧은 변)·저장 길이(초)를 정하고 시험 영상을 반복 재생 (긴 녹화의 저장 메모리·시간 측정용, `noise=1`과 함께 쓰면 비트레이트를 다 씀) |
| `passive=1`                               | (`test/frame.html`) 최상위를 지원 사이트가 아닌 페이지처럼: 녹화·버튼 없이 iframe만 돕는다 (`window.__topConnects`)                                                          |
| `noclip=1`                                | (`test/frame.html`) iframe의 클립보드 쓰기를 권한 정책으로 막음 (allow 속성이 없는 교차 출처 iframe 흉내, 최상위 대행 확인)                                                  |
| `child=1`                                 | iframe 안에서 최상위의 명령을 받음 (`test/frame.html`이 붙여 줌, `ui=1` 포함)                                                                                                |

`test/embed.html`은 위 시험 페이지와 달리 스크립트를 삽입하지 않는다. Tampermonkey에 설치한 빌드가 실제로 돌 때 쓴다 (localhost 최상위 + YouTube iframe, `?v=영상ID`). 아래 "Tampermonkey 실제 환경 시험"의 `check-embed.mjs` 참고. 기본 영상은 긴 영상(`aqz-KE-bpKQ`. 19초 영상은 끝나면 YouTube가 영상을 화면 밖으로 옮겨 시험이 실패).

편집 창 미리보기는 `window.__previewColor()`(미리보기 배경색)와 `await window.__mp4Colors(초 목록)`(저장본 배경색)를 같은 프레임끼리 비교해 확인한다 (미리보기 시각 − 구간 시작 = 저장본 시각).
미리보기 소리는 `editor.player.audio.out`(GainNode) 뒤에 AudioWorklet을 붙여 삐 소리 시작을 `run.from + (currentTime − run.startAt)`으로 클립 시각에 옮기고, 구간 전체를 저장한 뒤 `await window.__beepTimes()`(저장본 삐 소리 시각)와 비교한다. ScriptProcessor로 엿들으면 Chromium에서 `playbackTime`이 약 65ms 어긋나 쓸 수 없다. 영상이 소리 시계를 따라가는지는 `editor.player.stats.lagMs`(그린 프레임이 재생 시각보다 늦은 정도)로 본다.
결과는 `window.__result`(저장 정보, 편집 창에서 저장하면 `info.edited`, 패킷 분석, MP4 재분석)와 `await window.__beeps()`(디코딩한 소리의 삐 소리 개수와 간격. `oddIntervals`가 비어 있으면 정상), `await window.__sync()`(배경색이 바뀌는 시각과 삐 소리 시작의 차이, +면 소리가 늦음)로 확인한다.
iframe 시험은 `test/frame.html?record=15`에서 iframe 안의 "시작"을 누르고, 최상위에 포커스를 두고 마우스는 iframe 영상 위에서 Ctrl+S → iframe의 `__result` 확인. iframe 영상 위 설정 버튼은 최상위에 창을 띄운다 (`window.__topSettingsOpened`). iframe의 `window.__app.edit()`은 최상위에 편집 창을 띄우고(`window.__topEditorOpened`, 조작은 최상위 `window.__top.editor`), 저장은 최상위가 하고 결과는 iframe의 `__result`(최상위가 알린 저장 정보와 MP4 분석), 파일은 최상위 `window.__topDownloads`. 최상위가 묶은 MP4는 `test/frame.js`가 iframe의 `#out`에 넣어 주므로 iframe의 `__beeps()`·`__sync()`로 잰다.
테스트 페이지에는 GM API가 없으므로 `app.js`에는 GM API 대용을, `ReplayManager`에는 `getConfig`를 넣어 준다.
시험 영상의 소리는 AAC로 만들고, 인코딩할 수 없으면(Firefox) Opus로 만든다.
MP4 먹싱의 GOP 보정은 `await (await import('/test/mux-gop.js')).run()`로 따로 시험한다 (Firefox B-프레임 시뮬레이션).

### 실제 브라우저 시험 (Firefox·Chrome)

브라우저 시험은 모두 설치된 Firefox·Chrome을 `puppeteer-core`로 새 프로필로 띄워 시험 페이지를 돌린다.

- 공통
  - Firefox·Chrome 동작은 사용자에게 수치를 부탁하지 않고 직접 잰다
  - `puppeteer-core`는 이 저장소의 `devDependencies`다. scratchpad에서 짠 스크립트는 `createRequire('<작업 폴더>/')('puppeteer-core')`로 불러오고, 도구는 `<작업 폴더>/tools/browser/*.mjs`를 절대 경로(`pathToFileURL`)로 import한다. `<작업 폴더>`는 지금 세션의 작업 폴더(워크트리)다. 다른 작업 폴더의 도구를 부르면 그쪽 시험 서버·잠금을 쓰게 된다
  - 시험 페이지 주소는 `profiles.mjs`의 `devOrigin()`(교차 출처는 `devOrigin('127.0.0.1')`)으로 얻는다. 포트를 적어 넣지 않는다
  - 실행 전 이 작업 폴더의 시험 서버(`pnpm dev:test`)가 켜져 있어야 하고, 시험 중에는 띄운 창이 가려지지 않아야 한다
  - 시험 중 상태(`#status`)를 주기적으로 출력하고, 진행이 멈추면 스스로 끝내게 짠다
  - 사용자의 Firefox(`-P develop`)는 건드리지 않는다. 남은 프로세스를 정리할 때 시험용으로 띄운 프로필 것만 본다
  - 창은 **오른쪽 모니터(DISPLAY1, x=1920~3839, 1920×1080)** 에 띄우고, 띄운 뒤 `screenX`가 1920인지 확인한다. 주 모니터(DISPLAY2, x=0)는 사용자가 쓴다. `tools/browser/` 스크립트도 이 위치로 띄운다
- Firefox (WebDriver BiDi)
  - Firefox 동작(싱크, fps, 소리 파이프라인)을 잴 때 쓴다
  - `puppeteer.launch({ browser: 'firefox', executablePath: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe', headless: false, userDataDir, defaultViewport: null, extraPrefsFirefox: { ...QUIET_FIREFOX_PREFS, 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } })` (Firefox 160. `extraPrefsFirefox`는 자동 재생 허용. `QUIET_FIREFOX_PREFS`(`profiles.mjs`)는 작업 표시줄 고정·기본 브라우저 안내(Windows 알림 포함)를 끈다)
  - 창 위치 실행 옵션이 없으므로, 새 프로필 폴더에 `xulstore.json`을 `{"chrome://browser/content/browser.xhtml":{"main-window":{"screenX":"1920","screenY":"0","width":"1600","height":"1000","sizemode":"normal"}}}`로 써 두고 `userDataDir`로 넘긴다
  - **`puppeteer.launch`로 띄운 Firefox는 `requestFullscreen()`이 거부된다** (`document.hasFocus()`가 false. OS 전경 창으로 올리거나 `focusmanager.testmode`를 꺼도 같음). 전체 화면 시험은 `tools/browser/firefox.mjs`의 `start()`·`connect()`로 전용 프로필에서 하고, 버튼을 붙여 `click()`으로 요청한다 (Chrome은 `page.bringToFront()` 뒤 같은 방법으로 됨). CDP·BiDi의 Escape 입력은 전체 화면을 풀지 못하므로 해제는 `document.exitFullscreen()`으로 재현한다
- Chrome
  - Chrome 동작(기본 소리 파이프라인, 길이·빈 구간·삐 소리 간격, 실제 전체 화면, `framerate` 관련 비트레이트)을 잴 때 쓴다
  - `puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: false, defaultViewport: null, args })`, `args`에 `--autoplay-policy=no-user-gesture-required --window-position=1920,0 --window-size=1600,1000`

### Tampermonkey 실제 환경 시험 (Chrome·Firefox 전용 프로필)

빌드한 유저스크립트를 실제 사이트에서 Tampermonkey로 돌려 볼 때 쓴다. 도구 스크립트는 저장소의 `tools/browser/`에, 프로필(브라우저 데이터)은 용량이 커서 저장소 밖 `C:\Users\Home\.browser-test-profiles\afterclip\`에 둔다 (`profiles.mjs`의 `ROOT`, 환경 변수 `AFTERCLIP_PROFILES`로 바꿀 수 있다). 이 작업 폴더의 시험 서버(`pnpm dev:test`)가 켜져 있어야 스크립트를 설치할 수 있다. 명령은 저장소 루트에서 `node tools/browser/<스크립트>` 또는 `pnpm browser:chrome|firefox|install|check|stop <인자>`로 실행한다.

- 프로필 `afterclip\chrome\`, `afterclip\firefox\`: 전용 프로필. 둘 다 Tampermonkey가 설치돼 있다. Tampermonkey 설치(Chrome 웹 스토어 "Chrome에 추가", 확장 세부정보 "사용자 스크립트 허용", Firefox AMO "Firefox에 추가")는 사용자가 직접 눌렀고 프로필에 남는다. 프로필을 지우면 다시 사용자에게 부탁해야 한다. Firefox 프로필의 `user.js`(자동 재생 허용 등)와 `xulstore.json`(창 위치)은 `firefox.mjs`가 띄울 때마다 다시 쓴다
- `tools/browser/` 스크립트
  - `node tools/browser/chrome.mjs start [url...]` / `status`(탭·잠금) / `stop`: chrome.exe를 직접 띄우고 디버그 포트 9333으로 연결한다 (puppeteer.launch의 기본 옵션 `--disable-extensions`가 확장을 끄기 때문)
  - `node tools/browser/firefox.mjs start [url...]` / `status`(탭·잠금) / `stop` / `restart`: firefox.exe(`-no-remote -profile`)를 직접 띄우고 WebDriver BiDi 포트 9334로 연결한다. `stop`은 명령줄에 이 프로필 경로가 있는 프로세스만 끝낸다
  - `node tools/browser/stop.mjs [--chrome | --firefox] [--force]`: 시험 브라우저를 닫는다 (기본은 둘 다, 꺼져 있으면 건너뜀, 다른 작업 폴더가 잠금을 잡았으면 `--force` 없이는 건너뜀)
  - `node tools/browser/install-script.mjs [--firefox] [--dev] [url]`: Tampermonkey에 스크립트를 설치·업데이트한다 (두 브라우저 모두 설치 버튼까지 누름, 사용자 확인 불필요). 기본은 이 작업 폴더에서 빌드한 디버그 빌드(`<시험 서버>/dist/AfterClip.debug.user.js`). 빌드한 뒤 다시 실행한다. 배포 빌드는 `<시험 서버>/dist/AfterClip.user.js`, `--dev`는 개발 서버 설치본(버전 `….0`). 다른 작업 폴더가 잠금을 잡고 있으면 설치하지 않는다
  - 개발 서버 설치본이 https 사이트에서 `127.0.0.1`을 부르므로 시험 프로필은 로컬 네트워크 접근 검사를 끈다 (`chrome.mjs` `--disable-features=LocalNetworkAccessChecks`, `firefox.mjs` `network.lna.*`)
  - `node tools/browser/check-site.mjs [--firefox] [--keep] [url] [초]`: 지원 사이트를 열어 `[AfterClip]` 콘솔 로그와 video 상태를 출력한다. 끝나면 연 탭을 치운다 (`--keep`이면 남김)
  - `node tools/browser/check-embed-shot.mjs`: `test/embed.html`(Chrome)에서 YouTube iframe 영상 위 스크린샷 버튼과 iframe 초점 Ctrl+C가 클립보드에 이미지를 넣는지 본다 (iframe은 `clipboard-write`가 막혀 최상위가 대신 씀)
  - `node tools/browser/check-embed.mjs [--firefox] [녹화초]`: `test/embed.html`(지원 사이트가 아닌 최상위 localhost + YouTube iframe)을 열고, 최상위에 포커스를 두고 마우스는 iframe 위에서 Ctrl+S → iframe 녹화본이 최상위로 넘어와 내려받아지는지 본다. 파일은 `afterclip\downloads\chrome\`·`afterclip\downloads\firefox\`에 생긴다 (Chrome은 CDP로, Firefox는 프로필 설정으로 폴더를 정함). 녹화가 이미 돌고 있어야 한다: 프로필의 YouTube 동작이 수동이면 영상 위 녹화 시작 버튼을 먼저 누른다
- 시험 스크립트는 `withBrowser(async (browser) => { … })`(`chrome.mjs`·`firefox.mjs`)로 붙는다. 붙을 때 시험 브라우저 잠금을 잡는다 ("여러 세션이 동시에 작업할 때"). `connect()`를 직접 쓰면 **오류가 나도 `browser.disconnect()`를 부르도록 try/finally**로 감싼다. 출력을 `| head`로 자르면 쓰기 오류로 죽어 끊지 못하므로 `process.stdout.on('error', () => {})`를 둔다. Firefox BiDi는 세션을 하나만 열고, 끊지 않고 죽은 스크립트의 세션은 Firefox를 다시 띄울 때까지 남아 다음 연결이 "Maximum number of active sessions"로 막힌다 → `node tools/browser/firefox.mjs restart`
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

## 꼭 알아야 할 브라우저 동작

모두 실험으로 확인한 내용이다.

### 소리 캡처 (Chrome: `captureStream` + `MediaStreamTrackProcessor`)

- **`MediaStreamTrackProcessor`의 기본 대기열은 약 10조각(200ms)이다.** 페이지의 긴 작업 동안 오래된 소리 조각이 조용히 버려지므로 `maxBufferSize`를 크게(500) 준다.
- **도착 시각으로 소리 위치를 정하면 안 된다.** 메인 스레드 상태에 따라 수백 ms씩 흔들린다.
- **44.1kHz 캡처 트랙은 512샘플(11.6ms) 조각에 20ms 단위로 끊긴 타임스탬프가 붙어** 조각마다 ±20ms씩 흔들린다. 소리 위치는 받은 샘플 수로 이어 가고, 타임스탬프는 60ms 넘게 벌어질 때만 빠진 구간으로 본다.
- **video 소스가 바뀌면 `captureStream` 스트림에 새 소리 트랙이 추가되고, 이전 트랙은 `live`인 채 데이터만 끊긴다.** 새 트랙이 생기면 갈아타야 한다. 캡처 트랙의 샘플레이트는 원본을 따른다 (44.1kHz 소스면 44.1kHz).

### 소리 볼륨과 Web Audio 그래프

- **`captureStream`(Firefox `mozCaptureStream` 포함) 소리는 요소의 볼륨·음소거가 적용되기 전 소리이고, `createMediaElementSource` 그래프의 소리는 적용된 뒤 소리다** (Chrome·Firefox 공통). 캡처 소리는 음소거나 볼륨 0.2·0.3에서도 원래 크기로 녹화되고, 그래프 소리는 음소거하면 무음이다.
- **`createMediaElementSource`는 요소마다 한 번만 되고, 연결한 뒤에는 그 요소 소리가 항상 그 그래프를 거친다.** AudioContext가 멈춘 상태에서 연결하면 원래 소리가 끊긴다.
- **Firefox는 캡처해도 원래 소리 출력이 그대로지만, 그래프를 붙이면 요소 볼륨이 곡선 대신 선형으로 적용돼 페이지 소리가 커진다** (Windows 세션 출력 측정, 볼륨 0.5에서 출력 0.173 → 0.244).

### Firefox 소리 (MediaRecorder)

Firefox 소리 파이프라인을 캡처 트랙 → MediaRecorder로 정한 이유: ScriptProcessor는 싱크가 수백 ms씩 어긋나고("폴백 소리" 참고), 그래프를 붙이면 페이지 소리가 커진다("소리 볼륨과 Web Audio 그래프" 참고). 캡처 트랙을 바로 넣으면 AudioContext가 필요 없어 자동 재생 정책으로 사용자 동작을 기다리지도 않는다 (그래프 파이프라인은 동작 전까지 소리가 비었다). 캡처 스트림을 못 쓰면 그래프 소리를 GainNode로 1/볼륨만큼 되돌려 넣는다.

- **MediaRecorder는 오디오 스레드에서 인코딩해 메인 스레드가 바빠도 소리가 빠지지 않는다** (250ms 긴 작업이 400ms마다 있어도 삐 소리 간격 1.000초). 녹음 시각은 조각 도착 시각의 최솟값으로 실제 경과 시간에 잇고, `outputLatency`(약 40ms)만큼 뒤로 민다.

### 폴백 소리 (ScriptProcessor)

- **ScriptProcessor는 메인 스레드에서 두 버퍼를 번갈아 쓴다.** 조각이 짧으면(2048) 250ms짜리 긴 작업마다 소리가 덮어써져 사라진다 → 최대 16384.
- **Chromium의 ScriptProcessor는 받은 샘플이 `playbackTime`보다 초당 약 5ms 모자란다.** 빈 구간 판정을 60ms로 두면 싱크가 톱니처럼 어긋나므로 이 파이프라인은 5ms.
- **Firefox의 ScriptProcessor `playbackTime`은 입력 소리가 빠진 것을 알려 주지 않는다.** 페이지가 바쁘면 소리가 빠지는데 `playbackTime`은 그대로이고, 반대로 빠진 게 없는데 건너뛰기도 한다 → 싱크가 수백 ms씩 어긋났다.

### 소리 인코딩·먹싱

- **소리 공백은 타임스탬프로 나타낼 수 없어 무음 샘플로 채워야 한다.** Chrome AAC 인코더는 입력 타임스탬프를 무시하고 샘플 수로만 시간을 매기고, MP4 소리 트랙도 빈 구간을 표현하지 못해 패킷 타임스탬프의 공백이 먹싱할 때 사라진다. 어느 쪽이든 뒤 소리가 앞당겨지므로 인코더 입력은 항상 빈틈없이 잇는다.
- **Firefox(160)는 WebCodecs AAC 인코딩을 지원하지 않는다.** 소리는 Opus.

### 영상 캡처·인코딩·먹싱

- **Firefox `requestVideoFrameCallback`은 부하가 없어도 화면에 그린 프레임의 약 18%에서 불리지 않는다** (`presentedFrames`가 2씩 뜀). 30fps·60fps 원본 모두 약 24.5fps로 담겼다. 녹화 코드와 무관하고(재생만 하는 영상도 같음), 화면 주사율(60·144Hz)·요청 시점(콜백 안·rAF·setTimeout)·`media.video-queue.send-to-compositor-size`와도 무관하다. `video.currentTime`도 같은 프레임에서만 바뀐다. 반면 `mozPaintedFrames`는 프레임마다 1씩 늘고, 그때 `new VideoFrame(video)`는 매번 다른 프레임이다 → `capture/video-source.js`가 rAF에서 이것으로 잡는다 (`media.video_stats.enabled`가 꺼져 있으면 `mozPaintedFrames`가 늘 0이라 rVFC로).
- **Firefox에서 1080p 영상을 720p 캔버스(`OffscreenCanvas` 2D)에 그려 `VideoFrame`을 만들면 프레임당 약 16ms가 메인 스레드에 든다** (Chrome 0.3ms. `imageSmoothingQuality`는 두 브라우저 모두 속도·화질 차이 없음). 원본 프레임을 설정 크기가 다른 인코더에 그대로 넣으면 인코더가 맞춰 주고 0.1ms 아래다 (Chrome·Firefox 160 하드웨어·소프트웨어 H.264).
- **Firefox `new VideoFrame(video).timestamp`는 재생 위치와 무관한 값이다** (수 초씩 차이). 쓰지 않는다.
- **교차 출처 영상은 `new VideoFrame(video)` 한 장만 만들어 봐도 `SecurityError`가 난다** (Chrome·Firefox 160). 녹화를 켜기 전 녹화 가능 여부 확인(`manager.js` `probe`)에 쓴다.
- **1080p 하드웨어 H.264(`avc1.640033`)는 설정 비트레이트를 거의 그대로 따른다** (8Mbps 설정 → 실측 7.83Mbps).
- **Firefox(160) H.264 인코더의 avcC(`decoderConfig.description`)는 깨져 있다**: SPS·PPS 앞에 NAL 헤더 바이트가 한 번 더 붙고(`67 67 64 …`, `68 68 ce …`) 예약 비트가 0이다. Firefox 디코더는 그래도 풀지만 Windows 탐색기(Media Foundation)는 영상을 34×4294967286·코덱 `avc1` GUID로 보여 준다. 키프레임마다 정상 SPS·PPS가 함께 들어 있어 `encode/avcc.js`가 그것으로 avcC를 다시 만든다 (Chrome은 키프레임에 SPS·PPS가 없어 받은 avcC를 그대로 씀).
- **Firefox H.264 인코더는 B-프레임을 쓰고**, GOP 경계에서 시각이 어긋난다: 앞 GOP의 마지막 프레임이 다음 키프레임보다 늦거나(최대 49ms), 새 GOP의 프레임이 앞 GOP 끝보다 이르다(약 7ms). Mediabunny는 키 패킷이 지금까지의 최대 시각보다, 일반 패킷이 자기 GOP 이전의 최대 시각보다 작으면 저장을 거부한다 → `mux/mp4.js`의 `alignGops`가 해당 프레임만 1µs 간격으로 옮긴다 (뒤 영상 전체를 밀면 보정이 쌓인다).

### 페이지·UI

- **`alert()`는 메인 스레드를 막아 녹화를 끊는다.** 알림은 `ui/toast.js`를 쓴다.
- **전체 화면 중에는 레이어(Shadow DOM 호스트)를 전체 화면 요소의 자식으로 추가해야 보이고 눌린다.** `<video>`·`<iframe>` 자체가 전체 화면이면 그 안의 자식은 그려지지 않고, Shadow DOM 안 요소가 전체 화면이면 `document.fullscreenElement`는 바깥 호스트라 열린 `shadowRoot.fullscreenElement`를 따라 내려가야 한다 (`ui/layer.js`). 전체 화면 요소 밖에서 popover로 띄운 레이어는 보이기는 해도 Firefox에서는 클릭이 전체 화면 요소로 간다 → 설정 창은 전체 화면 iframe에 넘기거나 전체 화면을 빠져나와 연다 (Firefox·Chrome 실제 전체 화면 7가지 경우 확인)
- **YouTube는 시청 페이지에서 영상이 끝나면 `<video>`를 위로 옮겨(y=-721~68) 아래 끝만 화면 맨 위 머리말 줄 뒤에 걸쳐 둔다.** 영상 전체 크기로 마우스 위치를 판정하면 머리말 줄 위에서 버튼 줄이 화면 맨 위에 뜨므로 화면에 보이는 부분만 본다 (`ui/pointer.js` `visibleRect`)
- **YouTube는 Trusted Types를 써서 `innerHTML` 대입이 막힌다.** DOM은 `createElement`로 만든다.
- **YouTube는 페이지 CSP 때문에 blob URL로 AudioWorklet 모듈을 불러올 수 없다.** Worker도 같다: `new Worker(blob URL)`은 Trusted Types에 막히고, 정책을 만들어 넘겨도 `script-src` 허용 목록에 `blob:`·`data:`가 없어 불러오지 못한다 (Tampermonkey CSP 설정 "자동").
- **Chrome의 `canvas.toBlob`(메인 스레드 `OffscreenCanvas.convertToBlob`도) PNG는 메인 스레드가 한가할 때 조금씩 인코딩한다.** YouTube에서 추천 영상으로 넘어간 직후처럼 페이지가 바쁘면 720p도 1~2초 밀린다. `toDataURL`은 바로 인코딩하지만 그동안 페이지를 멈춰(1080p 약 0.1초, 4K 0.15~0.4초) 4K면 녹화 시계가 그 구간을 잘라 낸다. `CompressionStream`도 압축이 메인 스레드에서 돈다.
- **Chrome 클립보드(`navigator.clipboard.write`)는 이미지로 `image/png`만 받고, 받은 PNG를 브라우저 프로세스에서 풀어 다시 압축해 넣는다** → 클립보드용 스크린샷은 압축 없는 PNG(zlib stored 블록)를 행 단위로 10ms씩 나눠 만든다 (`output/screenshot.js` `rawPng`. 4K 한 번에 최대 약 70ms, 대부분 첫 `getImageData`). 압축 없는 PNG도 받아 주고 꺼낸 픽셀이 원본과 같다.
- **다른 프로세스의 프레임에 큰 ArrayBuffer를 postMessage로 넘기면(transfer 포함) 받는 쪽 메인 스레드가 통째로 복사하며 멈춘다** (Chrome 487MB: 보내기 0.37초, 받는 최상위 0.57초 멈춤). Blob으로 보내면 보내기는 바로 끝나고 받는 쪽이 `arrayBuffer()`로 비동기로 읽는다 (Chrome 0.77초·Firefox 1.4초, 그동안 브라우저(메인) 프로세스가 같은 크기를 잠깐 들고 있음) → 편집 창 녹화(`frames.js` `packClip`)
- **Firefox는 재생 중 YouTube가 영상 소스를 바꾸는 순간 `new VideoFrame(video)`가 InvalidStateError를 낸다** ("The video has not been initialized yet"·"not ready yet"). 그 프레임만 건너뛴다 (`capture/video-source.js`. 교차 출처 SecurityError는 그대로 멈춤)

### 탭 사이 blob URL

- **페이지는 다른 출처가 만든 blob URL을 읽을 수 없다** (Chrome·Firefox. 같은 출처의 다른 탭은 읽음). 다른 출처 탭 안에 만든 쪽과 같은 출처 iframe을 띄워도 못 읽는다 (최상위 사이트마다 나뉨. Firefox는 `privacy.partition.bloburl_per_partition_key`, 기본 켜짐).
- **Chrome은 확장 페이지가 어느 출처의 blob URL이든 읽는다.** Chrome Tampermonkey(5.5)는 `GM_xmlhttpRequest`의 blob URL을 확장 쪽(offscreen 문서)에 넘겨 읽으므로 다른 출처 탭이 만든 blob도 받는다 (`@connect` 없이, 4K 압축 없는 PNG 33MB 0.3~0.4초).
- **Firefox는 확장 페이지도 다른 출처의 blob URL을 읽지 못한다**: blob URL은 만든 출처를 포함(`Subsumes`)하는 쪽만 읽을 수 있고(`ContentPrincipal::MayLoadInternal`), 확장 호스트 권한(`AddonAllowsLoad`)은 그 뒤라 보지 않는다. 브라우저 콘솔에 "보안 오류: …의 내용은 blob:…(으)로부터 읽을 수 없습니다". 그래서 Firefox Tampermonkey(5.5)는 blob URL을 탭 안에서 `fetch`하고, 실패하면 처리하지 않아 `onerror`·`ontimeout` 없이 멈춘다.
- **AdGuard for Windows의 `GM_xmlhttpRequest`는 blob URL을 같은 출처 탭에서도 읽지 못한다** (상태 500). 요청을 `local.adguard.org`로 보내 브라우저 밖 프록시가 받아 오기 때문이다. AdGuard는 localhost·LAN 주소 페이지에는 스크립트를 넣지 않는다.
- **AdGuard에는 `GM_addValueChangeListener`가 없다.** 프레임 사이 명령(bus)·다른 탭 연결·다른 탭의 설정 변경 반영이 모두 이것에 기댄다. 그래서 `main.js`는 `GM_info.scriptHandler`가 AdGuard면 아무것도 시작하지 않고 지원 사이트 최상위에 "Tampermonkey에 설치해 주세요" 알림만 띄운다. 다른 스크립트 관리자에 이것이 없으면(`HAS_LISTENER`) 브리지·탭 연결을 만들지 않고 프레임마다 연결되지 않은 iframe처럼 따로 돈다 (부르면 최상위가 `createApp` 전에 예외로 멈췄다).

## 설계 요점

- 영상과 소리는 같은 `PlaybackClock`을 쓴다. 이 시계는 일시정지·버퍼링·탐색·탭 숨김 중에는 멈춘다. 100ms마다 스스로 확인해서, 300ms 넘게 확인하지 못했으면 그 구간을 잘라낸다. 소리는 잘라낸 길이만큼 뒤이어 들어오는 소리를 버린다.
- 링 버퍼는 키프레임 단위(GOP)로 버리므로 꺼낸 데이터는 항상 키프레임으로 시작한다. 키프레임은 1초마다 강제한다.
- 출력 해상도는 세션 시작 때 정한다 (짧은 변 `outputShortSide`). MP4 영상 트랙 하나에서 해상도를 바꾸기 어려우므로, 원본 해상도가 바뀌어도 출력 크기는 그대로다. 프레임은 원본 크기로 인코더에 넣고 인코더가 출력 크기로 맞춘다 (WebCodecs 명세가 요구하는 동작. 비율을 지키지 않으므로 녹화 중 원본 비율이 바뀌면 화면이 늘어난다).
- 소리 형식(샘플레이트·채널)은 세션의 첫 소리로 고정하고, 다른 형식은 `FormatConverter`로 변환한다.
- 재생 시계는 흐른 구간을 기록해 두어, 늦게 도착한 소리(MediaRecorder)의 실제 경과 시간 기준 시각도 녹화 시간으로 바꾼다 (`clock.mapWall`). 시계가 멈춰 있던 때의 소리는 버린다.
- 편집 창은 연 순간의 버퍼 전체를 패킷 참조로 잡는다 (복사 없음). 녹화는 그대로 이어지고, 창이 떠 있는 동안 링 버퍼에서 밀려난 패킷만큼 메모리를 더 쓴다 (최대 버퍼 2배). iframe 영상은 최상위에 사본을 넘긴 뒤 iframe이 잡은 것을 놓으므로 iframe 버퍼 1배 + 최상위 사본 1배다 (`savedByTop`·`markSaved`는 잡은 녹화를 참조하지 않게 따로 만든다). 구간 저장은 다시 인코딩하지 않으므로 시작이 키프레임(1초 간격)에 맞춰진다.
- 영상 실패는 세션 전체를 멈추고, 소리 실패는 영상만 계속 녹화한다. 저장 결과의 `info.audioNote`에 소리가 없거나 부족한 이유가 담긴다.

## 여러 세션이 동시에 작업할 때

- **세션마다 git 워크트리 하나·기능 브랜치 하나**를 쓴다. 한 작업 폴더에서 두 세션이 브랜치를 바꾸거나 같은 파일을 고치지 않는다. 메인 작업 폴더는 `develop`에 두고 브랜치를 바꾸지 않는다.
  - 기능 브랜치는 `develop`에서 만들고, 끝나면 `develop`에 **스쿼시 머지**(`git merge --squash`)한다. `main`은 푸시하면 바로 배포되므로 기능 브랜치를 바로 합치지 않는다. 머지한 브랜치와 워크트리는 지운다.
  - 워크트리는 `.claude/worktrees/<이름>`에 만든다(`.gitignore`에 있다). 새 워크트리에는 `node_modules`가 없으므로 먼저 `pnpm install`을 한다. 시험 서버(`dev:test`)의 포트·상태 파일은 작업 폴더마다 따로라 서로 섞이지 않는다.
- 작업 하나를 마칠 때
  1. 기능을 바꿨으면 같은 작업 안에서 PROGRESS.md·TESTLOG.md를 갱신한다 ("규칙").
  2. 커밋한다. 워크트리의 기능 브랜치면 요청이 없어도 커밋한다 (사용자는 커밋된 내용만 볼 수 있다). 시험 수치를 잰 뒤에 고친 것도 빠짐없이 커밋해, 턴이 끝날 때 워크트리에 커밋하지 않은 변경이 남지 않게 한다. `develop`에 스쿼시 머지하는 것과 푸시는 요청받았을 때만 한다.
  3. 시험 브라우저에 개발 서버 설치본(`--dev`)을 설치했으면, 시험 서버를 내리기 전에 디버그 빌드로 되돌린다: `pnpm build:debug` → `pnpm browser:install` (`--firefox`도 썼으면 그쪽도). 설치 도구는 시험 서버로 파일을 받으므로 서버를 내린 뒤에는 설치할 수 없다. 개발 서버 설치본은 서버가 꺼지면 돌지 않아, 남겨 두면 다른 시험이 YouTube 등에서 스크립트를 기대할 때 실패한다.
  4. 띄운 시험 서버를 `pnpm dev:test:stop`으로 내린다 (이 작업 폴더가 잡은 시험 브라우저 잠금도 함께 풀린다).
  5. 시험 브라우저는 사용자가 거들어야 하는 경우가 아니면 `pnpm browser:stop`으로 닫는다.

### 사용자가 다른 워크트리의 브랜치를 볼 때

메인 작업 폴더를 detached HEAD로 바꾼다. 한 브랜치는 한 워크트리에서만 체크아웃할 수 있어 `git switch <브랜치>`는 막히기 때문이다. 메인 작업 폴더에서 띄운 `pnpm dev`(3100)와 이미 설치한 Tampermonkey 스크립트를 그대로 쓸 수 있다.

```bash
git worktree list                 # 브랜치와 워크트리 폴더 확인
git switch --detach <브랜치>      # 그 브랜치의 마지막 커밋을 본다
git switch develop                # 다 봤으면 develop으로 돌아온다
```

- detached HEAD에는 **커밋된 내용만** 보인다. 그래서 워크트리 작업은 요청이 없어도 커밋해 두고, 사용자에게 확인을 부탁할 때는 브랜치 이름과 위 명령을 함께 알린다.
- 이것은 사용자가 보기 위한 예외다. 에이전트는 메인 작업 폴더의 HEAD를 바꾸지 않고, detached 상태에서 고치거나 커밋하지 않는다 (고칠 것은 그 브랜치의 워크트리에서). 메인 작업 폴더가 detached HEAD이면 사용자가 검토 중인 것이니 그대로 둔다.
- 브랜치에서 `package.json` 의존성이 바뀌었으면 `pnpm install`, 머리글·버전이 바뀌었으면 Tampermonkey 스크립트를 다시 설치해야 한다. `develop`으로 돌아온 뒤에도 마찬가지다.
- 코드만 훑어볼 때는 바꿀 필요 없이 `git diff develop...<브랜치>`나 워크트리 폴더를 직접 연다.

### 시험 브라우저 잠금

Tampermonkey 전용 프로필(Chrome 9333·Firefox 9334)은 한 번에 한 작업 폴더만 쓴다. 시험 프로필의 Tampermonkey에는 스크립트가 하나만 설치되어(이름이 같아 덮어씀), 다른 세션이 설치하면 내 시험이 그 세션의 코드로 돌아가기 때문이다. `tools/browser/lock.mjs`가 브라우저마다 잠금을 둔다 (`<프로필 폴더>\locks\`).

- `chrome.mjs`·`firefox.mjs`의 `connect()`(`withBrowser` 포함)가 붙을 때 잠금을 잡는다. 다른 작업 폴더가 잡고 있으면 오류를 내고 멈춘다. 그때는 다른 브라우저(Chrome ↔ `--firefox`)를 쓰거나 그 세션이 끝나기를 기다린다. 끝난 것을 확인했을 때만 `AFTERCLIP_LOCK_STEAL=1`로 가져온다.
- 잡은 작업 폴더의 시험 서버가 떠 있거나 30분 안에 썼으면 살아 있는 잠금으로 본다. 둘 다 아니면 버려진 잠금으로 보고 가져간다.
- 잠금은 `pnpm dev:test:stop`(이 작업 폴더의 잠금 모두)이나 `pnpm browser:stop`(닫은 브라우저)으로 풀린다.
- `browser:stop`·`firefox.mjs restart`와 Stop 훅은 다른 작업 폴더가 잡은 브라우저를 닫거나 알리지 않는다 (억지로 닫을 때만 `--force`).
- 잠금을 잡았을 때 다른 작업 폴더가 설치한 스크립트가 남아 있으면 알린다. 그러면 `pnpm browser:install`로 다시 설치한다.
- `puppeteer.launch`로 새 프로필을 띄우는 시험("실제 브라우저 시험")은 잠금이 없다. 여러 세션이 함께 띄우면 창이 같은 자리에 겹쳐 가려지므로(전체 화면·초점 시험이 흔들림) 수치를 잴 때는 한 번에 하나만 띄운다.

### 머지 충돌 줄이기

- **버전**(`package.json`)은 기능 브랜치에서 올리지 않는다. `develop`에 머지한 뒤 배포할 때 올린다.
- 스쿼시 머지 전에 `develop`을 rebase해 PROGRESS.md·TESTLOG.md·AGENTS.md 등의 충돌을 브랜치 쪽에서 푼다. TESTLOG.md는 맨 위에 붙이므로 자주 겹친다.
- 여러 기능이 함께 쓰는 파일(`app.js`·`manager.js`·`replay-session.js`·`defaults.js`·`ui/settings.js` 등)을 크게 바꿔야 하면 그 변경을 먼저 작은 브랜치로 `develop`에 넣고, 다른 세션은 rebase해 받는다. 두 세션이 같은 공용 파일을 동시에 고치지 않는다.
