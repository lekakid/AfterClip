# 꼭 알아야 할 브라우저 동작

모두 실험으로 확인한 내용이다. 캡처·인코딩·먹싱·화면 코드를 고치기 전에 해당 절을 읽는다. 코드 구조는 [architecture.md](architecture.md)에 있다.

## 소리 캡처 (Chrome: `captureStream` + `MediaStreamTrackProcessor`)

- **`MediaStreamTrackProcessor`의 기본 대기열은 약 10조각(200ms)이다.** 페이지의 긴 작업 동안 오래된 소리 조각이 조용히 버려지므로 `maxBufferSize`를 크게(500) 준다.
- **도착 시각으로 소리 위치를 정하면 안 된다.** 메인 스레드 상태에 따라 수백 ms씩 흔들린다.
- **44.1kHz 캡처 트랙은 512샘플(11.6ms) 조각에 20ms 단위로 끊긴 타임스탬프가 붙어** 조각마다 ±20ms씩 흔들린다. 소리 위치는 받은 샘플 수로 이어 가고, 타임스탬프는 60ms 넘게 벌어질 때만 빠진 구간으로 본다.
- **video 소스가 바뀌면 `captureStream` 스트림에 새 소리 트랙이 추가되고, 이전 트랙은 `live`인 채 데이터만 끊긴다.** 새 트랙이 생기면 갈아타야 한다. 캡처 트랙의 샘플레이트는 원본을 따른다 (44.1kHz 소스면 44.1kHz).

## 소리 볼륨과 Web Audio 그래프

- **`captureStream`(Firefox `mozCaptureStream` 포함) 소리는 요소의 볼륨·음소거가 적용되기 전 소리이고, `createMediaElementSource` 그래프의 소리는 적용된 뒤 소리다** (Chrome·Firefox 공통). 캡처 소리는 음소거나 볼륨 0.2·0.3에서도 원래 크기로 녹화되고, 그래프 소리는 음소거하면 무음이다.
- **`createMediaElementSource`는 요소마다 한 번만 되고, 연결한 뒤에는 그 요소 소리가 항상 그 그래프를 거친다.** AudioContext가 멈춘 상태에서 연결하면 원래 소리가 끊긴다.
- **Firefox는 캡처해도 원래 소리 출력이 그대로지만, 그래프를 붙이면 요소 볼륨이 곡선 대신 선형으로 적용돼 페이지 소리가 커진다** (Windows 세션 출력 측정, 볼륨 0.5에서 출력 0.173 → 0.244).

## Firefox 소리 (MediaRecorder)

Firefox 소리 파이프라인을 캡처 트랙 → MediaRecorder로 정한 이유: ScriptProcessor는 싱크가 수백 ms씩 어긋나고("폴백 소리" 참고), 그래프를 붙이면 페이지 소리가 커진다("소리 볼륨과 Web Audio 그래프" 참고). 캡처 트랙을 바로 넣으면 AudioContext가 필요 없어 자동 재생 정책으로 사용자 동작을 기다리지도 않는다 (그래프 파이프라인은 동작 전까지 소리가 비었다). 캡처 스트림을 못 쓰면 그래프 소리를 GainNode로 1/볼륨만큼 되돌려 넣는다.

- **MediaRecorder는 오디오 스레드에서 인코딩해 메인 스레드가 바빠도 소리가 빠지지 않는다** (250ms 긴 작업이 400ms마다 있어도 삐 소리 간격 1.000초). 녹음 시각은 조각 도착 시각의 최솟값으로 실제 경과 시간에 잇고, `outputLatency`(약 40ms)만큼 뒤로 민다.

## 폴백 소리 (ScriptProcessor)

- **ScriptProcessor는 메인 스레드에서 두 버퍼를 번갈아 쓴다.** 조각이 짧으면(2048) 250ms짜리 긴 작업마다 소리가 덮어써져 사라진다 → 최대 16384.
- **Chromium의 ScriptProcessor는 받은 샘플이 `playbackTime`보다 초당 약 5ms 모자란다.** 빈 구간 판정을 60ms로 두면 싱크가 톱니처럼 어긋나므로 이 파이프라인은 5ms.
- **Firefox의 ScriptProcessor `playbackTime`은 입력 소리가 빠진 것을 알려 주지 않는다.** 페이지가 바쁘면 소리가 빠지는데 `playbackTime`은 그대로이고, 반대로 빠진 게 없는데 건너뛰기도 한다 → 싱크가 수백 ms씩 어긋났다.

