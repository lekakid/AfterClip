# 시험 기록

브라우저 동작과 이후에도 되풀이될 수 있는 현상의 근거 수치만 남긴다. 결론은 [docs/browser-notes.md](docs/browser-notes.md)에 있다. 새 기록은 위에 붙이고, 기준은 [AGENTS.md](AGENTS.md) "문서 갱신".

## 2026-12-12 하드웨어 인코더 framerate와 비트레이트·화질 (Chrome 159.0.8154.58, `avc1.640033` prefer-hardware, 1280x720 출력·목표 6Mbps)
- 실제 녹화 (`test/replay.html?noise=1&record=20`, 30fps 원본, 인코더 framerate 30 / 60): 노이즈 세기 10%·25%(720p 원본, 회색 바탕에 노이즈 진폭을 줄여 임시로 만든 영상) 6.30 / 3.16Mbps, 6.36 / 3.16Mbps. 360p 원본 노이즈 100% 6.44 / 6.09Mbps, 720p 원본 노이즈 100% 14.56 / 14.45Mbps (목표 초과). 60fps 원본·framerate 60: 360p 노이즈 100% 11.93Mbps, 720p 노이즈 100% 28.62Mbps
- 같은 프레임 인코딩 화질 (720p 30fps 노이즈 원본 10초를 실시간 속도로 넣고 디코딩해 원본과 휘도 PSNR, 30장): framerate 30·6Mbps / 60·6Mbps / 60·12Mbps
  - 노이즈 10%: 6.35 / 3.25 / 6.54Mbps, 46.80 / 44.38 / 46.86dB
  - 노이즈 25%: 6.40 / 3.20 / 6.58Mbps, 41.02 / 38.13 / 41.15dB (가장 나쁜 장 39.88 / 37.23 / 40.67dB)
  - 노이즈 100%: 14.97 / 14.57 / 15.08Mbps, 21.22 / 21.11 / 21.22dB

## 2026-12-07 사이트별 유료 콘텐츠 값 (Tampermonkey 시험 Chrome 158.0.8127.108·Firefox, 로그인 안 함)
- 치지직: 인기 라이브 50개 채널의 다시보기 상세 254개 `membershipBenefitType` 모두 `NONE`, `paidProduct` 모두 null, `paidPromotion` true 13개. 인기 200개 채널 다시보기 목록 12,213개 중 `paidProductId`가 있는 것 0개
- SOOP: 방송국 29곳 다시보기 목록 3,139개 `authNo` 101: 2,984개, 107: 155개. 107 중 성인 등급(`grade` 19) 107개, 일반 등급 48개. `paidPpv` 모두 false. 107 다시보기(213827793)를 열면 "구독 플러스 전용" 안내, `videoWidth` 0
- `guard.js`를 사이트 페이지에서 돌린 판별: SOOP 107 두 개 해당, 101 아님. 치지직 다시보기·라이브 아님. Bilibili는 쿠키 없이 412, 쿠키를 실으면 아님
- Tampermonkey(`GM_xmlhttpRequest`, `@connect`)로 받은 판별: 치지직·SOOP(`vod.sooplive.com`)·Bilibili 일반 영상 모두 아님 (Chrome·Firefox 같음)

## 2026-12-07 YouTube 멤버십 배지 (Tampermonkey 시험 Chrome 158.0.8127.108, 로그인하지 않은 한국어 YouTube, 멤버 전용 영상 `Ptwes6RezmQ`)
- 시청 페이지: `badge-shape.ytBadgeShapeHost.ytBadgeShapeMembership.ytBadgeShapeModern`(글자 "회원 전용") 2개. `ytd-watch-metadata` 제목 줄 1개, `ytd-video-primary-info-renderer` 1개. `#movie_player video`의 `videoWidth` 0 (재생 안 됨)
- 채널 멤버십 탭 목록 칸: `badge-shape…ytBadgeShapeCommerce` (`yt-lockup-view-model` 안). `guard.js` 판별: 멤버 전용 시청 페이지 해당, 일반 영상(`aqz-KE-bpKQ`)·채널 멤버십 탭 해당 없음
- 페이지 안 이동 0.5초마다 판별: 멤버십 탭 → 멤버 영상 0.5초 해당 없음, 1초부터 해당. 멤버 영상 → 추천 영상 1초까지 해당(앞 영상 배지), 1.5초부터 해당 없음

