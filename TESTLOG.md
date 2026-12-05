# 시험 기록

기능을 고친 뒤 잰 수치. 다시 재서 비교할 기준값만 적고, 새 기록은 위에 붙인다. 코드 구조와 동작은 [docs/](docs/)에 있다.

## 2026-12-05 편집 창 모양: 키 안내 묶음·아이콘 버튼·볼륨 슬라이더 (Chrome·Firefox)

- `test/replay.html?ui=1&record=8`, 1600×1000 창, 편집 창 너비 960px: 키 안내 "탐색"·"편집" 두 줄 모두 한 줄(높이 20px), `<kbd>` 11개, 구분선·세로선 1px. 시작·끝 아이콘 버튼 30px. 재생·소리 버튼 묶음 가운데와 줄 가운데 차이 0px, 시간 왼쪽 끝 차이 0px (Chrome. 시간을 오른쪽에 두었을 때 Firefox도 같음)
- 소리 버튼에 마우스 → 슬라이더 34×137px 표시. 슬라이더 70% 높이 클릭 → 볼륨 0.26(Firefox 0.25)·GainNode 0.26, 휠 아래 2칸 → 0.16·🔈, 버튼 클릭 → 음소거·gain 0·"끔", 마우스를 치우면 닫힘(클릭 초점 남아도), M → 0.16으로 복귀. 그 뒤 구간 저장 정상
- 창 높이별 넘침(Chrome, 너비 1200): 900·760·640·520·481px 모두 0 (미리보기 최대 높이 `100vh − 310px`. 300px이면 760px 이하에서 1px 넘쳐 스크롤바), 470px은 낮은 창 모양(안내 숨김) 0
- 배포 빌드 280.98kB (gzip 88.09kB)

## 2026-12-05 편집 창 소리 빼고 저장 (Chrome)

- `test/replay.html?ui=1&record=12`, 편집 창에서 A 키로 켜고(버튼 클릭 두 번으로 다시 켜짐 확인) 전체 구간 저장: 토글 "🎞 영상만", 저장 버튼 "구간 저장" 그대로, 예상 2.1MB → 저장 12.38초 2.1MB, `hasAudio` false·`audioDropped` true·`audioNote` null, MP4 재분석 영상 366프레임·빈 구간 0·오디오 트랙 없음
- 토글 폭 107px·바탕 `rgba(255,255,255,.14)`로 켜짐·꺼짐 같음
- 같은 녹화를 다시 열면 "🎵 소리 포함"으로 시작, 그대로 저장: 12.99초 2.4MB, AAC 609패킷, 삐 소리 13개·`oddIntervals` 없음
- `test/frame.html?ui=1&record=12`(iframe 녹화 → 최상위 편집 창, 체크박스였을 때 잼): 소리 뺌 12.25초 오디오 트랙 없음, 그대로 12.77초 AAC 598패킷
- 배포 빌드 276.97kB (gzip 86.74kB)

## 2026-12-05 스크린샷 영상 시각 (Chrome·Firefox)

- `test/replay.html?ui=1`에서 영상을 멈추고 시각을 찍은 PNG와 찍지 않은 PNG의 픽셀 차이 영역 (네 구석 모두 대칭, 클립보드용 압축 없는 PNG와 파일용 PNG는 차이 0)
  - Chrome 1920×1080: 왼쪽 위 x 31~194, y 32~75 (글자 38px, 그림자 포함), 오른쪽 아래 x 1723~1886, y 1000~1043. 640×360: 왼쪽 위 x 11~66, y 11~25
  - Firefox 1920×1080: 왼쪽 위 x 31~196, y 32~75
- 라이브(캔버스 `captureStream`, duration Infinity): 차이 0 (찍지 않음)
- 설정 창 스크린샷 탭 "영상 시각 넣기"에서 왼쪽 아래를 골라 저장 → 파일 스크린샷 22242B → 24162B (시각 포함), 넣지 않음으로 되돌리면 원래 크기
- 배포 빌드 276.04kB (gzip 86.40kB)

## 2026-12-04 설정 창 설명 들여쓰기 (Chrome·Firefox)

- 설명 글 시작 x = 칸 왼쪽 끝 +7px (입력 칸 안 글자 위치), 체크박스 줄도 같음: Chrome 529, Firefox 681. 일반·녹화·스크린샷 탭 모든 설명 줄 같음 (단축키 탭 설명은 키가 겹칠 때만 글이 생김)
- 마우스 그림 줄: 그림 x = 다른 설명 x(Chrome 529, Firefox 681, 그림 12px), 동작 이름은 그림 뒤 4px(Chrome 545, Firefox 697)

## 2026-12-04 설정 창 클릭·오른쪽 클릭 동작 마우스 그림 (Chrome)

- 개발 서버 `test/blank.html` 설정 창: 녹화 탭 저장 버튼 기본 "왼쪽 칠함 바로 저장 · 오른쪽 칠함 편집 창", 바꾸기 체크 → "편집 창 · 바로 저장". 스크린샷 탭 기본 "클립보드 · PNG 파일". 화면 읽기용 글 "클릭: …", "오른쪽 클릭: …"과 title도 같음
- 칸 너비 고정(92px 두 칸): 저장 기본·바꿈, 스크린샷 기본 모두 두 그림의 x 위치가 같음(522·626px, 창 1280 폭), 동작 이름 넘침 없음

## 2026-12-04 화면 공통 변수 theme.css (Chrome)

- 빌드 크기: 배포 273,440B, 디버그 703,790B (변수 정의를 층마다 붙여 분리 직후보다 약 1.7KB 늘어남)
- 분리 직후 CSS와, 새 CSS의 `var(--ac-*)`를 `theme.css` 값으로 풀어 넣은 것을 `CSSStyleSheet`로 규칙별 비교: 규칙 수 같음. 다른 값은 맞춘 세 곳뿐 (`.len`·`.sites label` 글자 `#ddd` → `#eee`, 알림 보조 버튼 배경 `.18` → `.14`)
- 개발 서버 `test/blank.html`의 알림·설정 창 계산된 스타일: 오류 알림 `rgba(160,30,30,.95)`, 알림 `rgba(20,20,20,.92)`, 설정 창 `.box` `rgb(30,31,34)`·모서리 10px, 저장 버튼·선택한 탭 밑줄 `rgb(58,111,247)`
- 배포 빌드의 압축 CSS에서 `rgba(var(--ac-float-rgb), .78)` 표기 유지 확인

## 2026-12-04 화면 층 CSS를 파일로 분리 (Chrome)

