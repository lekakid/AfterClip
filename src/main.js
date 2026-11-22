import { GM_registerMenuCommand } from '$';
import { loadConfig } from './config.js';
import { downloadBuffer, makeFileName } from './exporter.js';
import { inspectMp4 } from './diagnose.js';
import { ReplayManager } from './manager.js';
import { runProbe } from './probe.js';
import { toast } from './ui/toast.js';

const TAG = '[ReplayRecorder]';
// 빌드 시각이 붙은 버전 (vite.config.js에서 주입). 로그로 어느 빌드가 돌고 있는지 확인한다.
const VERSION = typeof __BUILD_VERSION__ !== 'undefined' ? __BUILD_VERSION__ : 'dev';

// 지금은 최상위 프레임만 처리한다. (iframe 속 video는 6단계에서)
if (window.top === window.self) {
  console.log(TAG, `버전 ${VERSION}`);
  const manager = new ReplayManager();
  manager.init();

  let saving = false;
  GM_registerMenuCommand(`최근 ${loadConfig().bufferSeconds}초 저장`, async () => {
    if (saving) return;
    saving = true;
    try {
      const { buffer, info, snapshot } = await manager.exportMp4();
      downloadBuffer(buffer, makeFileName('mp4'));
      toast(
        `저장: ${info.durationSec}초, ${info.mp4MB}MB${info.audioNote ? `\n⚠ ${info.audioNote}` : ''}`,
        { error: !!info.audioNote, duration: info.audioNote ? 8000 : 4000 },
      );
      const mp4 = await inspectMp4(buffer).catch((e) => ({ error: `${e.name}: ${e.message}` }));
      console.log(TAG, '저장 (진단용 전체 결과)', JSON.stringify({ version: VERSION, info, snapshot, mp4 }, null, 2));
    } catch (e) {
      console.error(TAG, '저장 실패', e);
      toast(`저장 실패: ${e.message}`, { error: true });
    } finally {
      saving = false;
    }
  });

  GM_registerMenuCommand('녹화 상태 보기', () => {
    const s = { version: VERSION, ...manager.status() };
    console.log(TAG, '상태', s);
    toast(
      Object.entries(s)
        .map(([k, v]) => `${k}: ${typeof v === 'object' && v ? JSON.stringify(v) : v}`)
        .join('\n'),
      { duration: 8000 },
    );
  });

  GM_registerMenuCommand('환경 점검 (WebCodecs/MP4)', () => {
    runProbe().catch((e) => console.error(TAG, '점검 실패', e));
  });
}