## 2026-12-07 연사와 녹화 (puppeteer, Chrome, `test/replay.html?ui=1&src=1080&record=60`, 720p 녹화 중 Ctrl+S 길게 누르기)
- 연사 4초(30장, 1080p 원본 PNG)를 녹화 중 두 번 → 그 구간 영상 빈 구간·삐 소리 간격 이상 없음, capturedFps 29.4 (연사 없이 같은 조작 29.4)
- 고르는 창을 처음 띄운 순간 영상 패킷 빈 구간 0.21초 (연사 없이 같은 순서로 창만 처음 띄워도 0.17초). 두 번째부터는 없음. MP4로 묶으면 앞 프레임이 늘어나 빈 구간 0
- 4K 원본: 1.3초 누름 9장(1080p 10장), 30장 구간 3.0초(1080p 2.9초) → 4K는 장 사이가 가끔 0.1초보다 벌어짐

## 2026-12-06 설정 창 펼침 애니메이션과 시험 창 초점 (puppeteer, Chrome 158.0.8127.108·Firefox 161.0.1, `test/replay.html?ui=1&mode=manual` 설정 창)
- 캡쳐 시각 위치 틀(0 → 145px, grid 행 0fr ↔ 1fr, 0.2초) 높이를 프레임마다 잼. Chrome 창: 45ms 2px · 136ms 114px · 193ms 140px · 232ms 145px. 헤드리스 Firefox: 11ms 3px · 55ms 68px · 110ms 124px · 187ms 145px
- 창으로 띄운 Firefox(`document.hasFocus()` false): 누른 순간부터 145px, 프레임 간격 첫 154ms → transition이 돌지 않음. 같은 창에서 셔터음 체크박스에 초점을 두고 Space → 바뀌지 않음 (Chrome 창은 바뀜)
- `visibility: inherit` + `transition: visibility .2s`인 펼친 상자: 탭을 바꾼 직후 계산값 `visible`(부모 패널은 hidden). `visibility 0s .2s` + 펼친 상태 지연 0으로 바꾼 뒤 바로 `hidden`

## 2026-12-05 Firefox contenteditable이 붙은 자리 (puppeteer, Firefox 161.0.1·Chrome 158.0.8127.108, `test/blank.html`·`test/replay.html?ui=1`)
- 'ab'가 든 contenteditable을 누르고 End → "XY" 입력. Firefox: `<body>` 아래 "abXY", `<html>` 바로 아래 "ab"(입력 안 됨). Chrome은 둘 다 "abXY"
- Firefox `<body>` 아래에서는 Shadow DOM·popover·`contenteditable=false` 조각·호스트의 keydown/keypress/keyup·마우스 이벤트 `stopPropagation` 어느 조합도 입력을 막지 않음 (6·7가지 경우 모두 "abXY")
- `<html>` 아래 설정 창 칸에서 X를 누르면 keydown·keypress·beforeinput(막히지 않음)까지 오고 input 없이 `selectionchange`가 `BODY:0`으로 바뀜
- 시험 환경의 함정: Firefox BiDi `page.keyboard`의 Home·←·→는 contenteditable 커서를 옮기지 못한다 (빈 페이지의 맨 contenteditable "abc" → Home → "H" → "abcH". `<input>`은 "Habc"). 커서 위치를 시험할 때는 `document.getSelection().collapse()`로 둔다

## 2026-11-30 사이트의 미리보기 영상 자리 (Chrome Tampermonkey)
- 미리보기 영상은 링크 안에 있다: YouTube 첫 화면 `ytd-video-preview` 안 `a`(420×236), Bilibili `a.bili-video-card__image--link`(244×137), 치지직 `a._thumbnail…`(312×175), Kick `a.group`(237×133), SOOP 첫 화면 `#PREVIEW_PLAYER`(href 없는 `a`). 본 영상(YouTube 시청·Twitch 첫 화면·TikTok 탐색)은 링크 밖
- 걸러 내지 않으면 YouTube 첫 화면(자동 녹화)에서 미리보기 위에 버튼 줄이 뜨고 미리보기 녹화가 시작된다

## 2026-11-30 YouTube 끝난 영상의 위치 (Chrome Tampermonkey, YouTube `jNQXAC9IVRw` 19초)
- 끝나면 `<video>`가 (36,68 1052×789)에서 (36,−721)로 옮겨진다. 영상 전체 크기로 판정하면 다음 영상 자동 재생 전까지 마우스가 머리말 줄(y<68)을 지날 때마다 버튼 줄이 화면 맨 위(top=4)에 뜬다
- 그래서 19초 영상으로 시험하면 끝난 뒤 버튼 줄이 안 떠 보인다. 시험 영상은 긴 영상(`aqz-KE-bpKQ`)으로