- 빌드 크기: 배포 `AfterClip.user.js` 271,731B (분리 전 274,829B, CSS 압축분), 디버그 702,046B
- 개발 서버 `test/blank.html`에서 알림·설정 창: Shadow DOM `<style>`에 CSS가 들어가고 스타일 적용 (설정 창 `.back` 배경 `rgba(0,0,0,.45)`, 알림 `.t` 배경 `rgba(20,20,20,.92)`)
- 원본 CSS와 빌드의 압축 CSS를 `CSSStyleSheet`로 파싱해 규칙별 값 비교: 5개 파일 규칙 수 같음. 다른 것은 표기뿐 (`max-height: 480px` → `height <= 480px`, `background: transparent`/`none` → `0 0`)

## 2026-12-04 편집 창 단축키·스크린샷 파일 단축키 (Chrome, 시험 페이지)

- `replay.html?ui=1`, 기본 설정에서 영상 위 Ctrl+S → `__shots`에 PNG 1개(21,618B), MP4 저장 없음
- 편집 창 단축키(Alt+E로 켬) → 편집 창 열림, 한 번 더 → 고른 구간 저장(`info.edited` true, 7.87초). 녹화 저장 단축키(Alt+Q) → 바로 저장(`edited` false, 편집 창 안 뜸)
- `frame.html`, 최상위 초점·마우스는 iframe 영상 위: Ctrl+S → 최상위가 iframe PNG를 받아 내려받음(`__topSelfSaves` 1), 편집 창 단축키 → 최상위에 편집 창(`__topEditorOpened`)
- 예전 설정 옮기기: `saveHotkeyAction: 'edit'`만 저장돼 있으면 편집 창 Ctrl+S·스크린샷 파일 꺼짐(겹침), `hotkey: 'F9'`와 함께면 편집 창 F9·스크린샷 파일 Ctrl+S
- 설정 창 단축키 탭: 녹화·스크린샷 머리글 아래 다섯 줄, 설명 문구·안내문 없음
- 빌드: 배포 274,829B(+444B)·디버그 705,016B

## 2026-12-03 버튼 줄 위치 iframe 따로 저장 (Chrome, 시험 페이지)

- `replay.html?ui=1`(최상위)와 `frame.html?ui=1`(iframe)에서 손잡이를 끌어 `rr-overlayPositions` 확인: 최상위는 `localhost`, iframe은 `localhost (iframe)` 키로 저장. 최상위를 다시 옮겨도 iframe 값은 그대로 (y 0.1858 유지, 최상위만 0.3693)

## 2026-11-30 미리보기 영상 제외 (Chrome Tampermonkey, 개발 서버 설치본)
- 미리보기 영상의 자리: YouTube 첫 화면 `ytd-video-preview` 안 `a`(420×236), Bilibili `a.bili-video-card__image--link`(244×137), 치지직 `a._thumbnail…`(312×175), Kick `a.group`(237×133), SOOP 첫 화면 `#PREVIEW_PLAYER`(href 없는 `a`). 본 영상(YouTube 시청·Twitch 첫 화면·TikTok 탐색)은 링크 밖
- YouTube 첫 화면(자동 녹화): 고치기 전 미리보기 위에 버튼 줄이 뜨고 미리보기에서 `상시 녹화 시작`. 고친 뒤 버튼 줄 안 뜸·녹화 시작 안 함. Bilibili·치지직·Kick 미리보기 위 버튼 줄 안 뜸. YouTube 시청 페이지 본 영상 위에는 그대로 뜸
- 빌드: 배포 274,385B(+221B)·디버그 703,785B

## 2026-11-30 끝난 영상이 옮겨진 자리에서 버튼 줄 숨김 (Chrome Tampermonkey, YouTube `jNQXAC9IVRw` 19초)
- 끝나면 `<video>`가 (36,68 1052×789)에서 (36,−721)로 옮겨짐. 고치기 전: 다음 영상 자동 재생 전까지 마우스가 머리말 줄(y<68)을 지날 때마다 버튼 줄이 화면 맨 위(top=4)에 뜸. 고친 뒤: 그 동안 한 번도 안 뜸, 재생 중·다음 영상에서는 (884,78)에 그대로 뜸
- 빌드: 디버그 703,630B

## 2026-11-28 app.js 나누기 (app/shot·save·settings-flow, ui/pointer. 동작 변경 없음, Chrome)
- 빌드: 배포 274,164B(+1,031B)·디버그 703,281B(+1,166B). 배포 빌드에 진단 코드(`nonMonotonic`·`gapCount`) 없음
- `ui=1` 앱 경로: 스크린샷 파일 PNG 24,332B·클립보드 `image/png`·`capturePng` 압축 없는 PNG 691,702B(640×360), 설정 창 저장 버튼으로 닫히고 `설정 저장` 로그
- `manager=1` 14.93초, 싱크 −58ms. 편집 창 구간 저장 9.50초, 싱크 −56ms. iframe 편집 창(최상위 저장) 10.23초, 싱크 −82ms. 모두 빈 구간 없음·삐 소리 `oddIntervals` 없음
- `mux-gop`: GOP 9개 보정, MP4 끝 10초

## 2026-11-28 src 폴더 재분류 (동작 변경 없음, Chrome)
- 빌드 크기는 옮기기 전과 같음: 배포 273,133B·디버그 702,115B
- `record=15`: 영상 14.82초·소리 14.82초, 빈 구간 없음, 삐 소리 15개 `oddIntervals` 없음, 싱크 −71ms. `manager=1`: 14.96초, 싱크 −85ms
- `ui=1` 편집 창 구간 저장: 10.28초, 삐 소리 정상, 싱크 −85ms. `test/frame.html` iframe 편집 창(최상위가 저장): 10.18초, 싱크 −46ms
- `mux-gop`: GOP 9개 보정, MP4 끝 10초 (입력 끝 9.9999초)
- 스크린샷(`output/screenshot.js`) 640×360: 압축 없는 PNG 691,702B·압축한 PNG 24,332B, 둘 다 원본 프레임과 픽셀 차이 0

## 2026-11-28 녹화가 꺼진 시작 버튼 오른쪽 클릭으로 남은 녹화 비우기 (Chrome, `test/replay.html?ui=1&mode=manual`)
- 남은 녹화가 없을 때 오른쪽 클릭: 그대로 대기(idle)
- 5초 녹화 → 중단: 버퍼 5.0초 남음(held), 저장 버튼 활성, 시작 버튼 설명에 "오른쪽 클릭: 남은 녹화를 비움" → 오른쪽 클릭: 버퍼 0초·held 없음, 저장 버튼 비활성, 상태 "녹화 대기"
- 녹화 중 오른쪽 클릭(비우고 중단)·클릭(녹화 시작)은 그대로

