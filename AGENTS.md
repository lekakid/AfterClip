# AfterClip 작업 안내

페이지의 `<video>`를 녹화해 링 버퍼에 담아 두고, 요청하면 최근 N초를 MP4로 저장하는 유저스크립트. 저장 버튼은 편집 창(미리보기, 구간을 골라 저장)을 연다. 사이트별로 수동(시작 버튼으로 녹화, 기본)·자동(재생하면 바로 녹화)·사용 안 함을 고른다.
순수 JS(UI 라이브러리 없음), Vite + vite-plugin-monkey, MP4 먹싱은 Mediabunny, 연사 ZIP은 client-zip. 사용자 안내는 [README.md](README.md).

## 문서

이 파일에는 늘 지킬 규칙만 둔다. 자세한 내용은 `docs/`에 있으니 해당 작업 전에 읽는다.

| 문서 | 내용 | 언제 읽나 |
| --- | --- | --- |
| [docs/architecture.md](docs/architecture.md) | 모듈별 역할, 설계 요점, 문제를 고치며 정한 주요 동작 | 코드를 고치기 전 |
| [docs/browser-notes.md](docs/browser-notes.md) | 실험으로 확인한 브라우저 동작 (소리·영상 캡처, 인코딩, 전체 화면, CSP, blob URL) | 캡처·인코딩·먹싱·화면 코드를 고치기 전 |
| [docs/decisions.md](docs/decisions.md) | 사용자가 정한 것, 알려진 한계 | 동작을 바꾸자고 제안하기 전 |
| [docs/testing.md](docs/testing.md) | 시험 서버, 재현 시험 페이지 파라미터, puppeteer 시험, Tampermonkey 프로필 도구 | 시험하기 전 |
| [docs/parallel-work.md](docs/parallel-work.md) | 워크트리·브랜치·머지, 작업을 마칠 때 순서, 시험 브라우저 잠금 | 워크트리에서 작업할 때, 작업을 마칠 때 |
| [TESTLOG.md](TESTLOG.md) | 브라우저 동작과 되풀이될 현상의 근거 수치 (새 기록은 맨 위) | 브라우저 동작을 다시 재거나 근거를 확인할 때 |

## 규칙

- 응답, 코드 주석, 화면 문구, 커밋 메시지, 문서는 한국어로 쓴다.
- UI 라이브러리는 쓰지 않는다. 외부 의존성은 Mediabunny와 client-zip(연사 ZIP)만 쓴다 (추가하려면 먼저 묻는다). 개발 도구(`devDependencies`)는 Vite·vite-plugin-monkey와 시험용 `puppeteer-core`.
- 기능을 고친 뒤에는 `test/replay.html`로 재현·검증하고, 수치(길이, 빈 구간, 삐 소리 간격)로 확인한다 ([docs/testing.md](docs/testing.md)).
- **Claude 앱(데스크톱)의 브라우저 창에서는 시험하지 않는다.** 시험은 모두 설치된 Chrome·Firefox를 `puppeteer-core`로 띄워 직접 잰다. 사용자에게 수치를 부탁하지 않는다.
- 푸시는 요청받았을 때만 한다. 커밋은 `develop`·`main`에서는 요청받았을 때만 하고, **워크트리의 기능 브랜치에서는 요청이 없어도 작업 단위마다 커밋한다** (커밋하지 않은 워크트리 변경은 사용자에게 보이지 않는다).
- 여러 세션이 함께 작업할 때는 [docs/parallel-work.md](docs/parallel-work.md)를 따른다. 세션마다 워크트리 하나·기능 브랜치 하나, 메인 작업 폴더는 `develop`에 두고 브랜치를 바꾸지 않는다.
- 패키지 관리자는 **pnpm**이다(`package.json`의 `packageManager`). 워크트리마다 설치가 오래 걸리지 않게 패키지는 공용 store(`pnpm store path`)에 한 번만 받고 작업 폴더에는 하드 링크로 건다. `npm install`은 쓰지 않는다(`package-lock.json`이 다시 생긴다).
  - 스크립트는 `pnpm <스크립트> [인자]`로 부른다. pnpm은 `--`를 스크립트에 그대로 넘기므로 `npm run`처럼 `--`를 붙이지 않는다. 패키지에 딸린 실행 파일은 `npx` 대신 `pnpm exec`로 부른다.
  - 저장소는 `git clone -c core.symlinks=true -c core.longpaths=true`로 받는다 (git 설정은 저장소를 따라오지 않아 받을 때 켠다). `core.longpaths`가 없으면 pnpm의 깊은 `node_modules` 경로 때문에 `git worktree remove`가 "Filename too long"으로 실패하고, `core.symlinks`가 없으면 `CLAUDE.md`가 링크가 아니라 `AGENTS.md` 글자만 든 파일이 된다. 이미 받았으면 `git config core.longpaths true`·`git config core.symlinks true`를 켜고 `git checkout -- CLAUDE.md`로 링크를 다시 만든다 (Windows는 개발자 모드나 관리자 권한이 있어야 링크를 만든다).
