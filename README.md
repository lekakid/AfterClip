# AfterClip

방금 지나간 장면을 MP4로 남기는 유저스크립트입니다.

영상을 보는 동안 최근 몇십 초를 메모리에 계속 녹화해 두었다가, 저장 버튼을 누르면 그 구간을 MP4로 내려받습니다. "방금 그거 저장할걸" 싶은 순간을 뒤늦게 건질 수 있습니다.

## 설치

1. [Tampermonkey](https://www.tampermonkey.net/)를 설치합니다.
2. **[AfterClip 설치](https://github.com/lekakid/AfterClip/releases/latest/download/AfterClip.user.js)** 를 눌러 스크립트를 설치합니다.

새 버전이 나오면 Tampermonkey가 알아서 업데이트합니다.

- 브라우저: Chrome 117 이상, Firefox 130 이상 (WebCodecs를 씁니다)
- 확장: Tampermonkey만 지원합니다 (Violentmonkey 등은 지원하지 않음)

## 쓰는 법

영상에 마우스를 올리면 오른쪽 위에 버튼 줄이 나타납니다.

| 버튼 | 클릭 | 오른쪽 클릭 |
| --- | --- | --- |
| ● / ■ 녹화 | 녹화 시작 / 중단 | 버퍼를 비우고 중단 |
| 저장 | 최근 N초를 바로 저장 | 편집 창 열기 |
| 스크린샷 | 클립보드에 복사 | PNG 파일로 저장 |
| 설정 | 설정 창 열기 | |

클릭과 오른쪽 클릭 동작은 설정에서 서로 바꿀 수 있습니다. 버튼 줄은 왼쪽 손잡이로 끌어 옮길 수 있고(사이트별로 기억), 손잡이를 두 번 누르면 기본 위치로 돌아갑니다.

### 단축키

마우스가 영상 위에 있을 때만 동작합니다. 설정에서 바꾸거나 끌 수 있습니다.

녹화 시작/중단 말고는 다른 창에 띄운 영상에도 먹습니다. 다른 창에서 작업하다가 마우스만 그 영상 위에 올리고 누르면 됩니다. 같은 창의 뒤쪽 탭은 숨겨지면 녹화가 멈추므로 해당하지 않습니다.

| 키 | 동작 |
| --- | --- |
| (없음) | 녹화 시작 / 중단 |
| (없음) | 녹화 저장: 최근 저장 길이만큼 바로 저장 (녹화 중일 때만) |
| (없음) | 편집 창 열기 (녹화 중일 때만) |
| Ctrl+S | 스크린샷을 PNG 파일로 저장 |
| Ctrl+C | 스크린샷을 클립보드에 복사 (글자를 선택해 두었으면 평소대로 복사) |

(없음)은 기본으로 꺼져 있어 설정에서 키를 정해야 합니다. 편집 창이 떠 있으면 녹화 저장·편집 창 단축키는 고른 구간을 저장합니다.

### 편집 창

저장하기 전에 구간을 고를 수 있습니다. 소리까지 미리 듣고, 타임라인의 시작·끝 손잡이나 시간 입력으로 구간을 정한 뒤 저장합니다. 다시 인코딩하지 않아 저장이 빠르고 화질이 그대로이며, 대신 시작 위치는 키프레임(1초 간격)에 맞춰집니다.

| 키 | 동작 |
| --- | --- |
| Space | 재생 / 일시정지 |
| ← / → | 한 프레임 이동 (Shift: 1초) |
| I / O | 지금 위치를 시작 / 끝으로 |
| M | 음소거 |
| Enter | 고른 구간 저장 |
| Esc | 닫기 |

## 설정

Tampermonkey 메뉴의 "설정"이나 영상 위 설정 버튼으로 엽니다.

- **사이트별 동작**: 사이트마다 수동(시작 버튼을 눌러야 녹화, 기본)·자동(재생하면 바로 녹화)·사용 안 함을 고릅니다.
- **녹화**: 저장 길이(기본 30초, 최대 5분), 출력 해상도(480p / 720p(기본) / 1080p). 비트레이트는 해상도에 맞춰 정해집니다.
- **영상 위 버튼**: 끄면 Shift를 누른 채 영상에 마우스를 올릴 때만 나타납니다.
- **스크린샷**: 셔터음 켜고 끄기, 버튼 동작 바꾸기.

## 지원 사이트

네이버(치지직·TV·스포츠), SOOP(아프리카TV), 다음·카카오TV, YouTube, Twitch, Kick, 트위캐스(TwitCasting), Vimeo, X(트위터), Instagram, TikTok, Reddit, Bilibili, Facebook, Dailymotion, Streamable

다른 사이트에 박힌 위 사이트의 영상(예: 블로그 안의 YouTube 임베드)도 녹화할 수 있습니다.

## 알아 둘 점

- 녹화는 브라우저 메모리에만 담기고, 저장 버튼을 누를 때만 파일이 생깁니다. 아무 데로도 보내지 않습니다.
- DRM이 걸린 영상(넷플릭스 등)과 일부 교차 출처 영상은 녹화할 수 없습니다. 이때는 버튼 줄에 녹화 불가로 표시됩니다.
- 탭을 백그라운드로 보내면 녹화가 끊기고 버퍼가 비워집니다. 다시 보면 새로 녹화합니다.
- 화질을 바꾸거나 다음 영상으로 넘어가는 등 영상 소스가 바뀌면 버퍼가 비워집니다.
- 녹화 중에는 CPU·메모리를 더 씁니다. 1080p 5분이면 약 500MB입니다.

## 개발

```sh
git clone -c core.symlinks=true -c core.longpaths=true https://github.com/lekakid/AfterClip.git
pnpm install
pnpm dev          # 개발 서버 (포트 3100), 시험 페이지 http://localhost:3100/test/replay.html
pnpm dev:test     # 자동화 시험용 개발 서버 (3101번부터 빈 포트)
pnpm build        # 배포 빌드 dist/AfterClip.user.js
pnpm build:debug  # 진단 기능이 든 디버그 빌드
```

`core.symlinks`는 `CLAUDE.md`(`AGENTS.md`를 가리키는 링크)를, `core.longpaths`는 Windows에서 깊은 `node_modules` 경로를 위한 것입니다. Windows에서 링크를 만들려면 개발자 모드나 관리자 권한이 필요합니다.

시험 페이지는 `pnpm install`만 하면 바로 열 수 있습니다. puppeteer 자동 측정과 Tampermonkey 실제 환경 시험은 Chrome·Firefox와 전용 프로필이 필요하니 [docs/testing.md](docs/testing.md) "처음 준비"를 따라 `pnpm browser:setup`으로 준비합니다.

`main`에 푸시하면 GitHub Actions가 배포 빌드를 release로 올립니다. `package.json` 버전이 바뀌었을 때만 새 release가 만들어집니다.

## 라이선스

[MIT](LICENSE)