## 2026-11-28 큰 버퍼를 다른 프레임으로 넘기기·편집 창 디코딩 (Tampermonkey, Chrome 158·Firefox 160)
- 조건: 저장 길이 5분·출력 1080p, YouTube 1080p 60fps(13.5Mbps)를 310초 녹화. Chrome 본 페이지 301.2초·18035프레임·키프레임 299개(약 500MB)
- 미리보기 옮기기(Chrome): 무작위 위치 평균 70ms(최대 166), 키프레임 바로 앞(GOP 끝) 평균 119ms(최대 185), 키프레임 9ms, 한 프레임 앞으로 38ms. 메모리는 렌더러 그대로(패킷 참조)·GPU 프로세스 +150MB(하드웨어 디코더). Firefox는 무작위 74ms·GOP 끝 79ms·키프레임 39ms, GPU +280MB
- Chrome 임베드(`test/embed.html`, 최상위 localhost + YouTube iframe) 300.7초·482~487MB를 최상위로
  - ArrayBuffer(transfer): iframe 복사 292ms·보내기 370ms, 최상위가 받으며 572ms 멈춤
  - Blob: 보내기 9ms, 최상위 `arrayBuffer()` 769ms(비동기), 가장 긴 멈춤 201ms. Blob을 받는 동안 브라우저 프로세스 +485MB(읽고 나면 놓음), 최상위 렌더러 +510MB(사본)
- Firefox 임베드 (Fission 끔) 413.7MB: 보내기 105ms, 최상위 Blob 읽기 1398ms, 가장 긴 멈춤 365ms. 탭 프로세스 +490MB, 메인 프로세스 +395MB(탭을 치운 뒤 돌아옴)
- 시험 Firefox에서는 YouTube가 영상과 관계없이(녹화를 꺼도) 약 45초·2분마다 영상 소스를 갈아 끼우고 60초 넘게 재생하면 멈춘다(무한 로딩). 소스가 바뀔 때마다 `new VideoFrame(video)`가 InvalidStateError("The video has not been initialized yet")

## 2026-11-28 Firefox 시험 창의 전체 화면
- 전용 프로필도 BiDi로 띄운 창은 `document.hasFocus()`가 false라 `requestFullscreen()`이 거부된다 (OS 전경으로 올려도 같음). 창 안에 OS 마우스 클릭(`SetCursorPos`+`mouse_event`)을 한 번 넣으면 초점이 들어가 전체 화면이 된다

## 2026-11-28 탭 사이 blob URL 읽기 (Chrome 158·Firefox 161 Tampermonkey 시험 프로필)
- 시험용 유저스크립트, `localhost` 탭이 만든 blob → `127.0.0.1` 탭이 `GM_xmlhttpRequest`: Chrome 1MB 0.13초·8MB 0.2초·33MB 0.3~0.37초, 내용 일치. base64를 GM 저장소에 실으면 33MB 1.5~2.1초 (보내는 탭 base64 0.25초 + `GM_setValue` 0.23초). Firefox는 다른 출처면 콜백 없이 멈춤, 같은 출처는 0.34~1.1초

## 2026-11-28 Firefox `requestVideoFrameCallback` 누락과 `mozPaintedFrames` (Firefox 160, puppeteer 새 프로필)
- 30fps 영상 10초, 144Hz 모니터: 그린 프레임 300/300·버림 0인데 rVFC 246번(`presentedFrames` +2가 54번, 간격 35·42ms), 재생만 하는 복제 영상 247번, Chrome 300번. `layout.frame_rate` 60: 241번. 매 rAF로 보면 `mozPaintedFrames` 변화 180/180, `currentTime` 변화 148/180, 그때 `new VideoFrame` 픽셀 180장 모두 다름
- `test/replay.html?record=20`, rVFC만(`media.video_stats.enabled=false`) / rAF+`mozPaintedFrames`: 30fps 원본 24.5fps / 30fps, `fps=60&clip=40` 24.7fps / 58.8fps, `load=250&every=400` 30fps 원본 10.7 / 13.8fps·60fps 원본 11.4 / 24.4fps. 부하에서 싱크가 −200ms와 0ms를 오가는 것은 두 방식 같음

