// 시험 브라우저 프로필 폴더. 용량이 커서 저장소 밖 <홈>/.browser-test-profiles/afterclip 에 둔다 (AFTERCLIP_PROFILES 환경 변수로 바꿀 수 있다)
// profiles.mjs와 lock.mjs가 함께 쓴다 (lock.mjs는 dev-test.mjs·turn-end.mjs가 불러 순환 import를 피하려고 따로 둠)
import '../env.mjs'; // .env를 먼저 읽는다
import os from 'node:os';
import path from 'node:path';

export const ROOT = process.env.AFTERCLIP_PROFILES ?? path.join(os.homedir(), '.browser-test-profiles', 'afterclip');
