import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json' with { type: 'json' };

// 빌드마다 버전이 올라가야 Tampermonkey가 새 파일을 업데이트로 인식한다.
// 예) 0.1.0.202611221930 (package.json 버전 + 빌드 시각)
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const BUILD_VERSION = `${pkg.version}.${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;

export default defineConfig({
  server: {
    port: 3100,
  },
  build: {
    target: ['chrome117', 'firefox130'],
  },
  define: {
    __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
  },
  plugins: [
    monkey({
      entry: 'src/main.js',
      userscript: {
        name: 'ReplayRecorder',
        namespace: 'replayrecorder',
        version: BUILD_VERSION,
        description: '페이지의 video를 항상 버퍼에 녹화해 두고 요청 시 MP4로 저장',
        match: ['*://*/*'],
        'run-at': 'document-idle',
        grant: ['GM_getValue', 'GM_setValue', 'GM_addValueChangeListener', 'GM_registerMenuCommand', 'GM_unregisterMenuCommand', 'GM_download', 'GM_setClipboard'],
      },
      build: {
        fileName: 'ReplayRecorder.user.js',
      },
    }),
  ],
});