- **이 안내 문서는 `AGENTS.md`를 고친다.** `CLAUDE.md`는 `AGENTS.md`를 가리키는 심볼릭 링크라, `CLAUDE.md`를 `sed -i` 등으로 고치면 링크가 일반 파일로 바뀐다. 고친 뒤 `CLAUDE.md`가 여전히 링크인지(`ls -l CLAUDE.md` → `CLAUDE.md -> AGENTS.md`) 확인한다.

## 문서 갱신

기능을 바꾸면 같은 작업 안에서 문서도 고친다.

- 지금 어떻게 동작하는지만 적는다. 예전 동작이나 바뀐 경위("~에서 ~로 바꿈")는 적지 않는다 (git에 있다).
- 모듈 역할·설계가 바뀌면 [docs/architecture.md](docs/architecture.md)의 해당 줄을 고친다. 문제를 고치며 정한 동작과 그 이유는 같은 문서 "주요 동작"에 적는다.
- 실험으로 확인한 브라우저 동작은 [docs/browser-notes.md](docs/browser-notes.md)에 적는다.
- 사용자가 결정을 내리거나 받아들인 한계는 [docs/decisions.md](docs/decisions.md)에 적는다.
- 사용자에게 보이는 동작(단축키, 설정, 지원 사이트)이 바뀌면 [README.md](README.md)도 고친다.
- [TESTLOG.md](TESTLOG.md)에는 아래 둘의 근거가 되는 측정만 맨 위에 `## 날짜 주제` 제목으로 붙인다. 잰 조건(브라우저·버전, 시험 페이지 파라미터, 사이트)을 함께 적는다.
  - 브라우저(사이트·스크립트 관리자 포함)에 대해 알아야 할 동작. 결론은 [docs/browser-notes.md](docs/browser-notes.md)에 적고, TESTLOG에는 그 근거 수치를 둔다.
  - 이후에도 자주 다시 생길 수 있는 현상(소리 싱크 어긋남, 메인 스레드 멈춤, 프레임 누락, 메모리 증가, 시험 환경의 함정 등)의 원인·크기를 보여 주는 수치.
  - 그 밖의 기능 확인 결과(통과 여부, 저장 길이·삐 소리·빈 구간 확인, 동작 변경 없는 회귀 확인), 화면 크기·위치, 빌드 크기는 남기지 않는다. 확인 결과는 커밋 메시지와 사용자 보고에 쓴다.

## 명령

- `pnpm dev`: 개발 서버 (포트 3100). **사용자가 직접 띄우는 서버**라 에이전트는 끄거나 시험에 쓰지 않는다. `.claude/launch.json`의 `dev` 설정과 같다. `preview_start`로 띄우면 Claude 앱 브라우저 창에 탭이 열리지만 그 탭에서는 시험하지 않는다.
- `pnpm dev:test` / `pnpm dev:test:stop`: **자동화 시험용** 개발 서버 (3101부터 빈 포트, 작업 폴더마다 따로). 시험할 때는 백그라운드로 띄운다. 자세한 것은 [docs/testing.md](docs/testing.md).
- `pnpm browser:chrome|firefox|install|check|stop|setup <인자>`: Tampermonkey 시험 프로필 도구 (처음 준비는 `pnpm browser:setup`) ([docs/testing.md](docs/testing.md) "Tampermonkey 실제 환경 시험"). 시험 스크립트는 브라우저를 닫지 않으므로, 사용자가 거들어야 하는 경우가 아니면 턴을 끝내기 전에 `pnpm browser:stop`으로 닫는다.
- `pnpm build`: 배포 빌드 `dist/AfterClip.user.js` 생성. `@version`은 `package.json` 버전 그대로다 (Tampermonkey는 버전이 올라가야 업데이트로 인식하므로 배포할 때 올린다).
- `pnpm build:debug`: 디버그 빌드 `dist/AfterClip.debug.user.js` 생성. 스크립트 이름·namespace가 같아 설치하면 배포 빌드를 덮어쓴다 (둘이 함께 돌지 않음).
  - 코드에서는 `__DEBUG_BUILD__`(vite.config.js `define`)로 나눈다. 개발 서버(시험 페이지)와 디버그 빌드는 `true`, 배포 빌드는 `false`라 그 분기 코드가 빠진다.
  - 디버그 빌드에만 있는 것: 설정 창 "디버그 모드"(저장 뒤 MP4 재분석·진단 로그 복사), `diagnose.js`(Mediabunny 읽기 기능), 저장 정보의 패킷 분석(`snapshot`). 스크린샷 PNG(ArrayBuffer)는 배포 빌드만 iframe에서 최상위로 transfer한다 (MP4는 Blob이라 두 빌드 모두 복사 없이 보냄).