## 2026-11-28 편집 창 큰 버퍼 실제 환경 (Tampermonkey 개발 서버 설치본, Chrome 158·Firefox 160)
- 저장 길이 5분·출력 1080p, YouTube 1080p 60fps(13.5Mbps)를 310초 녹화하고 저장 단축키로 편집 창을 엶. 시간은 단축키부터, 옮기기는 미리보기 프레임을 그릴 때까지
- Chrome YouTube 본 페이지: 301.2초·18035프레임·키프레임 299개(약 500MB)
  - 열기: 창 60ms, 첫 프레임 215ms, 썸네일 끝 242ms, 가장 긴 프레임 간격 119ms
  - 옮기기: 무작위 위치 평균 70ms(최대 166), 키프레임 바로 앞(GOP 끝) 평균 119ms(최대 185), 키프레임(시작 손잡이) 9ms, 한 프레임 앞으로 38ms(최대 72). 16ms마다 옮기기 2초: 120번 중 34번 그림·놓은 뒤 100ms. 실제 마우스 끌기 놓은 뒤 53ms
  - 메모리: 렌더러는 늘지 않음(패킷 참조), GPU 프로세스 +150MB(하드웨어 디코더)
- Chrome 임베드(`test/embed.html`, 최상위 localhost + YouTube iframe): 300.7초·482~487MB를 최상위로 복사
  - ArrayBuffer로 넘길 때(고치기 전): iframe 복사 292ms·보내기 370ms, 창 1310ms·첫 프레임 1429ms, 최상위가 받으며 572ms 멈춤
  - Blob으로 보냄: iframe 복사 360ms·보내기 9ms, 최상위 읽기 769ms(비동기), 창 1288ms·첫 프레임 1399ms, 가장 긴 멈춤 201ms
  - 메모리: 최상위 렌더러 +510MB(사본), iframe은 그대로(보낸 뒤 놓음), Blob을 받는 동안 브라우저 프로세스 +485MB(읽고 나면 놓음), GPU +160~210MB. 창을 닫으면 최상위 JS 버퍼는 풀림(프로세스 사설 메모리는 바로 줄지 않음)
  - 옮기기: 무작위 평균 63ms(최대 145), GOP 끝 119ms(최대 149), 키프레임 9ms, 한 프레임 37ms. 끌기 놓은 뒤 47~154ms
- Firefox YouTube 본 페이지: 시험 Firefox에서는 YouTube가 영상과 관계없이(3개, 녹화를 꺼도) 약 45초·2분마다 영상 소스를 갈아 끼우고 60초 넘게 재생하면 멈춤(무한 로딩) → 처음 30초 반복 재생, 버퍼는 마지막 교체 뒤 127.6초·7589프레임
  - 열기: 창 26ms, 첫 프레임 163ms, 썸네일 끝 421ms, 가장 긴 프레임 간격 78ms
  - 옮기기: 무작위 평균 74ms(최대 207), GOP 끝 79ms(최대 205), 키프레임 39ms, 한 프레임 61ms(최대 103). 끌기 놓은 뒤 43~108ms. GPU +280MB
  - 소스가 바뀔 때마다 `new VideoFrame(video)`가 InvalidStateError("The video has not been initialized yet")를 내 녹화가 멈추고 버퍼가 비던 것을 고침 → 그 프레임만 건너뜀
- Firefox 임베드 (Fission 끔, 30초 반복, 소스 교체 없음): 300.6초·17986프레임·키프레임 515개, 413.7MB
  - iframe 복사 247ms·보내기 105ms, 최상위 Blob 읽기 1398ms, 창 1808ms·첫 프레임 1930ms·썸네일 2194ms, 가장 긴 멈춤 365ms
  - 옮기기: 무작위 평균 90ms(최대 188), GOP 끝 68ms(최대 113), 키프레임 23ms, 한 프레임 45ms. 끌기 놓은 뒤 86~102ms
  - 메모리: 탭 프로세스 +490MB, 메인 프로세스 +395MB(탭을 치운 뒤 돌아옴), GPU +250~310MB

## 2026-11-28 편집 창 위치 (iframe 전체 화면·passive)
- 고친 코드 없음. 시험 페이지에 `test/frame.html?nobridge=1`(최상위에 스크립트 없음)·`h=360`(iframe 높이) 추가
- `test/frame.html?record=15` 15초 녹화 뒤 iframe `__app.edit()`, 구간 3~9초 저장 (Chrome `puppeteer.launch`, Firefox는 passive·nobridge `puppeteer.launch`, 전체 화면은 전용 프로필)
  - passive(`passive=1`): 두 브라우저 모두 최상위에 뜸(0.3초), 최상위 `__topDownloads`에 MP4, iframe `__result`에 `edited`·`frameHost`, 6초·삐 소리 `oddIntervals` 없음, 싱크 Chrome −87ms·Firefox 0ms
  - `<iframe>` 요소 전체 화면(최상위가 요청)·iframe 안 문서 전체 화면: 두 브라우저 모두 iframe 안에 뜸(`__topEditorOpened` 0), 1920 폭 창, 저장·닫기 버튼 hit test 통과, 구간 재생(소리 있음, `lagMs` 평균 1~2ms), 6초 저장, 전체 화면 유지, 삐 소리 정상, 싱크 Chrome −71~−91ms·Firefox −1~−8ms
  - 연결 없는 낮은 iframe(`nobridge=1&h=360`): iframe 안에 뜸(연결 대기로 1.6~1.8초), 544×344 창이 iframe 안에 들어감·안내 숨김·미리보기 302×170, 저장·싱크 정상
