# 구조와 설계

코드가 어떻게 나뉘어 있고 어떻게 동작하는지. 브라우저마다 다른 동작과 그 실험 결과는 [browser-notes.md](browser-notes.md), 사용자가 정한 것과 알려진 한계는 [decisions.md](decisions.md)에 있다.

## 폴더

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
  output/              download · file-name 파일 이름 틀 · screenshot 스크린샷 이미지 · diagnose 진단
  ui/                  layer · toast · hotkey · pointer · overlay · settings · file-name-field · shutter · burst 연사 고르는 창
  ui/editor/           editor 편집 창 · preview 영상 · preview-audio 소리
test/                  replay.html · frame.html · blank.html · embed.html
tools/                 dev-test.mjs 시험 서버 · browser/ 시험 브라우저 도구
docs/                  개발 문서
```

## 진입점·기능 연결

- `main.js`: 진입점. 모든 페이지·프레임에서 돈다(@match 전체).
  - 지원 사이트(sites.js)만 녹화·버튼·단축키. 그 밖의 최상위는 지원 사이트 iframe이 연결해 오면 설정 창·저장 대행(passive), 그 밖의 iframe은 아무것도 안 함
  - Tampermonkey 메뉴는 최상위에 "설정" 하나만, 사이트와 관계없이 모든 최상위에 등록 (사이트를 꺼도 설정 창을 열 수 있게)
  - 설정 변경 반영, 프레임 사이 명령 채널(GM 저장소)
- `app.js`: 사용자 기능 연결 (GM API는 넘겨받음). 스크린샷·저장·설정 창 흐름은 `app/`의 모듈이 맡고, `createApp`은 공유 상태(설정·버튼 위치·사이트 켜짐)를 들고 버튼·단축키·다른 프레임 요청을 그 흐름에 잇는다.
  - 녹화 시작/중단: 버튼 오른쪽 클릭은 버퍼를 비우고 중단
  - 저장: 저장 버튼 클릭은 바로 저장·오른쪽 클릭은 편집 창 (설정 saveButtonSwap이면 서로 바꿈). 단축키는 녹화 저장(hotkey, 바로 저장)·편집 창(editHotkey) 둘로 나뉜다. 편집 창이 떠 있으면 둘 다 고른 구간 저장이고 다른 단축키는 쉰다
  - 스크린샷: 버튼 클릭은 클립보드·오른쪽 클릭은 파일 (설정 screenshotButtonSwap이면 서로 바꿈). 클립보드는 늘 PNG, 파일은 설정 screenshotFormat(PNG·JPG·WebP). 설정 screenshotAlsoFile이면 클립보드 복사(버튼·단축키, iframe·다른 탭 영상 포함)가 파일도 저장한다
  - 단축키: 마우스가 영상 위일 때만. 시작/중단·녹화 저장·편집 창은 기본 없음(저장·편집 창은 녹화 중일 때만), 스크린샷 파일 Ctrl+S(이 프레임 영상 위에서 길게 누르면 연사: 누른 순간 프레임을 잡아 두고 300ms 안에 떼면 그 프레임을 파일로, 더 누르면 `bursts.holdKey`가 연사), 스크린샷 클립보드 Ctrl+C(글자를 선택해 두었으면 가로채지 않음). 겹치면 `normalizeConfig`가 HOTKEY_KEYS 순서로 뒤의 것을 끈다
  - iframe·다른 탭 영상: 저장·편집 창은 그쪽에 명령(`save`, `edit` 플래그)을 넘기고, 스크린샷은 이미지를 받아 이 프레임에서 클립보드에 넣거나 내려받는다 (파일은 압축한 PNG로 받아 이 프레임이 screenshotFormat으로 바꿈: `convertImage`)
  - 예전 설정 saveHotkeyAction 'edit'은 `migrateConfig`(prefs/defaults.js)가 읽을 때 쓰던 저장 단축키를 편집 창 단축키로 옮긴다
- `app/shot.js`: 스크린샷 흐름 `createShots`
  - 이 프레임 영상 → 클립보드(못 넣으면 파일)·파일, 셔터음
  - 파일로도 저장(screenshotAlsoFile): 클립보드에 넣은 뒤 같은 프레임을 파일로 내려받고 결과 `'both'`(알림 "클립보드에 복사하고 파일로 저장함"). 파일 저장이 실패해도 복사는 성공으로 두고 오류 알림만 띄운다. 다른 프레임·탭이 넣었다는 알림(`copiedByOther`)은 파일 여부를 실어 오지 않아 설정값(모든 프레임·탭 공통)으로 문구를 고른다
  - 클립보드용으로 받은 압축 없는 PNG(iframe·다른 탭 영상)를 파일로 저장할 때는 PNG여도 다시 압축한다 (`convertImage`의 `recompress`. 4K면 약 33MB)
  - iframe·다른 탭 영상은 이 프레임이 클립보드 쓰기를 시작하고 PNG를 받아 채움. 권한 정책에 막힌 iframe은 최상위에 맡김
  - 다른 프레임·탭에 보낼 PNG(`capturePng`)
- `app/burst.js`: 연사 흐름 `createBursts` (찍기는 영상이 있는 프레임. iframe 영상의 고르는 창은 편집 창처럼 최상위에 뜬다: `remotePicker` → `frames.js` `requestBurst`가 bus로 묻고(`burstAsk`/`burstReply`, 최상위 `frameAnswer`: 떠 있으면 busy, iframe이 전체 화면이면 local) 최상위는 답할 때 장 수만큼 빈 칸으로 고르는 창을 먼저 띄우고, iframe은 미리보기 ImageBitmap(넘겨줌)을 압축을 기다리지 않고 순서대로 바로 보내(`burstShot`) 최상위가 칸부터 채우고(`framePut` → 고르는 창 `put`), 원본(압축한 Blob, 복사 없음)은 그 장의 압축이 끝나는 대로 따로 보낸다(`burstBlob`). 최상위의 `shot.blob`은 원본이 오면 풀리는 Promise(못 오면·30초가 지나면 실패)라, 저장은 원본이 늦으면 그때만 기다리고(💾 저장 중…), 복사는 기다리지 않고 원본이 아직 안 온 장이면 바로 실패를 알리며(고르는 창이 장마다 원본 도착을 추적해 `onCopy(i, ready)`로 넘김) 예상 크기는 원본이 온 장부터 셈한다. 받기 끝·요청 번호 정리는 마지막 원본 기준. 압축을 최상위로 옮기지 않은 것은 같은 일과 메모리(4K 30장 약 1GB)를 옮기기만 해서다. 저장·복사는 최상위. 파일 이름의 제목·사이트는 iframe의 것. 최상위가 못 맡으면 iframe 안에 띄운다. iframe·다른 탭 영상은 Ctrl+S 길게 누르기로 그쪽이 연사하고 고르는 창도 그쪽에 뜬다(`holdRemote` → `frames.js` `burstHovered`·`tabs.js` `burstOther` → `remoteBurst`. 다른 탭에서 마우스가 그 탭의 iframe 영상 위면 그 탭 최상위가 다시 iframe에 넘김). 셔터음은 키를 받은 최상위가 연사 간격마다 낸다. 설정 `burstShutter`를 따름)
  - 설정 `burstEnabled`(기본 켜짐, 스크린샷 탭 "연사")를 끄면 연사하지 않는다: 버튼을 길게 눌러도 뗄 때 보통 클릭(`onBurst`가 null), 파일 저장 키는 누르자마자 한 장을 파일로 저장(알림 없음), 영상 쪽 `remoteBurst`도 시작하지 않는다. 끄면 설정 창에서 녹화 중 연사·연사 셔터음 줄을 접는다
  - 녹화 중인 영상은 설정 `burstWhileRecording`(기본 꺼짐, 스크린샷 탭 "녹화 중 연사")을 켜야 연사한다. 꺼져 있으면 버튼을 길게 눌러도 알림만 띄우고 뗄 때 보통 클릭, 파일 저장 키는 누르자마자 한 장을 파일로 저장하고 300ms 넘게 누르고 있으면 알림 (`app.js` `burstBlocked`: 이 프레임 영상은 `manager.recording`, iframe·다른 탭 영상은 녹화 중인 영상 위라고 알려 온 `save`. 영상 쪽 `remoteBurst`도 다시 확인)
  - 스크린샷 버튼을 왼쪽으로 300ms(`BURST_HOLD_MS`) 넘게 누르거나(`overlay.js`) 파일 저장 키를 길게 누르면(`holdKey`, 누른 순간 `shot.js` `grabForFile`로 잡은 프레임은 짧게 뗐을 때 저장) 시작해, 누르는 동안 100ms마다 찍고 3초(30장)에서 멈춘다. 첫 장은 바로, 이후 `setInterval`
  - `currentTime`이 그대로면(일시정지 등 새 프레임 없음) 그 장은 건너뛴다. 셔터음은 설정 `burstShutter`(스크린샷 탭 "연사 셔터음")를 따라 장마다(기본)·처음 한 장만·내지 않음 (`openBurstShutter(volume, mode)`: AudioContext 하나를 열어 두고 `play()`마다 소리를 냄. `first`면 첫 `play()`만, `off`면 AudioContext를 열지 않음)
  - 찍는 대로 `captureFrame`의 `file()`로 설정한 파일 유형(screenshotFormat)으로 압축해 두고, 고르는 창용으로 너비 960 미리보기 캔버스만 따로 그려 둔다 (4K 30장을 압축 없이 들면 약 1GB). 캡쳐 시각 도장도 찍을 때 그린다
  - 저장: 1장은 그 파일(ArrayBuffer, 스크린샷처럼), 2장 이상은 client-zip `downloadZip`으로 압축 없이 묶은 ZIP(Blob). 이름은 스크린샷 파일 이름 틀 + `.zip`, 안의 파일은 틀 뒤에 `_01` 번호. 클립보드는 고른 장을 PNG로 바꿔 넣는다
- `app/save.js`: 저장 흐름 `createSaver`
  - 바로 저장, 편집 창 (iframe이면 최상위에 사본을 보내 띄우고, 못 맡기면 이 프레임)
  - iframe이 보낸 사본으로 띄우는 최상위 편집 창(`openFrameEditor`)
  - 저장 알림, 디버그 보고 (MP4 재분석·진단 로그 복사, 배포 빌드에서는 빠짐)
- `app/settings-flow.js`: 설정 창 띄우기 `createSettingsFlow`
  - 띄울 프레임(최상위·전체 화면 iframe·이 프레임), 저장한 설정·사이트별 동작 반영
  - 전체 화면이 풀리면 iframe에 띄운 창을 입력 중이던 값째 최상위로 옮김

## prefs/ 설정

- `sites.js`: 기능을 켤 사이트 목록(`SITES`, 이름·호스트 묶음)과 사이트별 동작 `siteModeOf`
  - 설정 창에서 사이트마다 사용 안 함(off)·수동(manual, 기본)·자동(auto)을 고르고 GM 저장소 `siteModes`에 둔다
  - 목록에 없는 사이트는 사용자가 호스트로 추가한다 (호스트·`*.` 하위 도메인, 주소를 넣거나 "이 사이트" 버튼. GM 저장소 `customSites` 호스트 패턴 목록, id `custom:<호스트>`, main.js가 `setCustomSites`로 넣음)
  - 켜고 끄기는 main.js가 (목록에 없는 페이지도) `siteModes`·`customSites` 변화를 듣고 바로 반영(`app.setSiteOn`, 켜면 녹화 대기). 자동 녹화는 페이지를 새로 불러올 때만 켠 채 시작
- `defaults.js`: 설정 기본값, 해상도 선택지(480/720/1080), 저장 길이 상한(5분), 비트레이트 계산(설정 없이 해상도로 정함), 예전 설정 보정 (GM API 없음)
- `config.js`: GM_getValue/GM_setValue로 설정 읽기·저장 (main.js 말고 '$' 모듈을 쓰는 유일한 곳). 기본값과 다른 항목만 저장하고, 예전 설정은 불러올 때 형식·범위로 보정한다 (`normalizeConfig`)

## link/ 프레임·탭 사이

- `frames.js`: iframe 지원
  - iframe → 최상위 상태 보고(postMessage), 최상위 → iframe 저장·상태 명령(GM 저장소), iframe → 최상위 파일 저장(확장자는 mp4·png·jpg·webp·zip만)·설정 창 요청. iframe은 시작하자마자 최상위와 연결(키 확인)한다
  - 스크린샷 단축키는 키를 받은 최상위가 클립보드 쓰기를 시작하고 iframe에서 PNG를 받아 채운다 (iframe에는 초점·사용자 활성화가 없음). iframe이 권한 정책(`clipboard-write`)에 막혀 있으면 iframe 버튼·단축키 스크린샷도 PNG를 보내 최상위가 대신 클립보드에 쓴다
  - 연사 고르는 창도 같은 방식으로 최상위에 띄운다 (`requestBurst`·`canBurst`·`onBurst`, 사진은 이미 압축한 Blob이라 복사 없음)
  - 편집 창은 iframe이 잡은 녹화를 복사해 최상위에 넘기고(iframe은 그 뒤 잡은 녹화를 놓음) 최상위가 미리보기·구간 저장(MP4 묶기·내려받기)을 한 뒤 저장 정보만 iframe에 알린다. iframe이 전체 화면이거나 최상위와 연결되지 않았으면 iframe 안에 띄우고 iframe이 저장
- `tabs.js`: 초점이 다른 창에 있어도 마우스 아래 영상을 저장·스크린샷 단축키로 다룸
  - 녹화 중이거나 마우스가 영상 위인 탭의 최상위가 GM 저장소 `videoTabs`에 마우스가 녹화 중인 영상 위인지(save)·녹화 대상 영상 위인지(shot)를 올린다 (iframe 포함. 바뀌면 바로, 아니면 2초마다. 6초 넘게 안 쓰면 없는 것으로 봄)
  - 키를 받은 최상위는 마우스가 자기 영상 위가 아니어도 그런 다른 탭이 있으면 단축키를 가로채 `tabCommand`로 넘긴다 (초점이 없는 창도 마우스 이동은 받는다)
  - 파일 저장 키 길게 누르기: 키를 받은 탭이 300ms 뒤 `burstOther`로 영상 탭에 `burst` start를 보내고, 키를 떼면 stop (놓쳐도 그 탭은 3초에 멈춤). 영상 탭은 셔터음 없이 찍고(사용자 동작이 없어 소리를 못 낼 수 있음), 키를 받은 탭이 100ms마다 셔터음을 낸다 (영상 탭이 건너뛴 장도 소리는 남. 장마다 알림을 주고받지 않아 GM 저장소 쓰기를 늘리지 않음). 마우스가 영상 탭의 iframe 영상 위면 그 탭 최상위가 iframe에 넘긴다. 고르는 창은 영상 탭에 뜬다. 짧게 떼면 보통 파일 스크린샷. 고르는 창이 떠 있는 탭은 `videoTabs`에 영상 위가 아니라고 올린다
  - 스크린샷은 키를 받은 탭이 클립보드 쓰기를 바로 시작하고, 영상 탭이 `tabShot`으로 PNG를 보낸다 (받으면 바로 지움). Chrome은 압축 없는 PNG의 blob URL만 싣고 받는 탭이 `GM_xmlhttpRequest`로 읽는다 (2.5초 안에 못 읽으면 base64로 다시 받음). Firefox는 압축한 PNG를 base64로 싣는다 ([browser-notes.md](browser-notes.md) "탭 사이 blob URL")
- GM 저장소 변경 알림(`GM_addValueChangeListener`)이 없는 스크립트 관리자에서는 프레임·탭을 잇지 않고 프레임마다 따로 돈다 ([browser-notes.md](browser-notes.md) "탭 사이 blob URL"의 AdGuard)

## record/ 녹화

- `detector.js`: 처음 녹화할 video 찾기 (재생 중인 것 중 가장 큰 것, 없으면 그냥 가장 큰 것), 썸네일 미리보기 영상 판정 `isPreviewVideo` (링크 `<a>`·YouTube `ytd-video-preview` 안. 녹화 대상·버튼 줄·단축키에서 뺌)
- `manager.js`: 녹화 관리
  - 사이트 켜고 끄기(`setEnabled`: 끄면 녹화·버퍼·대상을 비움), 녹화 켜기·끄기(`armed`, 수동 사이트는 꺼진 채 시작), 녹화 대상 video 선택
  - 꺼져 있을 때 녹화 가능 여부 미리 확인(`probe`: DRM·유료 콘텐츠·프레임 한 장)
  - 유료·멤버 전용 콘텐츠(`premium`: main.js가 이 프레임 사이트의 `guard.js` 판별 함수를 넘김, 설정 `blockPremium`): 대상이 해당하면 녹화 불가로 표시한다. 1초마다·저장과 편집 창을 열기 직전·설정이 바뀔 때 대상을 다시 판별해(`#recheck`), 새로 해당하면 녹화를 멈추고 세션·남긴 버퍼를 비우고(`onPremium` → app.js가 편집 창을 닫음), 빠지면 녹화 불가를 풀고 녹화를 켜 두었으면 다시 녹화한다. 이렇게 막은 것만 `premiumBlocked`에 적어 DRM·교차 출처 녹화 불가는 풀지 않는다. 스크린샷·연사는 `blockedReason(video)`(녹화 불가 이유 또는 유료 판별)로 막는다 (녹화 대상이 아닌 영상도 판별)
  - 중단하면 버퍼를 남김(`held`): 저장처럼 소리가 영상 끝까지 들어오길 최대 1초 기다려 끝을 맞춤(`ReplaySession.finish`). 저장하거나 다시 켜면 비움, 편집 창을 그냥 닫으면 남김
  - 편집 창에 넘길 녹화 잡기(`captureClip`), 소스 교체(loadstart) 시 버퍼 비우고 새 세션