## 소리 인코딩·먹싱

- **소리 공백은 타임스탬프로 나타낼 수 없어 무음 샘플로 채워야 한다.** Chrome AAC 인코더는 입력 타임스탬프를 무시하고 샘플 수로만 시간을 매기고, MP4 소리 트랙도 빈 구간을 표현하지 못해 패킷 타임스탬프의 공백이 먹싱할 때 사라진다. 어느 쪽이든 뒤 소리가 앞당겨지므로 인코더 입력은 항상 빈틈없이 잇는다.
- **Firefox(160)는 WebCodecs AAC 인코딩을 지원하지 않는다.** 소리는 Opus.

## 영상 캡처·인코딩·먹싱

- **Firefox `requestVideoFrameCallback`은 부하가 없어도 화면에 그린 프레임의 약 18%에서 불리지 않는다** (`presentedFrames`가 2씩 뜀). 30fps·60fps 원본 모두 약 24.5fps로 담겼다. 녹화 코드와 무관하고(재생만 하는 영상도 같음), 화면 주사율(60·144Hz)·요청 시점(콜백 안·rAF·setTimeout)·`media.video-queue.send-to-compositor-size`와도 무관하다. `video.currentTime`도 같은 프레임에서만 바뀐다. 반면 `mozPaintedFrames`는 프레임마다 1씩 늘고, 그때 `new VideoFrame(video)`는 매번 다른 프레임이다 → `capture/video-source.js`가 rAF에서 이것으로 잡는다 (`media.video_stats.enabled`가 꺼져 있으면 `mozPaintedFrames`가 늘 0이라 rVFC로).
- **Firefox에서 1080p 영상을 720p 캔버스(`OffscreenCanvas` 2D)에 그려 `VideoFrame`을 만들면 프레임당 약 16ms가 메인 스레드에 든다** (Chrome 0.3ms. `imageSmoothingQuality`는 두 브라우저 모두 속도·화질 차이 없음). 원본 프레임을 설정 크기가 다른 인코더에 그대로 넣으면 인코더가 맞춰 주고 0.1ms 아래다 (Chrome·Firefox 160 하드웨어·소프트웨어 H.264).
- **Firefox `new VideoFrame(video).timestamp`는 재생 위치와 무관한 값이다** (수 초씩 차이). 쓰지 않는다.
- **교차 출처 영상은 `new VideoFrame(video)` 한 장만 만들어 봐도 `SecurityError`가 난다** (Chrome·Firefox 160). 녹화를 켜기 전 녹화 가능 여부 확인(`manager.js` `probe`)에 쓴다.
- **1080p 하드웨어 H.264(`avc1.640033`)는 설정 비트레이트를 거의 그대로 따른다** (8Mbps 설정 → 실측 7.83Mbps).
- **Chrome 하드웨어 H.264 인코더는 `bitrate ÷ framerate`를 프레임당 비트로 쓴다** (실제 들어오는 fps를 보지 않음). framerate 60에 30fps를 넣으면 실제 비트레이트가 목표의 절반이 되고, 화질은 framerate 60·비트레이트 2배와 같다. 영상이 너무 복잡하면 화질을 최저까지 내려도 목표를 넘겨 쓰고(6Mbps 목표에 약 15Mbps), 그때는 framerate와 관계없이 크기·화질이 같다 (TESTLOG 2026-12-12).
- **Firefox(160) H.264 인코더의 avcC(`decoderConfig.description`)는 깨져 있다**: SPS·PPS 앞에 NAL 헤더 바이트가 한 번 더 붙고(`67 67 64 …`, `68 68 ce …`) 예약 비트가 0이다. Firefox 디코더는 그래도 풀지만 Windows 탐색기(Media Foundation)는 영상을 34×4294967286·코덱 `avc1` GUID로 보여 준다. 키프레임마다 정상 SPS·PPS가 함께 들어 있어 `encode/avcc.js`가 그것으로 avcC를 다시 만든다 (Chrome은 키프레임에 SPS·PPS가 없어 받은 avcC를 그대로 씀).
- **Firefox H.264 인코더는 B-프레임을 쓰고**, GOP 경계에서 시각이 어긋난다: 앞 GOP의 마지막 프레임이 다음 키프레임보다 늦거나(최대 49ms), 새 GOP의 프레임이 앞 GOP 끝보다 이르다(약 7ms). Mediabunny는 키 패킷이 지금까지의 최대 시각보다, 일반 패킷이 자기 GOP 이전의 최대 시각보다 작으면 저장을 거부한다 → `mux/mp4.js`의 `alignGops`가 해당 프레임만 1µs 간격으로 옮긴다 (뒤 영상 전체를 밀면 보정이 쌓인다).