- Firefox 전용 프로필도 BiDi로 띄운 창은 `document.hasFocus()`가 false라 `requestFullscreen()`이 거부됨 (OS 전경으로 올려도 같음). 창 안에 OS 마우스 클릭(`SetCursorPos`+`mouse_event`)을 한 번 넣으면 초점이 들어가 전체 화면이 됨
- 실제 환경(Firefox Tampermonkey, Fission 끔, `test/embed.html` YouTube iframe, 디버그 빌드 1.1.0): 저장 버튼 오른쪽 클릭 → 최상위에 편집 창(9.5MB 받음), 재생 버튼 클릭으로 시간 진행, 구간 저장 클릭 1.4초 뒤 최상위가 13.98초 MP4(9.56MB) 내려받음, iframe 로그에 저장 정보(`frameHost` www.youtube.com, 소리 있음). YouTube 전체 화면(플레이어 전체 화면 버튼 클릭, iframe 안 요소가 전체 화면) + 저장 버튼 오른쪽 클릭 → iframe 안에 편집 창(0.6초, 1920×1080 화면에 960×759 창, 미리보기 그려짐), 재생 클릭으로 시간 진행, 구간 저장 클릭 1.5초 뒤 16.04초 MP4(10.89MB, 소리 있음)를 iframe이 묶어 최상위가 내려받음, 전체 화면 유지
- 실제 환경 Chrome(Tampermonkey 전용 프로필, 같은 시험): passive → 최상위에 편집 창(0.6초), 재생 진행, 구간 저장 1.2초 뒤 최상위가 18.93초 MP4(1080p 60fps, 32.12MB, 소리 있음) 내려받음, iframe에 저장 정보(`frameHost` www.youtube.com). YouTube 전체 화면 → iframe 안에 편집 창(0.7초), 재생 진행, 구간 저장 1.2초 뒤 22.56초 MP4(36MB)를 iframe이 묶어 최상위가 내려받음, 전체 화면 유지

## 2026-11-28 배포 빌드 minify
- 빌드: `AfterClip.user.js` 452.2KB → 272.1KB (gzip 84.9KB). 머리글·`@grant` 그대로. 디버그 빌드는 줄이지 않음 (700.7KB)
- Chrome Tampermonkey 시험 프로필에 배포 빌드를 설치해 YouTube에서 `[AfterClip] 버전 1.1.0  수동 녹화 Tampermonkey` 로그 확인 (녹화·저장은 재지 않음)

## 2026-11-28 AdGuard에서는 돌지 않고 안내만 (변경 알림 없는 관리자 대비 포함)
- Chrome(`puppeteer.launch`), `test/blank.html` 최상위(localhost, 사용자 사이트로 추가) + iframe(127.0.0.1)에 빌드본을 직접 넣고 GM API는 `GM_getValue`·`GM_setValue`·`GM_setClipboard`·`GM_xmlhttpRequest`·`GM_info`만 줌 (`GM_addValueChangeListener` 없음)
  - 고치기 전: 최상위·iframe 모두 `_GM_addValueChangeListener is not a function`으로 시작 중 멈춤 (최상위는 `createApp` 전이라 버튼·단축키 없음)
  - scriptHandler `AdGuard`: 최상위에만 알림 "AfterClip은 AdGuard에서 동작하지 않습니다 / Tampermonkey에 설치해 주세요"와 경고 로그, 녹화·버튼 없음. iframe은 아무것도 안 띄움
  - 그 밖의 이름: 둘 다 예외 없이 시작, 로그 `… (변경 알림 없음: 프레임·탭 연결 안 함)`
- 실제 AdGuard for Windows에서는 재지 않음 (AdGuard는 localhost에 스크립트를 넣지 않음)
- 빌드: `AfterClip.user.js` 452.2KB

## 2026-11-28 다른 창 스크린샷을 Chrome은 blob URL로 (Chrome 158·Firefox 161 Tampermonkey 시험 프로필)
- 미리 잰 것 (시험용 유저스크립트, `localhost` 탭이 만든 blob → `127.0.0.1` 탭이 `GM_xmlhttpRequest`): Chrome 1MB 0.13초·8MB 0.2초·33MB 0.3~0.37초, 내용 일치. base64를 GM 저장소에 실으면 33MB 1.5~2.1초 (보내는 탭 base64 0.25초 + `GM_setValue` 0.23초). Firefox는 다른 출처면 콜백 없이 멈춤, 같은 출처는 0.34~1.1초
- 창 A YouTube(1280x720) 위에 마우스, 창 B `test/blank.html`에서 Ctrl+C (키는 CDP·BiDi)
  - Chrome 개발 서버 설치본·디버그 빌드: 압축 없는 PNG 2.6MB를 blob URL로 130~157ms에 받아 클립보드에 넣음 (클립보드에서 꺼낸 PNG 1280x720)
  - Firefox 개발 서버 설치본: 예전처럼 base64 (1920x1080, 단축키부터 복사까지 212~245ms)
  - 영상이 아직 멈춰 있을 때(`paused=true`) 첫 Ctrl+C는 B가 가로채지 않음 (A가 shot으로 오르기 전). 2초 뒤부터는 됨
- `tabs.js` 두 탭 흉내 (Node): blob 성공 123ms / blob 읽기 실패 → base64 141ms / blob 읽기 멈춤 → 2.5초 뒤 base64 / fetchBlob 없음(Firefox) → base64, 모두 내용 일치·복사 알림 1번
- 빌드: `AfterClip.user.js` 451.6KB

## 2026-11-28 Firefox 영상 프레임을 rAF + mozPaintedFrames로 (Firefox 160, puppeteer 새 프로필, 개발 서버)
- 원인 측정 (30fps 영상 10초, 144Hz 모니터): 그린 프레임 300/300·버림 0, rVFC 246번(`presentedFrames` +2가 54번, 간격 35·42ms), 재생만 하는 복제 영상 247번, Chrome 300번. `layout.frame_rate` 60: 241번. 매 rAF로 보면 `mozPaintedFrames` 변화 180/180, `currentTime` 변화 148/180, 그때 `new VideoFrame` 픽셀 180장 모두 다름
- `test/replay.html?record=20` (기준: `media.video_stats.enabled=false`면 예전처럼 rVFC만)
  - Firefox 30fps: `capturedFps` 30 (`frameVia` raf 597·rvfc 2), 삐 소리 20개 `oddIntervals` 없음, 싱크 0ms. 기준 24.5fps·−30ms
  - Firefox `fps=60&clip=40`: 58.8fps·`fpsChanges` 1, `oddIntervals` 없음, 싱크 +14ms(0~+28). 기준 24.7fps(60으로 못 올라감)·−24ms
  - Firefox `load=250&every=400`: 30fps 원본 13.8fps(기준 10.7), 60fps 원본 24.4fps(기준 11.4). 싱크가 −200ms와 0ms를 오가는 것은 기준도 같음
  - Chrome (rVFC 그대로): 30fps 30·싱크 −88ms, 60fps 59.6·`fpsChanges` 1·−83ms
  - Firefox `manager=1&switchAt=8`: 소스 교체 뒤 29.8fps(raf 180). `ui=1&mode=manual&fps=60`: 켜기·끄기·다시 켜기 뒤 저장 58.9fps