- 배포: `main`에 푸시하면 GitHub Actions(`.github/workflows/release.yml`, pnpm 버전은 `packageManager`를 따름)가 배포 빌드를 만들어 release `v버전`으로 올린다 (`AfterClip.user.js`·`.meta.js`). 그 버전의 release가 이미 있으면 건너뛰므로, 배포하려면 `package.json` 버전을 올려 푸시한다. Actions에서 빌드할 때만 `@updateURL`(`.meta.js`)·`@downloadURL`이 `https://github.com/<저장소>/releases/latest/download/…`로 들어가고, 로컬·디버그 빌드에는 없다.
- develop pre-release: `develop`에 푸시하면(그리고 main의 Release 워크플로가 끝나면) `.github/workflows/prerelease.yml`이 배포 빌드를 pre-release `develop-latest`로 지우고 다시 올린다. 버전은 `package.json 버전.실행 번호`, 업데이트 주소는 `releases/download/develop-latest/…`, 설명 끝에 `(develop 빌드)`. release 목록은 태그 커밋 시각 순이라, 태그는 develop 내용 그대로인 지금 시각 커밋(브랜치에 없음)에 붙여 늘 맨 위에 둔다. `workflow_run` 트리거는 이 파일이 `main`에 있어야 동작한다.
- 콘솔의 `[AfterClip] 버전 …` 줄과 상태·저장 로그의 `version`으로 어느 빌드가 돌고 있는지 확인한다.

## 구조

```
src/
  main.js              진입점, 프레임·사이트별 시작
  app.js               사용자 기능 연결 (createApp)
  app/                 shot 스크린샷 · burst 연사 · save 저장·편집 창 · settings-flow 설정 창
  prefs/               sites 사이트 목록·동작 · defaults 기본값 · config GM 저장소
  link/                frames iframe ↔ 최상위 · tabs 다른 탭
  record/              manager 녹화 관리 · replay-session 세션 · ring-buffer · detector · guard 유료 콘텐츠 판별
  capture/             시계, 영상·소리 캡처
  encode/              H.264·AAC/Opus 인코더
  mux/                 mp4 먹싱 · pack 저장 정보
  output/              download · file-name 파일 이름 틀 · screenshot PNG · diagnose 진단
  ui/                  layer · toast · hotkey · pointer · overlay · settings · file-name-field · shutter · burst 연사 고르는 창
  ui/editor/           editor 편집 창 · preview 영상 · preview-audio 소리
test/                  replay.html · frame.html · blank.html · embed.html
tools/                 dev-test.mjs 시험 서버 · browser/ 시험 브라우저 도구
docs/                  개발 문서 (위 "문서")
```

모듈별 설명은 [docs/architecture.md](docs/architecture.md).

## 코드에서 늘 지킬 것

자주 밟는 것만 추렸다. 근거와 나머지는 [docs/browser-notes.md](docs/browser-notes.md).

- `alert()`는 메인 스레드를 막아 녹화를 끊는다. 알림은 `ui/toast.js`를 쓴다.
- YouTube는 Trusted Types로 `innerHTML` 대입을 막는다. DOM은 `createElement`로 만든다.
- 페이지 CSP 때문에 blob URL로 Worker·AudioWorklet을 불러올 수 없다.
- 소리 위치는 도착 시각이 아니라 받은 샘플 수로 잇고, 소리 공백은 무음 샘플로 채운다 (인코더·MP4가 타임스탬프 공백을 표현하지 못함).
- GM API는 `prefs/config.js`와 `main.js`만 직접 쓰고, 나머지는 넘겨받는다.
- 화면 층의 CSS는 `.css` 파일에 두고 `import CSS from './x.css?inline'`으로 가져온다. `?inline`을 빼면 Shadow DOM이 아니라 페이지 문서에 들어간다. 색·글꼴·모서리는 `ui/theme.css`의 `--ac-*` 변수를 쓰고 값을 직접 쓰지 않는다 ([docs/architecture.md](docs/architecture.md) `layer.js`).