## 페이지·UI

- **`alert()`는 메인 스레드를 막아 녹화를 끊는다.** 알림은 `ui/toast.js`를 쓴다.
- **전체 화면 중에는 레이어(Shadow DOM 호스트)를 전체 화면 요소의 자식으로 추가해야 보이고 눌린다.** `<video>`·`<iframe>` 자체가 전체 화면이면 그 안의 자식은 그려지지 않고, Shadow DOM 안 요소가 전체 화면이면 `document.fullscreenElement`는 바깥 호스트라 열린 `shadowRoot.fullscreenElement`를 따라 내려가야 한다 (`ui/layer.js`). 전체 화면 요소 밖에서 popover로 띄운 레이어는 보이기는 해도 Firefox에서는 클릭이 전체 화면 요소로 간다 → 설정 창은 전체 화면 iframe에 넘기거나 전체 화면을 빠져나와 연다 (Firefox·Chrome 실제 전체 화면 7가지 경우 확인)
- **YouTube는 시청 페이지에서 영상이 끝나면 `<video>`를 위로 옮겨(y=-721~68) 아래 끝만 화면 맨 위 머리말 줄 뒤에 걸쳐 둔다.** 영상 전체 크기로 마우스 위치를 판정하면 머리말 줄 위에서 버튼 줄이 화면 맨 위에 뜨므로 화면에 보이는 부분만 본다 (`ui/pointer.js` `visibleRect`)
- **`visibility`에 transition을 걸면 부모에서 물려받은 값이 바뀔 때도 그 시간만큼 늦게 바뀐다.** 숨긴 탭(`visibility: hidden`) 안의 펼친 상자(`visibility: inherit` + `transition: visibility .2s`)가 탭을 바꾼 뒤 0.2초 보였다 → 접을 때만 `visibility 0s .2s`(다 접힌 뒤 숨김)로 늦추고 펼친 상태는 지연 0 (`ui/settings.css` `.collapse`)
- **YouTube는 Trusted Types를 써서 `innerHTML` 대입이 막힌다.** DOM은 `createElement`로 만든다.
- **Firefox는 `<html>` 바로 아래(`<body>` 밖)에 붙은 contenteditable에 글자를 넣지 못한다.** 초점과 커서는 들어가고 `beforeinput`도 오지만 `input` 없이 선택 영역이 `<body>` 맨 앞으로 빠진다 (Chrome은 됨). Shadow DOM·popover·`contenteditable=false` 조각·호스트의 키 이벤트 `stopPropagation`은 상관없다 → contenteditable이 있는 설정 창 층은 `<body>`에 붙인다 (`ui/layer.js` `inBody`)
- **YouTube는 페이지 CSP 때문에 blob URL로 AudioWorklet 모듈을 불러올 수 없다.** Worker도 같다: `new Worker(blob URL)`은 Trusted Types에 막히고, 정책을 만들어 넘겨도 `script-src` 허용 목록에 `blob:`·`data:`가 없어 불러오지 못한다 (Tampermonkey CSP 설정 "자동").
- **Chrome의 `canvas.toBlob`(메인 스레드 `OffscreenCanvas.convertToBlob`도) PNG는 메인 스레드가 한가할 때 조금씩 인코딩한다.** YouTube에서 추천 영상으로 넘어간 직후처럼 페이지가 바쁘면 720p도 1~2초 밀린다. `toDataURL`은 바로 인코딩하지만 그동안 페이지를 멈춰(1080p 약 0.1초, 4K 0.15~0.4초) 4K면 녹화 시계가 그 구간을 잘라 낸다. `CompressionStream`도 압축이 메인 스레드에서 돈다.
- **Chrome 클립보드(`navigator.clipboard.write`)는 이미지로 `image/png`만 받고, 받은 PNG를 브라우저 프로세스에서 풀어 다시 압축해 넣는다** → 클립보드용 스크린샷은 압축 없는 PNG(zlib stored 블록)를 행 단위로 10ms씩 나눠 만든다 (`output/screenshot.js` `rawPng`. 4K 한 번에 최대 약 70ms, 대부분 첫 `getImageData`). 압축 없는 PNG도 받아 주고 꺼낸 픽셀이 원본과 같다.
- **다른 프로세스의 프레임에 큰 ArrayBuffer를 postMessage로 넘기면(transfer 포함) 받는 쪽 메인 스레드가 통째로 복사하며 멈춘다** (Chrome 487MB: 보내기 0.37초, 받는 최상위 0.57초 멈춤). Blob으로 보내면 보내기는 바로 끝나고 받는 쪽이 `arrayBuffer()`로 비동기로 읽는다 (Chrome 0.77초·Firefox 1.4초, 그동안 브라우저(메인) 프로세스가 같은 크기를 잠깐 들고 있음) → 편집 창 녹화(`frames.js` `packClip`)
- **Firefox는 재생 중 YouTube가 영상 소스를 바꾸는 순간 `new VideoFrame(video)`가 InvalidStateError를 낸다** ("The video has not been initialized yet"·"not ready yet"). 그 프레임만 건너뛴다 (`capture/video-source.js`. 교차 출처 SecurityError는 그대로 멈춤)

