import { downloadBuffer, makeFileName } from './exporter.js';
import { inspectMp4 } from './diagnose.js';
import { Overlay } from './ui/overlay.js';
import { bindHotkey } from './ui/hotkey.js';
import { openSettings } from './ui/settings.js';
import { toast } from './ui/toast.js';

const TAG = '[ReplayRecorder]';

/**
 * 사용자 기능(저장, 단축키, 영상 위 버튼, 설정 창)을 녹화 관리자에 잇는다.
 * GM API는 여기서 쓰지 않고 넘겨받는다 (시험 페이지에서도 그대로 쓰기 위해).
 *
 * @param {{ manager: import('./manager.js').ReplayManager, version: string,
 *           loadConfig: () => object, saveConfig: (next: object) => object,
 *           copyText: (text: string) => void, download?: (buffer: ArrayBuffer, name: string) => void,
 *           onConfigApplied?: (cfg: object) => void, onSaved?: (result: object) => void }} deps
 */
export function createApp({ manager, version, loadConfig, saveConfig, copyText, download = downloadBuffer, onConfigApplied, onSaved }) {
  let config = loadConfig();
  let saving = false;

  const overlay = new Overlay({
    getVideo: () => manager.target,
    getBrief: () => manager.brief(),
    getConfig: () => config,
    onSave: () => save(),
    onSettings: () => showSettings(),
  });
  overlay.setEnabled(config.showOverlay);
  bindHotkey(() => config.hotkey, () => save());

  async function save() {
    if (saving) return;
    saving = true;
    overlay.setSaving(true);
    try {
      const result = await manager.exportMp4();
      const { buffer, info, snapshot } = result;
      download(buffer, makeFileName('mp4'));
      // 진단 로그는 MP4를 다시 읽어 분석한 뒤 완성된다. 복사 버튼은 그때까지 기다렸다가 복사한다.
      const logReady = inspectMp4(buffer)
        .catch((e) => ({ error: `${e.name}: ${e.message}` }))
        .then((mp4) => {
          const log = JSON.stringify({ version, info, snapshot, mp4 }, null, 2);
          console.log(TAG, '저장 (진단용 전체 결과)', log);
          onSaved?.({ ...result, mp4 });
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
                copyText(await logReady);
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
      overlay.setSaving(false);
    }
  }

  /** 새 설정을 녹화·화면에 반영한다 (다른 탭에서 바꾼 설정도 이걸로 받는다) */
  function applyConfig(next) {
    const prev = config;
    config = next;
    overlay.setEnabled(next.showOverlay);
    const restarted = manager.applyConfig(prev, next);
    onConfigApplied?.(next);
    return restarted;
  }

  function showSettings() {
    openSettings({
      config,
      onSave: (next) => {
        const saved = saveConfig(next);
        const restarted = applyConfig(saved);
        console.log(TAG, '설정 저장', saved);
        toast(restarted ? '설정을 저장함. 녹화를 다시 시작함' : '설정을 저장함');
      },
    });
  }

  return {
    save,
    showSettings,
    applyConfig,
    get config() {
      return config;
    },
  };
}
