// 시험 도구 환경 변수를 tools/.env 파일에서 읽어 process.env에 넣는다 (외부 의존성 없이 node:util의 parseEnv).
// 시험 도구의 진입 모듈(dev-test.mjs, browser/root.mjs)이 맨 먼저 불러온다. 항목은 tools/.env.example 참고.
//
// 읽는 순서 (이미 정해진 값은 덮어쓰지 않으므로 앞이 이긴다)
//   1. 명령줄·셸의 환경 변수
//   2. 이 작업 폴더의 tools/.env
//   3. 메인 작업 폴더의 tools/.env (워크트리에서 돌 때. 워크트리마다 .env를 따로 두지 않아도 되게)
//      단 AFTERCLIP_DEV_PORT는 작업 폴더마다 달라야 하므로 메인 작업 폴더에서는 가져오지 않는다
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const SELF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PER_FOLDER = new Set(['AFTERCLIP_DEV_PORT']);

/** 메인 작업 폴더 (git 공용 디렉터리의 부모). 워크트리가 아니거나 git이 없으면 null */
function mainFolder() {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: SELF, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const main = path.dirname(common);
    return path.resolve(main).toLowerCase() === SELF.toLowerCase() ? null : main;
  } catch {
    return null;
  }
}

/** 읽은 tools/.env 파일 경로 (setup.mjs가 보여 준다) */
export const ENV_FILES = [];

function load(dir, skip) {
  const file = path.join(dir, 'tools', '.env');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const [k, v] of Object.entries(parseEnv(text))) {
    if (process.env[k] === undefined && !skip?.has(k)) process.env[k] = v;
  }
  ENV_FILES.push(file);
}

load(SELF);
const main = mainFolder();
if (main) load(main, PER_FOLDER);
