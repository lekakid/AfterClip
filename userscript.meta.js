/**
 * 유저스크립트 메타데이터 (==UserScript== 머리글). vite.config.js가 vite-plugin-monkey에 넘긴다.
 * 버전은 빌드마다 바뀌고 설명은 빌드 종류에 따라 달라 함수로 둔다.
 * @param {{ version: string, debug: boolean, prerelease?: boolean }} build
 */
export default function userscriptMeta({ version, debug, prerelease = false }) {
  return {
    // 이름·namespace는 두 빌드가 같다: 설치하면 서로 덮어써 함께 돌지 않는다
    name: 'AfterClip',
    namespace: 'LeKAKiD',
    author: 'LeKAKiD',
    version,
    description: `페이지의 video를 항상 버퍼에 녹화해 두고 요청 시 MP4로 저장${debug ? ' (디버그 빌드)' : prerelease ? ' (develop 빌드)' : ''}`,
    // 모든 페이지에서 돈다. 기능을 켤 사이트는 src/sites.js에서 고른다 (그 밖의 최상위는 iframe 연결만)
    match: ['*://*/*'],
    'run-at': 'document-idle',
    // GM_xmlhttpRequest: 다른 탭이 만든 스크린샷 blob URL을 읽는다 (Chrome만, src/tabs.js)
    grant: ['GM_getValue', 'GM_setValue', 'GM_addValueChangeListener', 'GM_setClipboard', 'GM_xmlhttpRequest'],
  };
}
