import { GM_registerMenuCommand, GM_setClipboard } from '$';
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
      // 진단 로그는 MP4를 다시 읽어 분석한 뒤 완성된다. 복사 버튼은 그때까지 기다렸다가 복사한다.
      const logReady = inspectMp4(buffer)
        .catch((e) => ({ error: `${e.name}: ${e.message}` }))
        .then((mp4) => {
          const log = JSON.stringify({ version: VERSION, info, snapshot, mp4 }, null, 2);
          console.log(TAG, '저장 (진단용 전체 결과)', log);
          return log;
        });
      toast(
        `저장: ${info.durationSec}초, ${info.mp4MB}MB${info.audioNote ? `\n⚠ ${info.audioNote}` : ''}\n진단 로그를 클립보드에 복사할까요?`,
        {
          error: !!info.audioNote,
          duration: 20000,
          actions: [
            {
              label: '로그 복사',
              onClick: async () => {
                GM_setClipboard(await logReady, 'text');
                toast('진단 로그를 클립보드에 복사함');
              },
            },
            { label: '닫기', secondary: true, onClick: () => {} },
          ],
        },
      );
      await logReady;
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