## 2026-11-28 클립보드 스크린샷을 압축 없는 PNG로 (Chrome 158, 디버그 빌드·`test/replay.html`)
- node zlib 검증: 1x1·7x3·640x360·1921x1081·21846x2(한 행이 stored 블록보다 김)·3840x2160 모두 청크 CRC 맞음, inflate(Adler-32) 맞음, 값 같음. 4K 계산 145ms (CRC 4바이트씩, Adler-32는 행 변환 반복에 합침)
- `test/replay.html` 영상을 멈추고 비교: 압축 없는 PNG·파일 PNG(toBlob)·앱 경로 클립보드에서 꺼낸 이미지 모두 원본과 다른 픽셀 0 (360p·1080p·4K). 4K 압축 없는 PNG 23.7MB 250ms. 교차 출처(`cross=1`): 바로 SecurityError, "스크린샷 실패: … 교차 출처…" 알림
- 녹화하며 1초마다 앱 경로로 클립보드에 (`ui=1&record=40&noise=1`): 1080p 29.9fps·빈 구간 0·`oddIntervals` 없음(한 장 중앙 79ms), 4K 29fps·빈 구간 0·`oddIntervals` 1곳(1.11초, 반복 이음매, 한 장 중앙 298ms)
- YouTube 4K Ctrl+C (Tampermonkey): 327~460ms, 우리 코드 멈춤 최대 58~90ms (첫 `getImageData` 42~69ms). CRC·Adler-32를 바이트마다 계산할 때는 507~581ms, 조각을 25ms로 늘려도 438~547ms
- YouTube 720p 추천 영상 이동 뒤 Ctrl+C 8번: 53~642ms (642ms는 넘어간 지 0.3초, 그 사이 YouTube 긴 작업 0.33초). 앞선 10ms·바이트 CRC 빌드로 녹화 안 함 98~523ms, 녹화 중 72~393ms
- `check-embed-shot.mjs` (YouTube iframe, 최상위가 대신 넣음): 버튼·Ctrl+C 모두 1280x720 이미지

## 2026-11-28 스크린샷: 압축 없는 PNG(클립보드용) 비교 (Chrome 158, 시험 도구로 페이지에서 직접 인코딩)
- 압축 없는 PNG: `getImageData` 20행쯤씩 → 행마다 필터 0 + RGB → zlib stored 블록 + Adler-32 → IDAT 조각마다 CRC32, 10ms마다 쉼. Chrome 클립보드가 받아 다시 압축해 넣음 (꺼낸 이미지 크기·무작위 픽셀 2000개가 원본과 같음, 세 방식 모두)
- YouTube 한가할 때 (전체 = 키 → 클립보드 완료, 멈춤 = 우리 코드가 한 번에 멈춘 최대. 녹화 안 함 / 녹화 중)
  - 720p: toBlob 46~67 / 67~80ms·멈춤 0, toDataURL 74~90 / 56~88ms·멈춤 31~57ms, 압축 없음 34~61 / 39~50ms·멈춤 11~20ms (2.6MB)
  - 1080p: toBlob 83~120 / 150~215ms, toDataURL 132~167 / 110~201ms·멈춤 65~130ms, 압축 없음 80~98 / 96~111ms·멈춤 15~24ms (5.9MB)
  - 4K: toBlob 254~420 / 558~762ms, toDataURL 480~533 / 241~339ms·멈춤 140~369ms, 압축 없음 263~361 / 282~357ms·멈춤 40~67ms (23.7MB, 클립보드 쓰기 69~90ms)
- YouTube 추천 영상으로 넘어간 뒤 0.8·1.5·2.5초: toBlob 54~871ms(PNG가 최대 0.85초 밀림), toDataURL 48~416ms, 압축 없음 42~328ms. 압축 없음·toDataURL의 0.2~0.4초는 PNG가 끝난 뒤 클립보드 쓰기 완료가 YouTube 긴 작업을 기다린 것. 0.3초에는 새 영상이 없어(0x0) 실패할 때가 있음
- `test/replay.html?ui=1&record=40&noise=1`, 녹화하며 1초마다 클립보드에 (기준값은 아래 toDataURL 절)
  - 1080p (`src=1080&clip=50`): 30fps·빈 구간 0·`oddIntervals` 없음, 한 장 중앙 71ms, 멈춤 최대 47ms
  - 4K (`src=2160&clip=20&loop=1`, 24.9MB): 28.9fps·빈 구간 0·`oddIntervals` 1곳(1.29초, 반복 이음매), 한 장 중앙 259ms, 멈춤 최대 77ms, 클립보드 쓰기 최대 408ms

## 2026-11-28 스크린샷 PNG를 toDataURL로 (Chrome 158 Tampermonkey 시험 프로필, 디버그 빌드)
- YouTube 720p, 오른쪽 추천 영상을 클릭해 SPA로 넘어간 뒤 0.3·0.8·1.5·2.5초에 Ctrl+C, 8번씩
  - toBlob: 50~1801ms (넘어간 직후 YouTube 긴 작업 0.3~0.5초가 이어지는 동안 PNG가 1.6초 밀림. 확장 프로그램 몫은 Tampermonkey 20ms·HoloSub 1ms)
  - toDataURL, 녹화 안 함: 46~253ms (PNG 20~43ms). 녹화 중: 67~215ms (PNG 22~40ms)
  - 넘어간 지 0.3초면 새 영상이 아직 없어 "아직 표시된 화면이 없음"이나 단축키를 가로채지 않을 때가 있음 (예전과 같음)
- 같은 페이지 영상 프레임 PNG: toDataURL 720p 22~26ms·1080p 48~101ms 멈춤 + base64 풀기 5~33ms. toBlob은 한가할 때 720p 23~33ms·1080p 58~152ms
- 메인 스레드를 50ms 작업으로 채웠을 때 1280x720: toBlob 223~333ms, CompressionStream 직접 PNG 143~169ms(그중 압축이 메인 스레드에서 79~103ms 멈춤), Worker convertToBlob 55ms (YouTube CSP에서는 Worker를 만들 수 없음)
- 녹화하며 1초마다 스크린샷, 원본을 노이즈로 채워 PNG를 크게 (`test/replay.html?ui=1&record=40&noise=1`, `src=1080&clip=50` / `src=2160&clip=20&loop=1`, 출력 720p)
  - 1080p (PNG 6.1MB, 한 장 110~215ms): toDataURL 28fps·빈 구간 0·`oddIntervals` 없음 / toBlob 29.8fps·같음 / 찍지 않음 30fps
  - 4K (PNG 24.5MB, 한 장 약 0.41초): toDataURL은 찍을 때마다 메인 스레드가 0.3초 넘게 멈춰 시계가 그 구간을 잘라 냄 → 삐 소리 간격 0.66~0.74초(24곳), 28.5fps / toBlob 29.1fps·`oddIntervals` 1곳(1.25초) / 찍지 않음 29.8fps·1곳(1.10초, 반복 재생 이음매)