- `guard.js`: 유료·멤버 전용 콘텐츠 판별 (`premiumRule(사이트 id, { fetchJson })` → `(video, at = location) → 이유 | null`, 판별기가 없는 사이트는 null). 단서를 못 찾거나 오류가 나면 막지 않는다. 화면을 읽는 판별(YouTube)과 사이트 API를 읽는 판별(치지직·SOOP·Bilibili)이 있다. API 판별은 주소에서 영상 번호를 뽑아 키마다 한 번 받아 두고(`cached`: 다시보기 10분·라이브 1분, 실패하면 30초 뒤 다시, 최대 100개), 받는 동안·실패하면 막지 않으며 다시 받는 동안은 앞 결과를 쓴다. API는 main.js가 넘긴 `fetchJson`(GM_xmlhttpRequest, 쿠키 포함, 받을 곳은 머리글 `@connect`)으로 받는다. 사이트별 판별기 ([browser-notes.md](browser-notes.md) "유료 콘텐츠 표시")
  - YouTube: 시청 페이지는 보이는 `ytd-watch-flexy`의 제목 줄(`ytd-watch-metadata`) 멤버십 배지(`.ytBadgeShapeMembership`, 예전 화면 `.badge-style-type-members-only`·`-first`), 쇼츠는 영상이 든 `ytd-reel-video-renderer`의 배지. 추천·검색 목록의 같은 배지는 보지 않는다. 영상이 `#movie_player`·`ytd-player` 밖이면 보지 않는다 ([browser-notes.md](browser-notes.md) "유료 콘텐츠 표시")
  - 치지직(`naver`, `chzzk.naver.com`의 `/live/<채널>`·`/video/<번호>`): 라이브 상세(`service/v3/channels/<채널>/live-detail`)·다시보기 상세(`service/v3/videos/<번호>`)의 `membershipBenefitType`이 `MEMBER_ONLY`이거나 `paidProduct.paidProductId`가 있으면
  - SOOP(`vod.sooplive.com`·`.co.kr`의 `/player/<번호>`): 다시보기 정보(`api.m.sooplive.com/station/video/a/view`, POST `nTitleNo`)의 `auth_no`가 107(구독)이거나 `is_ppv`면. 라이브는 판별하지 않는다
  - Bilibili(`www.bilibili.com/video/<BV·av>`): 영상 정보(`x/web-interface/view`)의 `is_upower_exclusive`나 `rights.pay`·`ugc_pay`·`arc_pay`면
