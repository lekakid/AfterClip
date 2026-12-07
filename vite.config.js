import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json' with { type: 'json' };
import userscriptMeta from './userscript.meta.js';

// GitHub Actions 배포 빌드: release 파일을 업데이트 주소로 넣는다 (GITHUB_REPOSITORY = "소유자/저장소").
// 로컬 빌드·디버그 빌드에는 넣지 않는다 (로컬에서 설치한 빌드가 release로 덮어써지지 않게)
const ACTIONS_REPO = process.env.GITHUB_ACTIONS === 'true' ? (process.env.GITHUB_REPOSITORY ?? '') : '';
// develop pre-release 빌드(.github/workflows/prerelease.yml)는 태그 이름을 넘긴다
const PRERELEASE_TAG = ACTIONS_REPO ? (process.env.AFTERCLIP_PRERELEASE_TAG ?? '') : '';

// @version은 package.json 버전 그대로다. Tampermonkey는 버전이 올라가야 업데이트로 인식하므로, 배포하려면 package.json 버전을 올린다.
// develop pre-release는 뒤에 실행 번호를 붙여(1.5.0.12) develop 빌드끼리, 그리고 같은 버전의 정식 release보다 높게 둔다
const BUILD_VERSION = PRERELEASE_TAG ? `${pkg.version}.${process.env.GITHUB_RUN_NUMBER}` : pkg.version;

/**
 * 개발 서버 전용: 빌드한 유저스크립트(dist/*.user.js)를 손대지 않고 내준다.
 * Vite가 코드에서 요청한 .js에 소스맵을 덧붙이므로(Tampermonkey는 스크립트를 코드로 받아 감) 그 전에 가로챈다.
 * 시험용 Chrome 프로필에서 http://localhost:<시험 서버 포트>/dist/AfterClip.debug.user.js 를 열어 설치한다 (tools/browser/install-script.mjs).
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
 * 개발 서버 전용: `$`(GM API) 모듈을 브라우저가 오래 캐시하지 않게 한다.
 * 이 모듈에는 GM API를 넘겨받을 창 키(머리글 해시)가 박혀 있는데, Vite는 의존성 모듈을 `?v=` + immutable로 내보내므로
 * 머리글이 바뀌어 키가 바뀌어도 브라우저가 옛 키의 모듈을 계속 써서 GM_* 가 undefined가 된다.
 * no-cache로 바꾸면 매번 ETag로 확인해 내용이 바뀌었을 때만 새로 받는다.
 */
function noCacheMonkeyClient() {
  return {
    name: 'replay-no-cache-monkey-client',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.includes('vite-plugin-monkey')) {
          const setHeader = res.setHeader.bind(res);
          res.setHeader = (name, value) => setHeader(name, /^cache-control$/i.test(name) ? 'no-cache' : value);
        }
        next();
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
  // 정식 release는 최신 release(pre-release 제외)를, develop pre-release는 그 태그의 release를 업데이트 주소로 쓴다
  const repo = debug ? '' : ACTIONS_REPO;
  const releaseUrl = !repo
    ? ''
    : PRERELEASE_TAG
      ? `https://github.com/${repo}/releases/download/${PRERELEASE_TAG}`
      : `https://github.com/${repo}/releases/latest/download`;
  return {
    // 시험용 개발 서버(tools/dev-test.mjs)는 의존성 캐시를 따로 둔다 (사용자 서버 3100의 node_modules/.vite를 건드리지 않게)
    ...(process.env.AFTERCLIP_VITE_CACHE_DIR && { cacheDir: process.env.AFTERCLIP_VITE_CACHE_DIR }),
    server: {
      // 사용자가 띄우는 `pnpm dev`. 자동화 시험은 `pnpm dev:test`가 3101부터 빈 포트로 띄운다
      port: 3100,
    },
    build: {
      target: ['chrome117', 'firefox130'],
      // 배포·디버그 빌드 파일이 서로 지우지 않게 한다
      emptyOutDir: false,
      // 배포 빌드만 줄인다 (vite-plugin-monkey 기본은 minify 끔). 디버그 빌드는 콘솔·오류 위치를 읽기 쉽게 그대로 둔다
      minify: !debug,
    },
    define: {
      __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
      __DEBUG_BUILD__: JSON.stringify(debug),
    },
    plugins: [
      noCacheMonkeyClient(),
      clipStore(),
      distUserScripts(),
      licenseFile(),
      monkey({
        entry: 'src/main.js',
        // 개발 서버가 뜨면 설치 주소를 기본 브라우저로 연다. Claude 미리보기(launch.json)는 --no-open을 넘겨 끈다.
        // prefix: false → 개발 서버 설치본도 이름이 같아 설치한 빌드를 덮어쓴다 (둘이 함께 돌며 두 번 녹화하지 않게)
        server: { open: !process.argv.includes('--no-open'), prefix: false },
        userscript: {
          // 개발 서버는 머리글 버전을 고정한다. vite-plugin-monkey가 머리글 해시로 GM API를 넘기는 창 키를 만들므로,
          // 서버를 켤 때마다 버전(시각)이 바뀌면 설치해 둔 개발 서버 스크립트와 키가 어긋나 GM_* 가 undefined가 된다
          ...userscriptMeta({
            version: command === 'serve' ? `${pkg.version}.0` : BUILD_VERSION,
            debug,
            prerelease: Boolean(PRERELEASE_TAG),
          }),
          ...(releaseUrl && {
            // 업데이트 확인은 머리말만 담은 .meta.js로 가볍게 하고, 새 버전이면 .user.js를 받는다
            updateURL: `${releaseUrl}/AfterClip.meta.js`,
            downloadURL: `${releaseUrl}/AfterClip.user.js`,
          }),
        },
        build: {
          fileName: debug ? 'AfterClip.debug.user.js' : 'AfterClip.user.js',
          // release에 함께 올릴 머리말 파일 AfterClip.meta.js
          metaFileName: Boolean(releaseUrl),
        },
      }),
    ],
  };
});
