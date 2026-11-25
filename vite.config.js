import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json' with { type: 'json' };

// 빌드마다 버전이 올라가야 Tampermonkey가 새 파일을 업데이트로 인식한다.
// 예) 0.1.0.202611221930 (package.json 버전 + 빌드 시각)
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const BUILD_VERSION = `${pkg.version}.${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;

/**
 * 개발 서버 전용: 빌드한 유저스크립트(dist/*.user.js)를 손대지 않고 내준다.
 * Vite가 코드에서 요청한 .js에 소스맵을 덧붙이므로(Tampermonkey는 스크립트를 코드로 받아 감) 그 전에 가로챈다.
 * 시험용 Chrome 프로필에서 http://localhost:3100/dist/ReplayRecorder.debug.user.js 를 열어 설치한다.
 */
function distUserScripts() {
  return {
    name: 'replay-dist-userscripts',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/dist', (req, res, next) => {
        const name = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\//, '');
        if (!/^[\w.-]+\.user\.js$/.test(name)) return next();
        const file = path.join(server.config.root, 'dist', name);
        if (!fs.existsSync(file)) return next();
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(fs.readFileSync(file));
      });
    },
  };
}

/**
 * 개발 서버 전용: 시험 영상을 PUT으로 받아 두었다가 GET으로 돌려준다 (test/replay.html?cross=1).
 * 다른 출처(localhost ↔ 127.0.0.1)에서 불러와 교차 출처 영상을 만들기 위해 쓴다.
 */
function clipStore() {
  let clip = null;
  return {
    name: 'replay-test-clip',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__clip', (req, res) => {
        if (req.method === 'PUT') {
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            clip = Buffer.concat(chunks);
            res.end('ok');
          });
          return;
        }
        if (!clip) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
        if (m) {
          const start = Number(m[1] || 0);
          const end = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1;
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${clip.length}`);
          return res.end(clip.subarray(start, end + 1));
        }
        res.end(clip);
      });
    },
  };
}

/** 빌드 전용: 유저스크립트와 함께 LICENSE를 dist/에 내보낸다. */
function licenseFile() {
  return {
    name: 'replay-license',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'LICENSE', source: fs.readFileSync('LICENSE', 'utf8') });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // 디버그 빌드: 개발 서버(시험 페이지)와 `vite build --mode debug`. 배포 빌드에서는 __DEBUG_BUILD__ 분기 코드가 빠진다
  const debug = command === 'serve' || mode === 'debug';
  return {
    server: {
      port: 3100,
    },
    build: {
      target: ['chrome117', 'firefox130'],
      // 배포·디버그 빌드 파일이 서로 지우지 않게 한다
      emptyOutDir: false,
    },
    define: {
      __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
      __DEBUG_BUILD__: JSON.stringify(debug),
    },
    plugins: [
      clipStore(),
      distUserScripts(),
      licenseFile(),
      monkey({
        entry: 'src/main.js',
        // 개발 서버가 뜨면 설치 주소를 기본 브라우저로 연다. Claude 미리보기(launch.json)는 --no-open을 넘겨 끈다.
        server: { open: !process.argv.includes('--no-open') },
        userscript: {
          // 이름·namespace는 두 빌드가 같다: 설치하면 서로 덮어써 함께 돌지 않는다
          name: 'ReplayRecorder',
          namespace: 'LeKAKiD',
          version: BUILD_VERSION,
          description: `페이지의 video를 항상 버퍼에 녹화해 두고 요청 시 MP4로 저장${debug ? ' (디버그 빌드)' : ''}`,
          // 모든 페이지에서 돈다. 기능을 켤 사이트는 src/sites.js에서 고른다 (그 밖의 최상위는 iframe 연결만)
          match: ['*://*/*'],
          'run-at': 'document-idle',
          grant: ['GM_getValue', 'GM_setValue', 'GM_addValueChangeListener', 'GM_setClipboard'],
        },
        build: {
          fileName: debug ? 'ReplayRecorder.debug.user.js' : 'ReplayRecorder.user.js',
        },
      }),
    ],
  };
});