- `replay-session.js`: video 하나에 대한 상시 녹화 세션
  - 시계·캡처·인코더·링 버퍼 연결, 상태
  - 녹화 가능 여부 미리 확인(`precheck`)·출력 크기(`outputSize`), 저장(mux/pack.js로 묶음)
  - 편집 창용 녹화 잡기(`capture`): 그때의 패킷 참조와 디코더 설정을 들고 있어 녹화가 이어지거나 버퍼가 비워져도 구간 저장 가능
- `ring-buffer.js`: GOP 단위로 인코딩된 패킷 보관, 최근 N초 꺼내기, 꺼낸 것에서 구간 다시 자르기(`sliceSnapshot`: 시작은 그 이전 키프레임, 끝은 디코딩 순서로)

## capture/ 캡처

- `clock.js`: 영상·소리 공통 재생 시계 `PlaybackClock` (동작은 아래 "설계 요점")
- `video-source.js`: 새 프레임 → VideoFrame (원본 크기 그대로, 출력 크기로 맞추는 것은 인코더). 새 프레임은 requestVideoFrameCallback으로, Firefox는 매 rAF에서 `mozPaintedFrames`가 늘었을 때 (rAF로 0.25초 못 잡거나 통계가 꺼져 있으면 rVFC). 상태 `frameVia`
- `audio-source.js`: captureStream + MediaStreamTrackProcessor → AudioData, 트랙 전환·형식 변환·공백 채우기 (Chrome)
- `recorder-audio-source.js`: Firefox 기본. 캡처 스트림 소리 트랙 → MediaRecorder(Opus), 폴백은 Web Audio 그래프. 인코딩된 패킷을 바로 내놓아 세션의 소리 인코더 자리도 맡음
- `webm-opus.js`: MediaRecorder WebM 조각에서 Opus 패킷·OpusHead를 꺼내는 스트리밍 파서
- `element-graph.js`: 요소당 한 번만 만드는 Web Audio 그래프(createMediaElementSource), 자동 재생 대기
- `element-audio-source.js`: 폴백. Web Audio + ScriptProcessor (MediaRecorder가 없을 때, audio-source.js를 상속)