- `test/replay.html?ui=1&record=40` (puppeteer Chrome): 녹화하며 0.4초마다 스크린샷 83장(중앙 11ms·최대 52ms) → 영상 903프레임 30.10초·빈 구간 0, 삐 소리 30개 `oddIntervals` 없음, 싱크 -91ms (스크린샷 없이 -89ms). `noise=1`로 PNG 680KB 81장: 버린 프레임 0, 빈 구간 0, 삐 소리 간격 정상

## 2026-11-28 사용자 사이트 추가 (Chrome 158 Tampermonkey 시험 프로필, 개발 서버 설치본)
- `test/embed.html`(최상위 localhost는 목록에 없음) YouTube iframe 영상 위 설정 버튼 → 최상위 설정 창
- 입력 확인: `bad host` → 안내, `https://m.youtube.com/watch`·`*.youtube.com` → "이미 목록에 있습니다: YouTube", `Sub.Example.org:8080/x` → `sub.example.org`로 추가, 그 뒤 `*.example.org`도 추가됨
- "이 사이트 (localhost)" → 저장: 최상위가 바로 켜짐(`사이트를 켬 (녹화 대기)`), 새로 고치면 `수동 녹화`로 시작
- localhost를 지우고 저장: 바로 꺼짐(`사이트를 끔`), 새로 고치면 passive(iframe을 돕는 최상위)

## 2026-11-28 다른 창의 영상 스크린샷 단축키 (Chrome 158 Tampermonkey 시험 프로필, 개발 서버 설치본)
- 창 A `test/embed.html`(YouTube iframe 1280x720, 녹화 안 함) + 창 B `test/blank.html`, 키는 B에 CDP로, 커서는 실제 커서
- 커서를 A 영상 위로 옮기고 B에서 Ctrl+C → B가 가로채고 A의 iframe PNG(1280x720, 613KB)가 클립보드에 들어감
- 커서를 B 안에 두면 가로채지 않음 (클립보드 그대로), B에서 글자를 선택해 두었으면 글자 복사
- 같은 빌드로 다른 창 저장 단축키 다시 확인: MP4 내려받음

## 2026-11-28 다른 창의 영상을 저장 단축키로 저장 (Chrome 158 Tampermonkey 시험 프로필, 개발 서버 설치본)
- 창 A `test/embed.html`(YouTube iframe 녹화, 오른쪽 모니터 왼쪽 절반) + 창 B `localhost:3100/`(지원 사이트 아님, 오른쪽 절반), 키는 B에 CDP로, 커서는 실제 커서(`SetCursorPos`)
- 초점 없는 창도 실제 커서 이동을 받음 (A에 pointermove 6번)
- 커서를 A 영상 위에 두고 B에서 Ctrl+S → B가 가로채고(`defaultPrevented` true) A가 iframe에 넘겨 1.5초 뒤 MP4(2.5MB) 내려받음
- 커서를 B 안에 두면 A가 hover false로 올리고 B의 Ctrl+S는 가로채지 않음, 내려받기 없음
- 창 B를 띄울 때 잠깐 A가 가려져(hidden) 녹화가 끊기고 다시 시작됨 (Chrome 창 가림 판정)
- 사용자가 직접: 창 B(`test/blank.html`) 클릭 → 마우스를 창 A YouTube iframe 영상 위로 → Ctrl+S 두 번 모두 저장 (21~23MB)
- 퍼펫티어 가상 마우스(`page.mouse`)로 iframe 위에 올렸다가 치우면 iframe이 마우스가 나간 줄 모르고 hover true로 남는다 → 실제 커서로 시험

## 2026-11-26 개발 서버 설치본 YouTube (Tampermonkey CSP "Remove entirely", Chrome 158·Firefox 160 시험 프로필)
- 사용자가 설정 화면에서 직접 "Remove entirely"로 바꾼 뒤 YouTube 시청 페이지(CSP 우회 없음): 두 브라우저 모두 `[vite] connected`·`버전 … 수동 녹화` 로그, 페이지 문맥 GM 왕복·변경 알림 300ms 안, 메뉴·클립보드 있음. `src/defaults.js`를 고치면 최상위 탐색 1번 뒤 다시 시작
- Chrome 콘솔에 모듈마다 "Unsafe attempt to load URL … Domains, protocols and ports must match" 오류가 찍히지만 스크립트는 돎

## 2026-11-26 개발 서버 설치본 (Chrome 158·Firefox 160 Tampermonkey 시험 프로필)
- `localhost:3100/test/embed.html` 최상위: 두 브라우저 모두 페이지 문맥에서 `GM_setValue`→`GM_getValue` 왕복·`GM_addValueChangeListener` 알림 300ms 안, `GM_registerMenuCommand`·`GM_setClipboard` 있음. `src/defaults.js`를 고치면 최상위 탐색 1번 뒤 다시 시작
- YouTube 시청 페이지: CSP가 `__vite-plugin-monkey.entry.js`를 막음 (Chrome·Firefox). Tampermonkey 5.5.1 CSP 설정을 "Remove entirely"로 바꾼 직후와 브라우저를 다시 띄운 뒤 모두 같음 (페이지에서 `innerHTML` 대입이 Trusted Types로 막힘). 단, 나중에 설정을 다시 열었을 때 두 브라우저 모두 "자동"으로 돌아가 있어 언제부터 "자동"이었는지는 모름. Chrome `setBypassCSP(true)`이면 `버전 … 수동 녹화` 로그, 파일 수정 뒤 새로 고침 1번·다시 시작