## 2026-11-28 스크린샷 PNG 인코딩과 클립보드 (Chrome 158)
- 압축 없는 PNG(zlib stored 블록, 행 단위 10ms씩)도 Chrome 클립보드가 받아 다시 압축해 넣는다 (꺼낸 이미지 크기·픽셀이 원본과 같음)
- YouTube 한가할 때, 키 → 클립보드 완료 (녹화 안 함 / 녹화 중), 멈춤 = 우리 코드가 한 번에 멈춘 최대
  - 720p: toBlob 46~67 / 67~80ms·멈춤 0, toDataURL 74~90 / 56~88ms·멈춤 31~57ms, 압축 없음 34~61 / 39~50ms·멈춤 11~20ms (2.6MB)
  - 1080p: toBlob 83~120 / 150~215ms, toDataURL 132~167 / 110~201ms·멈춤 65~130ms, 압축 없음 80~98 / 96~111ms·멈춤 15~24ms (5.9MB)
  - 4K: toBlob 254~420 / 558~762ms, toDataURL 480~533 / 241~339ms·멈춤 140~369ms, 압축 없음 263~361 / 282~357ms·멈춤 40~67ms (23.7MB, 클립보드 쓰기 69~90ms)
- YouTube 720p, 추천 영상을 클릭해 SPA로 넘어간 뒤 0.3~2.5초에 Ctrl+C: toBlob 50~1801ms (넘어간 직후 YouTube 긴 작업 0.3~0.5초가 이어지는 동안 PNG가 1.6초 밀림), toDataURL 46~416ms, 압축 없음 42~328ms (0.2~0.4초는 클립보드 쓰기 완료가 YouTube 긴 작업을 기다린 것). 넘어간 지 0.3초면 새 영상이 아직 없어(0x0) 실패할 때가 있음
- 메인 스레드를 50ms 작업으로 채웠을 때 1280x720: toBlob 223~333ms, CompressionStream 직접 PNG 143~169ms(그중 압축이 메인 스레드에서 79~103ms 멈춤), Worker convertToBlob 55ms (YouTube CSP에서는 Worker를 만들 수 없음)
- 녹화하며 1초마다 스크린샷 (`test/replay.html?ui=1&record=40&noise=1&src=2160&clip=20&loop=1`, PNG 24.5MB): toDataURL은 찍을 때마다 메인 스레드가 0.3초 넘게 멈춰 시계가 그 구간을 잘라 냄 → 삐 소리 간격 0.66~0.74초(24곳). 압축 없는 PNG는 한 장 중앙 259ms·멈춤 최대 77ms로 빈 구간 0

## 2026-11-28 창 사이 마우스·가림 (Chrome 158 Tampermonkey 시험 프로필)
- 초점 없는 창도 실제 커서 이동(`SetCursorPos`)을 받는다 (pointermove 6번)
- 다른 창을 띄울 때 잠깐 녹화 중인 창이 가려져(hidden) 녹화가 끊기고 다시 시작된다 (Chrome 창 가림 판정)
- 퍼펫티어 가상 마우스(`page.mouse`)로 iframe 위에 올렸다가 치우면 iframe이 마우스가 나간 줄 모르고 hover true로 남는다 → 창·iframe hover 시험은 실제 커서로

## 2026-11-26 Tampermonkey 개발 서버 설치본과 YouTube CSP (Chrome 158·Firefox 160 시험 프로필)
- CSP 설정 "자동"이면 YouTube 시청 페이지 CSP가 `__vite-plugin-monkey.entry.js`를 막는다 (Chrome·Firefox). Chrome `setBypassCSP(true)`이면 돎. 설정을 "Remove entirely"로 바꿨는데도 나중에 다시 열어 보니 "자동"으로 돌아가 있던 적이 있다
- "Remove entirely"이면 두 브라우저 모두 돌고, 페이지 문맥 GM 왕복·변경 알림 300ms 안. Chrome 콘솔에 모듈마다 "Unsafe attempt to load URL … Domains, protocols and ports must match" 오류가 찍히지만 스크립트는 돈다
- `src/defaults.js`를 고치면 최상위 탐색 1번 뒤 다시 시작

## 2026-11-26 Firefox avcC (Firefox 160·Chrome)
- Firefox 저장본 avcC: SPS `67 67 64 00 1f …`(27바이트, 키프레임 안 SPS는 `67 64 00 1f …` 26바이트), PPS `68 68 ce 3c 30`, 예약 비트 `03 01`(정상 `ff e1`), High 프로필 확장 없음. Windows 파일 속성: 프레임 너비 34·높이 4294967286, 비디오 압축 `avc1` GUID
- 키프레임 안 SPS·PPS로 다시 만들면 Windows 속성 1280x720·H264. Chrome avcC의 SPS·PPS로 다시 만든 avcC는 원래 바이트와 같음 (High 프로필 확장 `fd f8 f8 00` 포함)