## encode/·mux/ 인코딩·먹싱

- `encode/video-encoder.js`: H.264 설정 선택, 키프레임 강제, 대기열 밀림 시 프레임 버림
- `encode/avcc.js`: 깨진 avcC(Firefox)를 키프레임 안 SPS·PPS로 다시 만듦
- `encode/audio-encoder.js`: AAC(안 되면 Opus), restart(), 오류 시 자동 재시작
- `encode/common.js`: 두 인코더가 함께 쓰는 설정 지원 확인(`isConfigSupported`)·코덱 회수 판정(`isReclaimError`)
- `mux/mp4.js`: Mediabunny로 MP4 먹싱 (첫 영상 키프레임을 0초로). 결과는 Blob: fastStart 'reserve'(앞에 moov 자리, 패킷 수로 크기를 정함) + StreamTarget으로 나오는 조각을 바로 Blob에 모은다 (MP4 한 덩어리 ArrayBuffer와 Blob 사본을 만들지 않음)
- `mux/pack.js`: 꺼낸 구간을 MP4로 묶고 저장 정보(소리 없음·부족 이유 `audioNote` 포함)를 만듦(`packSnapshot`, `dropAudio`면 소리 트랙 없이). 세션 없이도 됨: iframe 녹화를 받은 최상위 편집 창

## output/ 파일·진단

- `download.js`: 파일 이름(`makeFileName`: 설정의 틀 + 이 문서 제목·이 프레임 호스트 기본값), 다운로드
- `file-name.js`: 파일 이름 틀. 설정 `recordFileName`·`screenshotFileName`은 `<제목>_<날짜>-<시각>`처럼 항목을 `< >`로 감싼 글자(`< >`는 파일 이름에 못 쓰는 글자라 사용자가 적은 글자와 섞이지 않음, 모르는 `<이름>`은 글자로 남아 `_`로 바뀜)
  - 항목: 녹화는 제목·사이트·날짜·시각·영상 길이(`30초`), 스크린샷은 제목·사이트·날짜·시각·캡쳐 시각(`01-23-45`, 라이브는 빈 값). 사이트는 영상이 있는 프레임 호스트로 `sites.js` 이름을 찾고, 목록에 없으면 호스트
  - 제목은 `stripSiteName`으로 사이트 이름을 뗀다: 영상·페이지 호스트의 사이트(`sites.js` `titles`)와 호스트 이름 부분(목록에 없는 사이트)이 구분 기호(`- | – — · • / :`, `_`, ` on `)와 함께 앞이나 뒤에 붙은 것을 한 번씩만 (`가수 - 숲 - YouTube` → `가수 - 숲`). YouTube 알림 수 `(3) `도 뗀다
  - 채운 뒤 경로·제어 문자는 `_`, 끝의 점·공백은 지우고 120자로 자르며 Windows 예약 이름(CON 등)에는 `_`를 붙인다. 빈 결과는 `AfterClip`
  - 제목은 녹화·스크린샷 모두 영상이 있는 문서의 제목이다 (비었으면 최상위가 bus로 보낸 페이지 제목이나 받는 쪽 제목). 최상위 편집 창 저장은 `save.js`가 iframe이 녹화 사본과 함께 보낸 제목(`clip.title`)·호스트(`clip.host`)로 짓는다. iframe·다른 탭 영상(키를 받은 프레임·탭이 아닌 곳)의 스크린샷은 그쪽이 PNG와 함께 영상 시각·호스트·제목을 보낸다 (`shotPlace`. 다른 탭은 그 탭 iframe 영상이면 iframe 제목, blob 읽기에 실패해 base64로 다시 보낼 때도 같은 값)
- `screenshot.js`: 스크린샷(현재 프레임 → 이미지). 클립보드용은 조금씩 나눠 만드는 압축 없는 PNG, 파일·다른 탭에 보낼 것은 toBlob (파일은 설정한 유형, JPG·WebP 화질 0.92, 다른 탭에 보낼 것은 PNG). 받은 PNG는 `convertImage`로 바꾸고, 확장자는 만든 이미지의 MIME(`shotExt`)으로 붙인다. 캡쳐 시각은 설정한 구석에 기준(`stampSource`)에 따라 재생 그림 + 재생 위치 `HH:MM:SS`, 또는 시계 그림 + 날짜·시각 `YYYY.MM.DD HH:MM:SS`(날짜 제외면 `HH:MM:SS`)로 그린다 (`stampOf`·`drawStamp`, 그림은 글꼴에 기대지 않게 직접 그림)
  - 설정 `screenshotStamp`(구석 위치, 빈 값이면 끔)이면 프레임을 그린 캔버스 구석에 영상 시각 `HH:MM:SS`(`currentTime` 버림)를 흰 글자 + 검은 그림자로 그린다. 글자 크기는 짧은 변의 3.5%, 여백은 글자 크기만큼. 클립보드·파일·iframe·다른 탭 스크린샷이 모두 `captureFrame`을 거치므로 같은 그림이 된다 (iframe·다른 탭은 영상이 있는 프레임의 설정을 따름). 길이가 Infinity인 라이브는 찍지 않는다