## 유료 콘텐츠 표시

사이트마다 유료·멤버 전용 콘텐츠를 알아보는 단서 (`record/guard.js`). 로그인하지 않은 시험 프로필에서 확인했다. 유료 콘텐츠는 멤버가 아니면 재생되지 않아, 멤버가 볼 때의 값은 사이트 스크립트가 같은 값으로 시청을 막는 것으로 판단했다.


- **YouTube 멤버 전용(회원 전용) 영상의 시청 페이지는 제목 줄 `ytd-watch-metadata` > `ytd-badge-supported-renderer` 안에 `badge-shape.ytBadgeShapeMembership` 배지를 단다.** 글자는 언어를 따른다(한국어 "회원 전용"). 목록 칸(채널 멤버십 탭 등)의 같은 배지는 `.ytBadgeShapeCommerce`이고, 예전 화면은 `.badge-style-type-members-only` 클래스였다. 같은 배지가 숨은 예전 정보 칸(`ytd-video-primary-info-renderer`)에도 있다. 멤버가 아니어도 배지는 보이고 영상은 재생되지 않는다 → 판별은 제목 줄 배지로 (`record/guard.js`)
- **YouTube에서 페이지 안에서 다른 영상으로 옮기면 주소는 바로 바뀌지만 제목 줄 배지는 0.5~1.5초 뒤에 바뀐다.** 그사이 판별은 앞 영상 기준이다. 멤버 전용 영상으로 옮기면 그동안 녹화가 시작될 수 있어 1초마다 다시 판별해 멈추고 버퍼를 비우며, 저장·편집 창을 열기 직전에도 다시 판별한다
- **치지직은 화면에 표시가 없고, 라이브 상세·다시보기 상세 API의 `membershipBenefitType`(`NONE`·`MEMBER_ONLY`·`MEMBER_PREFERRED`)과 `paidProduct`(`{ paidProductId, accessible }`)로 나눈다.** 사이트 스크립트가 `MEMBER_ONLY`면 구독 안내를 띄우고, `paidProductId`가 있고 `accessible`이 아니면 막는다. 인기 채널 다시보기 254개는 모두 `NONE`·`null`이었다 (`paidPromotion`은 유료 광고 포함 표시라 상관없음)
- **SOOP 다시보기의 공개 범위는 `auth_no`다** (사이트 스크립트의 상수: 101 전체, 102 비공개, 103 팬, 104 팬클럽, 105 클럽BJ, 106 매니저, 107 구독). 107은 "구독 플러스 전용" 다시보기로, 구독팬이 아니면 플레이어에 그 안내만 뜨고 재생되지 않는다. 방송국 목록 API(`api-channel.sooplive.com/v1.3/channel/<아이디>/vod/<review·normal>`)의 `authNo`, 다시보기 정보 API의 `auth_no`가 같은 값이다. 목록 칸에는 `구독+` 표시가 붙지만 재생 화면에는 없다
- **SOOP 주소는 `sooplive.com`으로 옮겨 갔다.** `www.sooplive.co.kr`은 `www.sooplive.com`으로 넘어가고, 다시보기는 `vod.sooplive.com`이다 (`prefs/sites.js`에 둘 다 둠)
- **Bilibili 영상 정보 API(`api.bilibili.com/x/web-interface/view`)는 쿠키 없이 부르면 412로 거절한다.** 쿠키를 실으면 받는다. 충전 전용은 `is_upower_exclusive`, 유료는 `rights.pay`·`ugc_pay`·`arc_pay`. 같은 값이 페이지 전역 `__INITIAL_STATE__.videoData`에도 있지만 스크립트 글자로는 들어 있지 않아 유저스크립트(샌드박스)가 읽을 수 없다
- **판별하지 못한 사이트**: Twitch는 로그인하지 않은 GQL로 다시보기 목록을 받지 못한다(빈 목록). 트위캐스 방송 정보(`streamserver.php`)에는 멤버십·유료 값이 없다. X·Instagram·TikTok·Facebook의 구독자 전용 콘텐츠는 로그인해야 보여 확인하지 못했다