## 2026-11-26 영상 크기 맞추기: 캔버스 축소와 인코더 (Chrome 158·Firefox 160)
- 1080p 30fps 영상을 재생하며 8초씩 720p 인코더(`avc1.640033`, Chrome prefer-hardware·Firefox no-preference)에 넣음. 프레임 하나 만드는 메인 스레드 시간 평균(p95)
  - 캔버스 `'high'`로 줄여 그림: Chrome 0.31ms(0.4), Firefox 15.8~16.4ms(18~19). `'low'`도 같음 (속도·PSNR)
  - 원본 프레임을 720p 인코더에 그대로: Chrome 0.03~0.04ms, Firefox 0.08ms. 결과는 두 브라우저 모두 1280x720
  - 16ms 간격 타이머 지연 평균(최대): Firefox 캔버스 5ms(28) → 그대로 0.7ms(2)
  - 화질(멈춘 프레임 20Mbps, 기준은 캔버스 `'high'` 축소라 캔버스 쪽에 유리): Chrome 그대로 45.5dB / 캔버스 45.2dB, Firefox 그대로 36.0dB / 캔버스 36.8dB (가는 선 33.6 / 35.1dB)

## 2026-11-26 MP4 저장의 메모리와 메인 스레드 멈춤 (Chrome)
- 저장 한 번의 피크 메모리: 시험 Chrome 프로세스 전체 private bytes 합을 100ms마다 (`test/replay.html?ui=1&record=130&buffer=120&short=1080&loop=1&noise=1`, 1080p·120초 버퍼 약 199MB, `--expose-gc`로 GC 뒤 기준)
  - BufferTarget(fastStart in-memory, 내려받기 때 Blob 사본): +455MB = 버퍼의 2.29배
  - StreamTarget → Blob(fastStart reserve): +257MB = 1.29배
  - GC 뒤에도 약 +220MB가 남는 것은 Blob URL을 60초 뒤에 해제하기 때문
- 저장이 메인 스레드를 약 300ms 막아 녹화 시계가 그 구간을 1번 잘라 낸다 (두 방식 모두 296·304ms)

## 2026-11-26 CDP 입력과 전체 화면
- CDP Escape 입력은 전체 화면을 풀지 못하고 페이지의 Esc 처리(설정 창 닫기)로 간다 → 해제는 `exitFullscreen()`으로 재현

## 2026-11-26 소리 싱크 (Chrome·Firefox, 시험 페이지 40초 녹화)
- 측정 보정: `decodeAudioData`가 소리 트랙 시작 시각(첫 소리 패킷, Chrome AAC 약 10ms·MediaRecorder Opus 약 54ms)을 무시해 삐 소리가 그만큼 이르게 잡혔다 → `test/replay.js`에서 트랙 시작 시각을 더함. Mediabunny `AudioSampleSink`(패킷 시각 반영)로 잰 값과 맞춰 확인
- 원본 시험 영상 자체: Chrome 0ms, Firefox -13ms (측정 기준)
- Chrome 기본 경로(captureStream): -75·-79·-80ms (`manager=1`). 한 녹화 안에서는 ±1ms로 일정하고 녹화마다 수~수십 ms 달라짐
  - `muted=1` -49~-68ms, `audio=recorder` +50~+59ms (소리가 늦음)
  - `load=250&every=400`(보정 전 측정): 격초로 약 170ms 더 빠르게 나옴 (긴 작업에 걸린 초의 첫 프레임이 빠져 배경색 바뀜이 늦게 잡힘, 소리 어긋남 아님)
- Firefox 기본 경로(MediaRecorder): -26·-28ms, 원본 기준(-13)을 빼면 약 -14ms
- 이 기기 Chrome AudioContext: baseLatency 10ms + outputLatency 40ms
- Chrome 기본 경로 녹화본을 사용자가 들어 봄: 어긋남이 느껴지지 않음 → 보정하지 않기로 함

## 2026-11-25 녹화를 멈출 때 소리 도착
- 중단할 때 소리가 영상 끝까지 들어오길 기다린 시간: Chrome 약 120ms, Firefox 약 200ms. 기다리면 소리 끝이 영상 끝과 20ms 안

## 날짜 미상 (초기) 인코더 비트레이트
- YouTube 1080p60, 6Mbps 설정에서 5.48Mbps (= 6 × 56.3/60, 인코더 framerate 60)