- `diagnose.js`: 패킷 분석, MP4 다시 읽어 검증 (진단용)

## ui/ 화면

- `layer.js`: Shadow DOM + popover 최상위 레이어 (전체 화면 대응, 입력이 페이지로 새지 않게)
  - 전체 화면이 아니면 `<html>`에 붙인다. 설정 창만 `inBody`로 `<body>`에 붙인다 (파일 이름 칸이 contenteditable인데 Firefox는 `<body>` 밖 contenteditable에 글자를 넣지 못함. popover라 위치는 `<body>` CSS 영향 없음)
  - 층마다 스타일은 JS 옆의 `.css` 파일(`toast.css`·`overlay.css`·`overlay-notice.css`·`settings.css`·`burst.css`·`editor/editor.css`)에 두고 `import CSS from './x.css?inline'`으로 문자열을 받아 `createLayer({ css })`로 Shadow DOM의 `<style>`에 넣는다. `?inline` 없이 가져오면 vite-plugin-monkey가 `GM_addStyle`로 페이지 문서에 넣어 Shadow DOM에는 적용되지 않고 페이지를 건드린다. 빌드(배포·디버그 모두)에서 CSS는 압축된다
  - 색·글자색·바탕·그림자·모서리·글꼴은 `theme.css`의 `:host` 변수(`--ac-accent` 강조색, `--ac-highlight` 노랑, `--ac-text-*`, `--ac-surface` 등)로 모아 두고, `createLayer`가 층마다 CSS 앞에 붙인다. 층 CSS에서는 이 변수를 쓰고 값을 직접 쓰지 않는다. 직접 쓰는 것은 검정·흰색 반투명 겹침(배경 가림, 미리보기 가림)과 영상 바탕(`#000`)뿐이다. 새 역할의 색이 필요하면 `theme.css`에 변수를 더한다
- `toast.js`: 페이지를 멈추지 않는 알림
- `hotkey.js`: 단축키 문자열('Ctrl+KeyS', e.code 기준)과 전역 단축키. `onRelease`를 주면 그 키(수정 키가 아닌 키)를 뗄 때·창이 초점을 잃거나 숨겨질 때 부른다 (파일 저장 키 길게 누르기)
- `pointer.js`: 마지막 마우스 위치가 녹화 대상 영상 위인지와 그 변화, 마우스 아래 영상(대상이 아니면 보이는 영상 중 가장 작은 것). 영상은 화면에 보이는 부분만 보고(`visibleRect`, 영상 높이의 1/4 넘게 보여야 하고 CSS로 숨겨지지 않아야 함), 마우스 자리에서 다른 요소에 가려졌으면 위가 아닌 것으로 본다(`coveredAt`). 둘 다 오버레이도 씀
- `overlay.js`: 마우스를 올린 영상의 오른쪽 위에 녹화 상태와 아이콘 버튼(녹화 시작/중단·녹화 저장·스크린샷·설정)
  - 영상을 벗어나면 바로 숨김. 설정 창이 떠 있는 동안은 안 뜸. 설정에서 숨기면 Shift를 누른 채 올릴 때만 뜸 (메뉴가 없는 스크립트 관리자에서도 설정 창을 열 수 있게)
  - 왼쪽 손잡이로 끌어 위치를 옮기면 사이트(호스트)별로 GM 저장소 `overlayPositions`에 영상 안 비율로 저장 (iframe은 `<호스트> (iframe)` 키로 따로. YouTube watch와 embed가 같은 호스트라), 두 번 누르면 기본 위치. 설정 `showGrip`을 끄면 손잡이(`.nogrip`)를 Shift를 누른 동안만 보인다 (keydown/keyup과 pointermove의 modifier로 따라감. 끄는 중에는 키를 놓아도 보이고, 창 blur에서 놓은 것으로 봄)
  - 세로 영상(영상 요소 상자가 가로보다 세로가 김. 보이는 부분이 아니라 요소 전체로 봐서 스크롤로 잘려도 안 바뀜)에서는 버튼 줄을 세로 한 줄(손잡이 → 점 → 짧은 글자 → 버튼, `.vert`)로 쌓는다. 상태 글자는 짧게(`27초`·`준비`·`대기`·`불가`, 녹화 대기는 `0초`, 녹화 안 함은 글자 없이 점만, 소리 없음은 글자 색), 자세한 것은 툴팁. 위치는 가로와 따로 `<키> (세로)`로 저장하고 두 번 누르면 지금 모양의 위치만 지움
  - 가로 줄이 영상 왼쪽 절반에 있으면 손잡이·상태 점·시간이 영상 안쪽(오른쪽 끝)으로 간다. 끄는 중에는 손잡이가 가운데를 넘는 순간 바뀜. 세로 줄은 뒤집지 않음
  - 스크린샷 버튼을 왼쪽으로 300ms 넘게 누르고 있으면 연사(`onBurst`). 포인터를 붙잡아 버튼 밖으로 움직여도 뗄 때까지 찍고, 찍는 동안 버튼이 빨갛게 바뀌어 찍은 장 수를 보이며 버튼 줄이 숨지 않는다. 연사 뒤 따라오는 click은 버린다
  - 버튼 줄이 안 보일 때 단축키 스크린샷 결과는 영상 오른쪽 아래에 짧게 띄우고, 버튼 줄 자리와 겹치면 다른 구석(왼쪽 아래 → 오른쪽 위 → 왼쪽 위)으로