## 2026-11-26 Firefox avcC 바로잡기 (설치된 Firefox 160·Chrome)
- 바꾸기 전 Firefox 저장본: avcC의 SPS가 `67 67 64 00 1f …`(27바이트, 키프레임 안 SPS는 `67 64 00 1f …` 26바이트), PPS `68 68 ce 3c 30`, 예약 비트 `03 01`(정상 `ff e1`), High 프로필 확장 없음. Windows 파일 속성: 프레임 너비 34·높이 4294967286, 비디오 압축 `avc1` GUID
- 바꾼 뒤 `test/replay.html?record=20`: Firefox 19.45초·24.6fps·Windows 속성 1280x720·H264, 삐 소리 19개 `oddIntervals` 없음, 싱크 −23ms. Chrome 19.99초·1280x720·H264, 싱크 −76ms (Chrome avcC는 그대로)
- Chrome avcC의 SPS·PPS로 다시 만든 avcC가 원래 바이트와 같음 (High 프로필 확장 `fd f8 f8 00` 포함)
- Firefox 편집 창(`ui=1`): 미리보기 `previewError` 없음, 5.5초 미리보기 색 = 2.04~9초 저장본 3.5초 색
- 배포 빌드 430.40kB (gzip 104.42kB)

## 2026-11-26 영상 크기 맞추기를 인코더에 맡김 (설치된 Chrome 158·Firefox 160)
- 따로 짠 측정 페이지: 1080p 30fps 영상을 재생하며 8초씩, 720p 인코더(`avc1.640033`, Chrome prefer-hardware·Firefox no-preference)에 넣음. 프레임 하나 만드는 메인 스레드 시간 평균(p95)
  - 캔버스 `'high'`로 줄여 그림(바꾸기 전): Chrome 0.31ms(0.4), Firefox 15.8~16.4ms(18~19)
  - 캔버스 `'low'`: Chrome 0.31ms, Firefox 16.6ms (속도·PSNR 모두 `'high'`와 같음)
  - 원본 프레임을 720p 인코더에 그대로(바꾼 뒤): Chrome 0.03~0.04ms, Firefox 0.08ms. 결과는 두 브라우저 모두 1280x720
  - 16ms 간격 타이머 지연 평균(최대): Firefox 캔버스 5ms(28) → 그대로 0.7ms(2). 담긴 fps는 같음(Chrome 29.6, Firefox 24.6)
  - 화질(멈춘 프레임 20Mbps, 기준은 캔버스 `'high'` 축소라 캔버스 쪽에 유리): Chrome 그대로 45.5dB / 캔버스 45.2dB, Firefox 그대로 36.0dB / 캔버스 36.8dB (가는 선 33.6 / 35.1dB)
- 회귀 `test/replay.html?record=20` (640x360 원본 → 1280x720, 인코더가 키움): Chrome 19.99초·29.7fps·삐 소리 `oddIntervals` 없음·싱크 −76ms(기준 −75~−80ms). Firefox 19.46초·24.5fps·`oddIntervals` 없음·싱크 −19ms(기준 −25~−30ms), 영상 `gaps`는 전과 같은 `requestVideoFrameCallback` 누락
- 배포 빌드 427.32kB (gzip 103.45kB)

## 2026-11-26 MP4 저장을 Blob으로 바로 모음 (설치된 Chrome·Firefox)
- 저장 한 번의 피크 메모리: 시험 Chrome 프로세스 전체 private bytes 합을 100ms마다 (`test/replay.html?ui=1&record=130&buffer=120&short=1080&loop=1&noise=1`, 1080p·120초 버퍼 약 199MB, `--expose-gc`로 GC 뒤 기준, 시험 페이지 `#out` 재생은 빼고 Blob URL만)
  - 바꾸기 전(BufferTarget, fastStart in-memory, 내려받기 때 Blob 사본): +455MB = 버퍼의 2.29배, 저장 497ms
  - 바꾼 뒤(StreamTarget → Blob, fastStart reserve): +257MB = 1.29배, 저장 553ms
  - 저장 중 녹화 시계 멈춤 잘라내기는 두 쪽 다 1번(296·304ms) → 저장이 메인 스레드를 300ms쯤 막는 문제는 그대로
  - GC 뒤에도 약 +220MB가 남는 것은 Blob URL을 60초 뒤에 해제하기 때문 (두 쪽 같음)
- 회귀: Chrome 바로 저장 30.7초·싱크 −71ms(기준 −75~−80ms)·삐 소리 `oddIntervals` 없음, 편집 창 3~13초 저장 9.93초·−76ms, iframe 바로 저장 → 최상위 `__topDownloads`(Blob), iframe 편집 창(최상위 저장) 6초. Firefox 같은 4가지 통과(Opus, 싱크 −25~−30ms). Firefox 영상 `gaps`(0.1초 이상 빈 곳)는 먹싱 전 패킷에도 있음 (`requestVideoFrameCallback` 누락)
- Tampermonkey(디버그 빌드, `test/embed.html` YouTube iframe 녹화 15초 → 영상 위 저장 버튼): Chrome 10.2MB·Firefox 7.9MB를 최상위가 내려받음, Mediabunny로 다시 읽어 영상·소리 길이 맞음, moov가 ftyp 바로 뒤 (fast start 유지)

## 2026-11-26 iframe 편집 창 구간 저장을 최상위에서 (설치된 Chrome, `test/frame.html`)
- 녹화 중 20초 뒤 편집 창(최상위) 3~13초 저장: 10초(9.96·10), `audioNote` 없음, 파일은 최상위 `__topDownloads`, iframe `__result`에 저장 정보·MP4 분석이 옴, 삐 소리 `oddIntervals` 없음(한 번은 첫 삐 소리가 잘려 0.895 하나), 싱크 −62·−89ms (바꾸기 전 같은 시험 −36·−54ms, 실행마다 흔들림)
- 같은 녹화를 iframe이 직접 묶은 MP4와 비교: 크기 같음(2274717바이트), 다른 바이트 10개(51바이트째부터, 헤더 시각으로 보임)
- 중단(남긴 버퍼) 뒤 편집 창 1~6초 저장: 5초, 삐 소리 5개·`oddIntervals` 없음, 저장 뒤 iframe `held` 비워짐·`canSave` false
- iframe이 잡은 녹화(clip.video)를 WeakRef로 보고 `--expose-gc`로 GC 4회: 바꾼 뒤 녹화 중·남긴 버퍼 모두 풀림, 바꾸기 전에는 모두 남음
- 회귀(`test/replay.html?ui=1`): 바로 저장 16.1초·삐 소리 16개, 같은 프레임 편집 창 2~9초 → 7초·`oddIntervals` 없음