## 탭 사이 blob URL

- **페이지는 다른 출처가 만든 blob URL을 읽을 수 없다** (Chrome·Firefox. 같은 출처의 다른 탭은 읽음). 다른 출처 탭 안에 만든 쪽과 같은 출처 iframe을 띄워도 못 읽는다 (최상위 사이트마다 나뉨. Firefox는 `privacy.partition.bloburl_per_partition_key`, 기본 켜짐).
- **Chrome은 확장 페이지가 어느 출처의 blob URL이든 읽는다.** Chrome Tampermonkey(5.5)는 `GM_xmlhttpRequest`의 blob URL을 확장 쪽(offscreen 문서)에 넘겨 읽으므로 다른 출처 탭이 만든 blob도 받는다 (`@connect` 없이, 4K 압축 없는 PNG 33MB 0.3~0.4초).
- **Firefox는 확장 페이지도 다른 출처의 blob URL을 읽지 못한다**: blob URL은 만든 출처를 포함(`Subsumes`)하는 쪽만 읽을 수 있고(`ContentPrincipal::MayLoadInternal`), 확장 호스트 권한(`AddonAllowsLoad`)은 그 뒤라 보지 않는다. 브라우저 콘솔에 "보안 오류: …의 내용은 blob:…(으)로부터 읽을 수 없습니다". 그래서 Firefox Tampermonkey(5.5)는 blob URL을 탭 안에서 `fetch`하고, 실패하면 처리하지 않아 `onerror`·`ontimeout` 없이 멈춘다.
- **AdGuard for Windows의 `GM_xmlhttpRequest`는 blob URL을 같은 출처 탭에서도 읽지 못한다** (상태 500). 요청을 `local.adguard.org`로 보내 브라우저 밖 프록시가 받아 오기 때문이다. AdGuard는 localhost·LAN 주소 페이지에는 스크립트를 넣지 않는다.
- **AdGuard에는 `GM_addValueChangeListener`가 없다.** 프레임 사이 명령(bus)·다른 탭 연결·다른 탭의 설정 변경 반영이 모두 이것에 기댄다. 그래서 `main.js`는 `GM_info.scriptHandler`가 AdGuard면 아무것도 시작하지 않고 지원 사이트 최상위에 "Tampermonkey에 설치해 주세요" 알림만 띄운다. 다른 스크립트 관리자에 이것이 없으면(`HAS_LISTENER`) 브리지·탭 연결을 만들지 않고 프레임마다 연결되지 않은 iframe처럼 따로 돈다 (부르면 최상위가 `createApp` 전에 예외로 멈췄다).