- `burst.js`: 연사 사진 고르는 창 `openBurstPicker`
  - 위 큰 미리보기(마우스를 올린 장, 번호·영상 시각·선택 여부), 아래 썸네일 격자 10열(30장이 한 화면). 처음엔 모두 해제
  - 원본(압축한 이미지)이 아직이면 칸 오른쪽 아래에 도는 고리(번호는 흐리게), 오면 초록 체크를 0.9초 보이고 지운다. 이미 받은 원본은 표시하지 않으려고 한 프레임 뒤에도 안 왔을 때만 고리를 단다 (iframe 원본이 뒤따라 올 때, 이 프레임에서 압축이 아직 안 끝났을 때)
  - 아직 받지 못한 장(iframe이 보내는 중)은 차례로 깜빡이는 빈 칸이고 고를 수 없다. 한 장도 없으면 미리보기 자리에 도는 표시. 제목 줄에 `29/30장 받는 중…`. 30초 안에 오지 않은 칸은 흐리게 지우고 알림
  - 고르기는 마우스로: 클릭 선택/해제, 끌기(처음 누른 장의 바뀐 상태로 지나가는 장을 맞춤), Shift+클릭(기준 장부터 사이 모두 선택)
  - 아래 줄 오른쪽 버튼 `☑️ 모두 선택` · `📋 N번 클립보드에 복사`(마지막으로 선택한 장. 그 장의 체크에 흰 테두리를 한 겹 더) · `💾 N장 저장 (ZIP)`(1장이면 `💾 1장 저장`), 위 오른쪽 ✕ 닫기. 왼쪽에 고른 장 수와 예상 크기(압축이 끝난 장의 실제 크기)
  - 키: Space 마우스 아래 사진 선택/해제, A 모두 선택/해제, C 마우스 아래 사진 복사(썸네일이나 큰 미리보기 위), Enter 저장, Esc 닫기(찍은 것은 버림). 방향키는 쓰지 않는다
  - 안내는 구분선 아래 두 줄(라벨 없음): 마우스 그림(설정 창 `mouseIcon`과 같은 크기)과 끌기 화살표, `Shift`+마우스, 사진 틀 위 커서 그림(크게 보기, C)
- `settings.js`: 설정 창
  - 탭: 일반(영상 위 버튼·유료 콘텐츠 보호·사이트별 동작·사이트 추가/삭제)·녹화·스크린샷·단축키 (저장 버튼·스크린샷 버튼의 클릭·오른쪽 클릭 동작 포함. 누르는 쪽을 칠한 마우스 그림 | 동작 이름 두 줄 표와 맞바꾸기 단추로 보이고 고른다, `clickSwap`. 단추를 누르면 두 동작 글자가 서로의 칸으로 곧게 0.26초 옮겨 간 뒤 맞바뀐다. 움직임 줄이기 설정이면 바로 바꾼다)
  - 모든 탭을 묶음으로 나눈다: 일반은 "표시 설정"(영상 위 버튼), "콘텐츠 보호"(유료 콘텐츠 보호 스위치, `blockPremium`)와 "사이트별 동작", 녹화·스크린샷은 "동작 설정"(버튼 동작·디버그 모드·파일로도 저장·녹화 중 연사(켜면 경고 줄을 `collapsible`로 펼침)·셔터음 크기·연사 셔터음. 파일로도 저장을 켜면 스크린샷 동작 표의 복사 칸이 `클립보드 + PNG`로 바뀜)과 "저장 설정"(저장 길이·해상도·싱크 보정·캡쳐 시각 넣기·기준·파일 이름. 캡쳐 시각을 끄면 위치·기준 줄을 접어 숨김), 단축키는 "녹화"와 "스크린샷". 묶음 제목(`h3`)은 작은 흐린 글씨 뒤로 가는 선을 이어 경계를 보인다
  - 하위 옵션 묶음(`optionGroup`: 연사 → 녹화 중 연사·연사 셔터음, 캡쳐 시각 넣기 → 위치·기준): 부모가 켜지면 부모 줄과 하위 줄을 옅은 바탕(`--ac-group`)·테두리 상자로 묶고 하위 줄 위에 점선을 긋는다. 하위 줄은 들여 쓰지 않고 이름만 흐리게 한다. 꺼지면 상자는 투명해지고 하위 줄은 `collapsible`로 접혀, 위아래 간격이 보통 줄 사이와 같다 (상자의 음수 여백이 이웃 줄 여백과 겹치게 맞춤)
  - 켜고 끄는 항목(영상 위 버튼·위치 손잡이·디버그 모드·캡쳐 시각 넣기)은 모두 같은 스위치 모양(32×18, 글은 40px에서 시작)이다. 켜고 끌 때 손잡이가 미끄러지고 바탕색이 0.2초 동안 바뀐다 (`prefers-reduced-motion`이면 바로). 체크박스는 `role=switch`에 `appearance: none`으로 그리고, 캡쳐 시각 넣기는 단추 안 `.track`을 같은 CSS 규칙으로 그린다. 옆에는 상태 글자를 보인다: 영상 위 버튼·위치 손잡이는 표시/표시 안 함(켜도 마우스를 올렸을 때만 보이므로 "항상"이라 하지 않음), 나머지는 켜짐/꺼짐 (체크박스는 `switchLabel`이 `data-on`·`data-off`를 달고 `.state::before`로 CSS가 쓴다. "이 탭 기본값"처럼 코드로 `checked`를 바꿔도 맞음)
  - 캡쳐 시각 넣기(`stampPicker`): 켜고 끄는 스위치(`role=switch`, "캡쳐 시각 넣기" 줄)와 16:9 영상 틀(196×110, 하위 줄 "캡쳐 시각 위치". 옆에 고른 구석 이름)을 따로 돌려준다. 틀의 4분의 1 칸이 각각 그 구석을 고르는 단추이고, 구석마다 카메라 화면 같은 ㄱ자 표시를 둔다 (고른 구석은 굵고 강조색, 그 자리에 기준에 맞는 예시 시각). 위치·기준 줄은 켰을 때만 펼쳐 보인다 (`collapsible`: grid 행 0fr ↔ 1fr + 흐려짐, 0.2초. 창을 처음 그릴 때는 움직이지 않고, `prefers-reduced-motion`이면 바로 바뀜). 다시 켜면 마지막으로 고른 구석(처음이면 오른쪽 아래)으로 돌아간다. 저장 값은 그대로 `screenshotStamp`(빈 값이면 끔). 기준은 드롭다운. 틀 너비는 날짜가 든 가장 긴 예시도 틀 안에 들어가게 정했다
  - 저장·취소는 모든 탭 공통, "이 탭 기본값"은 보고 있는 탭만. 탭 내용을 한 칸에 겹쳐 창 높이를 가장 긴 탭에 맞춤