## 2026-11-26 사이트 켜고 끄기 즉시 반영
- 시험 페이지(`test/replay.html?ui=1`, `app.setSiteOn`), Chrome 수동·자동, Firefox 수동: 끄면 세션·대상·버퍼가 비고(`state: none`) 버튼 줄·시작 버튼이 쉼, 다시 켜면 자동이어도 녹화 대기(`idle`), 시작 뒤 5초 저장 → 4.98·4.99·4.50초, 삐 소리 5개·`oddIntervals` 없음
- Tampermonkey(Chrome 전용 프로필, 디버그 빌드): Vimeo 탭 설정 창에서 YouTube 동작을 바꿈
  - 끔: 열린 YouTube 탭과 `test/embed.html`의 YouTube iframe이 바로 꺼짐, 버튼 줄 안 뜸. 끈 채 embed를 새로 불러오면 iframe은 아무것도 안 함
  - 사용 안 함 → 자동: 두 탭 모두 바로 켜지고(iframe은 그때 시작해 최상위와 연결) 녹화는 시작 안 함, 알림 "자동 녹화는 페이지를 새로 불러온 뒤부터 시작됨". 새로고침하면 자동 녹화 시작
  - 자동 → 수동: 녹화 이어짐
  - 사용 안 함 → 자동으로 켠 직후 녹화 버튼: YouTube 탭·embed iframe 모두 누르자마자 녹화 시작 (19/19 통과)
  - 시험 영상은 긴 영상(`aqz-KE-bpKQ`)으로. 19초짜리(`jNQXAC9IVRw`)는 끝나면 YouTube가 영상을 화면 밖(y=-721)으로 옮겨 버튼 줄이 안 떠 보임

## 2026-11-26 전체 화면 iframe의 설정 창 옮기기 (설치된 Chrome·Firefox, `test/frame.html`)
- iframe 안 요소 전체 화면 + iframe 설정 버튼, 같은 상태 + 최상위 메뉴(settingsLocal), `<iframe>` 요소 자체 전체 화면 + 최상위 메뉴: 셋 다 iframe에 뜬 창에서 녹화 탭·저장 길이 123을 고친 뒤 전체 화면을 풀면 iframe 창이 닫히고 최상위 창이 녹화 탭·123으로 뜸
- 해제는 `exitFullscreen()`으로 재현 (CDP Escape 입력은 전체 화면을 풀지 못하고 설정 창의 Esc 닫기로 감)
- Firefox(`tools\firefox.mjs` 전용 프로필)도 세 경우 같은 결과

## 2026-11-26 소리 싱크 (설치된 Chrome·Firefox, 시험 페이지 40초 녹화)
- 측정 보정: `decodeAudioData`가 소리 트랙 시작 시각(첫 소리 패킷, Chrome AAC 약 10ms·MediaRecorder Opus 약 54ms)을 무시해 삐 소리가 그만큼 이르게 잡혔다 → `test/replay.js`에서 트랙 시작 시각을 더함. 이전 싱크 수치와 편집 창 미리보기 소리 비교(+7~14ms)는 이만큼 소리가 빠른 쪽으로 치우친 값. Mediabunny `AudioSampleSink`(패킷 시각 반영)로 잰 값과 맞춰 확인
- 아래는 보정한 측정. 원본 시험 영상 자체: Chrome 0ms, Firefox -13ms (측정 기준)
- Chrome 기본 경로(captureStream): -75·-79·-80ms (`manager=1`). 한 녹화 안에서는 ±1ms로 일정하고 녹화마다 수~수십 ms 달라짐
  - `muted=1` -49~-68ms, `audio=recorder` +50~+59ms (소리가 늦음)
  - `load=250&every=400`(보정 전 측정): 격초로 약 170ms 더 빠르게 나옴 (긴 작업에 걸린 초의 첫 프레임이 빠져 배경색 바뀜이 늦게 잡힘, 소리 어긋남 아님)
- Firefox 기본 경로(MediaRecorder): -26·-28ms, 원본 기준(-13)을 빼면 약 -14ms
- 이 기기 Chrome AudioContext: baseLatency 10ms + outputLatency 40ms
- Chrome 기본 경로 녹화본을 사용자가 들어 봄: 어긋남이 느껴지지 않음 → 보정하지 않기로 함

## 2026-11-25 편집 창 미리보기 소리
- 미리보기 삐 소리가 같은 녹화의 저장본보다 Chrome(AAC) +11~14ms, Firefox(Opus) +7ms로 일정
- 영상은 소리 시계보다 평균 2~3ms 늦게 그림 (`stats.lagMs`)

## 2026-11-25 녹화 편집 창
- 30초 녹화, 구간 10.2~24.2초 저장, Chrome·Firefox
  - 저장 길이 = 고른 구간 (14.03~14.08초), 삐 소리 14개 간격 정상
  - 싱크는 같은 실행의 바로 저장과 같은 수준 (Firefox -35ms / 바로 저장 -45ms)
  - 미리보기 프레임과 저장본 프레임의 배경색: 구간 안 표본 33~34개 불일치 0 (0.5초 어긋나게 맞추면 18~20개 불일치)
- 편집 창 열기 0.23~0.48초, 멈춘 채 옮기기 평균 33~54ms

## 2026-11-25 녹화 시작/중단
- 중단할 때 소리가 영상 끝까지 들어오길 기다린 시간: 실제 Chrome 약 120ms, Firefox 약 200ms
- 소리 끝이 영상 끝과 20ms 안

## 2026-11-25 소리 싱크 (Chromium 기본 경로)
- 시험 페이지 처음 잰 값 -81ms, Chromium 회귀 시험(20초 녹화) -21ms
- 참고만: Claude 앱 브라우저 창(40초 녹화)에서 captureStream 경로 -92ms, 같은 조건 `audio=recorder` +8ms (지금은 그 창에서 시험하지 않음)

## 2026-11-24 배포 빌드 iframe 저장
- Tampermonkey 배포 빌드, localhost 최상위 + YouTube iframe(`test/embed.html`)에서 최상위 Ctrl+S
  - Chrome 4.06MB (영상 13.53초·소리 AAC 13.46초)
  - Firefox 4.63MB (영상 12.21초·소리 Opus 12.22초)
  - 둘 다 내려받아지고 MP4로 다시 읽힘

## 2026-11-24 저장 중 녹화가 끊길 때
- 시험 페이지: 약 210ms에 실패하고 이유를 알림, 뒤이은 저장은 정상

## 날짜 미상 (초기)
- YouTube 1080p60, 6Mbps 설정에서 5.48Mbps (= 6 × 56.3/60, framerate 60으로 올린 뒤)