- `file-name-field.js`: 설정 창의 파일 이름 칸. contenteditable 안에 항목을 `contenteditable=false` 알약(`data-token`)으로 두어 한 글자처럼 지워지고, 칸 아래 단추(mousedown을 막아 칸의 커서 유지)로 커서 자리에 넣는다. Enter는 줄바꿈 대신 창 저장, 붙여 넣기는 글자만. 미리보기는 YouTube 예시 값. Shadow DOM 선택 영역은 Chrome `root.getSelection()`, Firefox `document.getSelection()`
- `shutter.js`: 스크린샷 셔터음 (설정 screenshotVolume 0~100, 0이면 내지 않음. 연사는 `openBurstShutter`로 AudioContext 하나를 열어 두고 설정 burstShutter(every·first·off)대로 냄. 예전 screenshotSound: false는 `migrateConfig`가 0으로 옮김)
  - 크기는 제곱해 이득으로 쓴다 (40 → 0.16): 귀는 소리 크기를 로그로 느껴 그대로 쓰면 슬라이더 위쪽 절반에서는 거의 달라지지 않는다. 100이 녹음 그대로
  - 설정 창 슬라이더(`volumeSlider`, 5 단위)는 옆에 `40%`·`꺼짐`을 보이고, 놓으면(change) 고른 크기로 셔터음을 들려준다. 채운 부분은 Chrome은 `--fill` 그라데이션, Firefox는 `::-moz-range-progress`로 그린다
  - 녹음(shutter-sound.js, Ogg Opus 32kbps 모노 base64 약 2.3KB)을 decodeAudioData로 풀어 냄 (<audio>+data URL은 페이지 CSP에 막힐 수 있음)
  - 사용자 동작 안에서 AudioContext를 깨워 두고 성공하면 냄. iframe 영상의 단축키는 키를 받은 최상위가 냄

## ui/editor/ 편집 창

- `editor.js`: 녹화 편집 창
  - 미리보기, 썸네일 타임라인, 시작·끝 손잡이(시작은 키프레임에 맞춤, 끝은 프레임 단위), 시간 입력, 구간 재생(소리 포함), 예상 크기
  - 재생 줄: 3칸 그리드(`1fr auto 1fr`)의 가운데 칸에 재생·미리보기 소리 버튼, 왼쪽 칸에 시간. 양옆 칸 폭이 같아 시간 글자 폭이 바뀌어도 버튼이 가운데에 있다
  - 미리보기 볼륨: 소리 버튼에 마우스를 올리거나 키보드 초점(`:focus-visible`)이 가면 위로 세로 슬라이더(`writing-mode: vertical-lr`)가 뜬다. 클릭 초점으로는 남지 않아 마우스를 치우면 닫힌다. 버튼·M은 음소거, 버튼 위 휠은 5%씩. 볼륨과 음소거는 따로 들고(`previewVolume`·`previewMuted`, 이 페이지에 있는 동안 기억) `ClipAudio`의 GainNode 값은 음소거면 0, 아니면 볼륨. 슬라이더·휠은 음소거를 풀고, 볼륨 0에서 켜면 50%로. 소리를 미리 들을 수 없으면 버튼이 비활성이고 슬라이더도 뜨지 않음
  - 여기서 시작·끝: 시간 입력 뒤의 아이콘 버튼 두 개(세로선으로 들어가는 화살표 SVG, 끝은 좌우 반전. 설명·키는 `title`). SVG는 Trusted Types 때문에 `createElementNS`로 만든다
  - 창 아래 키 안내: 가로 구분선 아래 "탐색"(Space·←/→·Shift+←/→·M)·"편집"(I·O·A·Enter) 두 묶음, 왼쪽 라벨 칸과 키 사이 세로선, 키는 키캡 모양 `<kbd>` (`KEY_GROUPS`)
  - 소리 빼기: 구간 줄 오른쪽 토글 버튼 "🎵 소리 포함" ↔ "🎞 영상만" (두 글자를 한 칸에 겹쳐 하나만 보여 폭이 바뀌지 않고, 바탕색·저장 버튼 문구도 그대로. 창마다 꺼진 채 시작, 녹화에 소리가 없으면 비활성). `onSave(from, to, { dropAudio })` → `clip.export(from, to, { dropAudio })` → `packSnapshot`의 `dropAudio`가 소리 패킷·트랙을 빼고 묶는다. 저장 정보 `audioDropped`, 소리 없음 알림(`audioNote`)은 내지 않음. 예상 크기도 소리를 뺀 값
  - 최상위에 띄움 (iframe 영상이면 frames.js로 녹화를 받아서. iframe이 전체 화면이거나 최상위와 연결되지 않았으면 iframe 안). 낮은 창은 안내를 빼고 줄임
  - 키: Space·←/→(Shift 1초)·I/O·M·A(소리 빼기)·Enter·Esc. 볼륨 슬라이더에 초점이 있으면 화살표는 슬라이더가 받는다 (입력란과 같이 창 단축키를 건너뜀)
- `preview.js`: 편집 창 미리보기 `ClipPlayer`
  - 잡아 둔 H.264 패킷을 VideoDecoder로 캔버스에 (blob URL·MP4 사본 없음)
  - 옮기기는 그 GOP 키프레임부터 그 프레임까지 디코딩, 재생은 이어서 디코딩하며 소리 시각(없으면 실제 시간)에 맞춰 그림, 썸네일은 키프레임만
- `preview-audio.js`: 편집 창 미리보기 소리 `ClipAudio`
  - 소리 패킷(AAC·Opus)을 AudioDecoder로 재생 위치 앞 1.5초씩만 풀어 0.25초씩 모아 AudioContext에 패킷 시각대로 예약
  - `now()`는 getOutputTimestamp로 지금 들리는 소리의 시각. AudioContext는 재생 버튼·Space 안에서 깨움. 디코딩할 수 없으면 소리 없이 재생
  - 모든 소리가 지나는 GainNode 하나로 볼륨(`setVolume`, 0~1)과 음소거(`setMuted`)를 함께 건다

## test/·tools/

- `test/replay.html`: 개발 서버용 재현 시험 페이지 ([testing.md](testing.md) "재현 시험 페이지")
- `test/frame.html`: iframe 시험. 최상위 프레임 쪽 연결만 붙이고 replay.html을 iframe으로 띄움 (파라미터는 그대로 넘김)
- `test/blank.html`: 영상 없는 페이지 (다른 창 영상 저장·스크린샷 시험에서 초점을 둘 창. 개발 서버 `/`는 Tampermonkey 설치 페이지로 넘어가므로 쓰지 않음)
- `test/embed.html`: 스크립트를 삽입하지 않는 페이지 (localhost 최상위 + YouTube iframe, Tampermonkey에 설치한 빌드로 시험)
- `tools/dev-test.mjs`: 자동화 시험용 개발 서버 (3101부터 빈 포트, 작업 폴더마다 따로)
- `tools/env.mjs`: 시험 도구가 `tools/.env`(항목은 `tools/.env.example`)를 읽어 환경 변수로 넣음 ([testing.md](testing.md) "처음 준비")
- `tools/browser/`: 시험 브라우저 도구 ([testing.md](testing.md) "Tampermonkey 실제 환경 시험")

## 설계 요점

- 영상과 소리는 같은 `PlaybackClock`을 쓴다. 이 시계는 일시정지·버퍼링·탐색·탭 숨김 중에는 멈춘다. 100ms마다 스스로 확인해서, 300ms 넘게 확인하지 못했으면 그 구간을 잘라낸다. 소리는 잘라낸 길이만큼 뒤이어 들어오는 소리를 버린다.
- 링 버퍼는 키프레임 단위(GOP)로 버리므로 꺼낸 데이터는 항상 키프레임으로 시작한다. 키프레임은 1초마다 강제한다.
- 출력 해상도는 세션 시작 때 정한다 (짧은 변 `outputShortSide`). MP4 영상 트랙 하나에서 해상도를 바꾸기 어려우므로, 원본 해상도가 바뀌어도 출력 크기는 그대로다. 프레임은 원본 크기로 인코더에 넣고 인코더가 출력 크기로 맞춘다 (WebCodecs 명세가 요구하는 동작. 비율을 지키지 않으므로 녹화 중 원본 비율이 바뀌면 화면이 늘어난다).
- 소리 형식(샘플레이트·채널)은 세션의 첫 소리로 고정하고, 다른 형식은 `FormatConverter`로 변환한다.
- 재생 시계는 흐른 구간을 기록해 두어, 늦게 도착한 소리(MediaRecorder)의 실제 경과 시간 기준 시각도 녹화 시간으로 바꾼다 (`clock.mapWall`). 시계가 멈춰 있던 때의 소리는 버린다.
- 편집 창은 연 순간의 버퍼 전체를 패킷 참조로 잡는다 (복사 없음). 녹화는 그대로 이어지고, 창이 떠 있는 동안 링 버퍼에서 밀려난 패킷만큼 메모리를 더 쓴다 (최대 버퍼 2배). iframe 영상은 최상위에 사본을 넘긴 뒤 iframe이 잡은 것을 놓으므로 iframe 버퍼 1배 + 최상위 사본 1배다 (`savedByTop`·`markSaved`는 잡은 녹화를 참조하지 않게 따로 만든다). 구간 저장은 다시 인코딩하지 않으므로 시작이 키프레임(1초 간격)에 맞춰진다.
- 영상 실패는 세션 전체를 멈추고, 소리 실패는 영상만 계속 녹화한다. 저장 결과의 `info.audioNote`에 소리가 없거나 부족한 이유가 담긴다.

## 주요 동작

문제를 고치며 정한 동작과 그 이유.

- **가려진 영상 위의 버튼 줄**: 영상 상자만 보면 모달·메뉴·다른 패널이 덮었거나 CSS로 숨긴 영상 위에서도 버튼 줄이 뜬다. 그래서 `checkVisibility`(조상까지의 `opacity:0`·`visibility:hidden`)로 숨김을 보고, `elementsFromPoint`의 맨 위 요소(AfterClip 버튼 줄·알림 제외)로 가림을 본다. 맨 위 요소가 영상이나 그 조상이면, 전체 화면 요소 안이면, 영상과의 공통 조상이 플레이어 크기면 가리지 않은 것이다. 플레이어 크기는 한 변이 영상의 1.1배(+4px) 이내이고 다른 변이 4배 이내인 것이다. 레터박스는 한 변으로만 늘어나고, 9:16 영상이 16:9 플레이어에 든 경우 약 3.2배다. 넓이로 비교하지 않는 것은 영상이 화면 대부분을 차지할 때(YouTube 극장 모드 등) 페이지 전체 상자도 플레이어로 잡히기 때문이다. 공통 조상이 `<body>`·`<html>`이면 상자(문서 길이) 대신 창 크기로 본다. YouTube embed는 문서 전체가 플레이어라 컨트롤·제목 줄이 `<body>` 바로 아래에 있고 영상이 창을 채운다. 버튼 줄이 떠 있는 동안에도 250ms마다 확인해, 마우스가 멈춘 채 모달이 열리면 숨긴다. `pointer-events:none`인 덮개는 잡히지 않고, iframe 안 영상을 바깥 페이지가 덮은 것도 iframe 안에서는 알 수 없다
- **저장 중 녹화가 끊길 때**: 저장은 소리가 따라오길 최대 1초 기다린다. 그사이 세션이 멈추거나(소스 교체, 탭 숨김, 녹화 오류, 설정 변경) 버퍼가 비워지면(코덱 회수, 시작 직후 소리 맞춤) 바로 그만두고 이유를 알린다: "저장하는 동안 녹화가 멈춤 (영상 소스가 바뀜)", "저장하는 동안 녹화를 새로 시작함 (…). 잠시 뒤 다시 저장하세요" (`stop(reason)`, `resets`)
- **fps와 비트레이트**: 인코더 `framerate`는 원본과 관계없이 늘 60이다. 하드웨어 인코더는 `framerate`로 프레임당 비트를 정하므로, 원본이 60fps보다 적으면 실제 비트레이트가 그 비율만큼 낮아진다 (30fps 원본은 설정의 약 50%, 24fps는 약 40%)
- **소리 시작 맞춤**: 첫 키프레임 전에 온 소리를 링 버퍼가 들고 있는다. 소리가 실제로 늦게 오면 그 전 영상을 버리고 소리 시각 이후 첫 프레임을 키프레임으로 만든다 (`alignedSec`, 2초 넘게 늦으면 맞추지 않음)
- **소리 끝 맞춤**: 저장을 요청한 시점의 영상 끝까지 소리가 들어오길 최대 1초 기다린 뒤 그 시점에서 자른다 (`audioWaitMs`)
- **코덱 회수**("Codec reclaimed due to inactivity"): 고장으로 보지 않고 다음 입력 때 인코더를 새로 만들어 키프레임부터 다시 담는다 (`videoReclaims`, `audioEncoder.reclaims`). 소리 회수는 자동 재시작 횟수에 세지 않는다. 탭이 백그라운드로 가면 녹화를 끊고 버퍼를 비우며, 다시 보일 때 재생 중이면 새로 녹화한다 (`hiddenStops`)
- **재생 시계 시작**: 재생 중에 붙었는데 데이터가 모자라면(readyState < HAVE_FUTURE_DATA) 'playing'이 다시 오지 않으므로, 시계가 꺼져 있으면 100ms 확인 때도 시작 조건을 본다
- **iframe**: 명령은 GM 저장소로 보내 페이지가 흉내 낼 수 없다. 녹화본은 MessagePort로 최상위에 넘겨 `<a download>`로 저장한다 (`GM_download` 안 씀). 포트는 GM 저장소로 보낸 열쇠가, 파일은 번호·이름이 맞아야 쓴다
- **Firefox GOP 보정**(`alignGops`): 앞 GOP의 늦은 프레임은 키프레임 바로 앞으로 당기고, 새 GOP의 이른 프레임은 앞 GOP 최대 시각 뒤로 민다 (뒤 영상 전체를 밀면 5분 저장에서 보정이 쌓여 끝이 0.3초 늦어진다). 저장 끝부분은 디코딩 순서로 잘라 B-프레임이 참조하는 프레임이 빠지지 않게 한다. 통계는 저장 정보 `gopFix`
