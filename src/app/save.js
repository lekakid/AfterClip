import { makeFileName } from '../output/download.js';
import { inspectMp4 } from '../output/diagnose.js';
import { currentEditor, isEditorOpen, openEditor } from '../ui/editor/editor.js';
import { canHoldLayer, fullscreenTarget } from '../ui/layer.js';
import { toast } from '../ui/toast.js';

const TAG = '[AfterClip]';
const clipSummary = (clip) => ({ durationSec: +clip.duration.toFixed(2), packets: clip.video.length, keys: clip.video.filter((p) => p.type === 'key').length });
/** 저장 결과를 짧게 알린다. 소리가 없거나 부족하면 오류 모양으로 더 오래 */
const summaryToast = (info, summary) => toast(summary, { error: !!info.audioNote, duration: info.audioNote ? 8000 : undefined });

/**
 * 저장 흐름: 바로 저장, 편집 창(이 프레임·최상위에 띄우기, iframe이 보낸 사본), 저장 알림과 디버그 보고.
 * delegate·remoteEditor·onSaved는 createApp(app.js)의 같은 이름 인자다.
 * @param {object} ctx
 * @param {import('../record/manager.js').ReplayManager} ctx.manager
 * @param {string} ctx.version 스크립트 버전 (저장·진단 로그에 붙임)
 * @param {() => object} ctx.getConfig 지금 설정 (debug, recordFileName)
 * @param {import('../ui/overlay.js').Overlay} ctx.overlay 저장 중 표시
 * @param {(data: Blob, name: string) => void} ctx.download MP4 파일 내려받기
 * @param {(text: string) => void} ctx.copyText 진단 로그 복사
 * @param {(result: object) => void} [ctx.onSaved]
 * @param {(kind: 'save') => boolean} [ctx.delegate]
 * @param {(clip: object, onSaved: (saved: object) => void) => Promise<boolean>} [ctx.remoteEditor]
 */
export function createSaver({ manager, version, getConfig, overlay, download, copyText, onSaved, delegate, remoteEditor }) {
  let saving = false;

  /**
   * 녹화를 저장한다: 바로 저장(최근 저장 길이만큼)하거나 편집 창을 열어 고른 구간을 저장한다.
   * @param {object} [opts]
   * @param {string} [opts.title] 이 문서 제목이 비었을 때 파일 이름에 쓸 제목 (iframe은 최상위 페이지 제목을 받는다).
   *   파일 이름의 제목은 영상이 있는 문서(이 프레임)의 제목이다
   * @param {boolean} [opts.edit=false] 편집 창을 열지 (저장 버튼 오른쪽 클릭·편집 창 단축키)
   */
  async function save({ title, edit = false } = {}) {
    if (isEditorOpen()) return currentEditor().focus();
    if (saving) return;
    if (!manager.canSave && delegate?.('save')) return; // 녹화 중인 iframe이 없으면 아래에서 이유를 알린다
    saving = true;
    overlay.setSaving(true, edit ? '준비 중…' : undefined);
    try {
      if (edit) {
        await openClipEditor(title);
        return;
      }
      await finishSave(await manager.exportMp4(), title);
    } catch (e) {
      console.error(TAG, '저장 실패', e);
      toast(`저장 실패: ${e.message}`, { error: true });
    } finally {
      saving = false;
      overlay.setSaving(false);
    }
  }

  /**
   * 녹화 전체를 잡아 편집 창을 연다 (녹화는 계속된다). iframe이면 최상위에 사본을 보내 띄우고, 구간 저장도
   * 최상위가 한다. 최상위가 맡지 못하면(연결 안 됨, iframe이 전체 화면) 이 프레임에 띄우고 이 프레임이 저장한다.
   */
  async function openClipEditor(title) {
    const clip = await manager.captureClip();
    // iframe: 최상위에 띄운다 (frames.js). 이 iframe 안이 전체 화면이면 최상위 창은 보이지 않으므로 여기에 띄운다.
    // 최상위가 맡으면 clip을 놓는다: 저장 알림 함수(savedByTop)는 clip을 참조하지 않으므로 잡아 둔 패킷이 풀린다
    if (remoteEditor && !fullscreenTarget()) {
      const summary = clipSummary(clip);
      if (await remoteEditor(clip, savedByTop(clip.markSaved))) {
        console.log(TAG, '편집 창을 최상위에 띄움', summary);
        return;
      }
    }
    showEditor(clip, async (from, to, opts) => finishSave(await clip.export(from, to, opts), title));
  }

  /**
   * (iframe) 최상위 편집 창이 저장했을 때 부를 함수. openClipEditor 밖에서 만들어 clip을 붙잡지 않게 한다.
   * @param {(() => void) | undefined} markSaved 남겨 둔 버퍼를 비운다 (manager.captureClip)
   */
  function savedByTop(markSaved) {
    return ({ info, snapshot, mp4 }) => {
      markSaved?.();
      console.log(TAG, '저장 (최상위 편집 창)', { version, ...info });
      if (__DEBUG_BUILD__) onSaved?.({ info, snapshot, mp4 });
    };
  }

  /**
   * 편집 창을 이 프레임에 띄운다. 전체 화면 요소가 <video> 자체처럼 안에 창을 넣을 수 없으면 전체 화면을 빠져나온 뒤 연다.
   * @param {object} clip
   * @param {(from: number, to: number, opts: { dropAudio: boolean }) => Promise<void>} saveRange 실패하면 던진다 (알림은 여기서)
   * @param {() => void} [onClose]
   */
  async function showEditor(clip, saveRange, onClose) {
    const fs = fullscreenTarget();
    if (fs && !canHoldLayer(fs)) await document.exitFullscreen().catch(() => {});
    console.log(TAG, '편집 창', clipSummary(clip));
    openEditor({
      clip,
      onSave: async (from, to, opts) => {
        try {
          await saveRange(from, to, opts);
          return true;
        } catch (e) {
          console.error(TAG, '구간 저장 실패', e);
          toast(`저장 실패: ${e.message}`, { error: true });
          return false;
        }
      },
      onClose,
    });
  }

  /**
   * (최상위) iframe이 편집 창을 띄워 달라고 할 때 띄울 수 있는지 (frames.js canEdit).
   * iframe이 전체 화면이면 최상위 창은 보이지 않거나 눌리지 않으므로 iframe이 스스로 띄운다.
   */
  function frameEditorAnswer() {
    if (isEditorOpen()) {
      currentEditor().focus();
      return 'busy';
    }
    return fullscreenTarget() instanceof HTMLIFrameElement ? 'local' : 'ok';
  }

  /**
   * (최상위) iframe이 보낸 녹화 사본으로 편집 창을 띄운다. 구간 저장도 그 사본으로 여기서 한다
   * (clip.export가 묶음). 저장하면 iframe에 알린다 (clip.saved).
   * 파일 이름의 사이트는 영상이 있는 iframe의 호스트(clip.host)로 정한다.
   */
  function openFrameEditor(clip) {
    if (isEditorOpen()) {
      clip.release();
      currentEditor().focus();
      return;
    }
    showEditor(clip, async (from, to, opts) => {
      const result = await clip.export(from, to, opts);
      download(result.blob, recordName(result, { host: clip.host, title: clip.title })); // iframe 문서 제목 (비었으면 이 문서 제목)
      // 디버그 빌드는 iframe(시험 페이지의 __result)에 MP4 분석도 넘긴다
      const mp4 = await reportSave(result, { inspect: __DEBUG_BUILD__ });
      clip.saved({ info: result.info, snapshot: result.snapshot, mp4 });
    }, () => clip.release());
  }

  /** 녹화 파일 이름. ctx: title(비었으면 이 문서 제목), host(없으면 이 프레임) */
  const recordName = (result, ctx = {}) => makeFileName('mp4', getConfig().recordFileName, { ...ctx, durationSec: result.info.durationSec });

  /** 묶은 MP4를 내려받고 결과를 알린다 */
  async function finishSave(result, fallbackTitle) {
    download(result.blob, recordName(result, { title: document.title || fallbackTitle }));
    await reportSave(result);
  }

  /**
   * 저장 결과를 알린다. 디버그 빌드에서 MP4를 다시 읽어 분석했으면 그 결과를 돌려준다.
   * @param {object} [opts]
   * @param {boolean} [opts.inspect=false] 디버그 모드가 아니어도 분석한다 (디버그 빌드에서만)
   */
  async function reportSave(result, { inspect = false } = {}) {
    const { info } = result;
    const summary = `저장: ${info.durationSec}초, ${info.mp4MB}MB${info.audioDropped ? ' (소리 뺌)' : ''}${info.audioNote ? `\n⚠️ ${info.audioNote}` : ''}`;
    // 디버그 모드(디버그 빌드에만 있음)가 아니면 MP4를 다시 읽지 않고 짧게 알린다.
    // onSaved가 있는 시험 페이지(개발 서버 = 디버그 빌드)는 분석 결과가 필요하다
    if (__DEBUG_BUILD__ && (getConfig().debug || onSaved || inspect)) return debugReport(result, summary);
    console.log(TAG, '저장', { version, ...info });
    summaryToast(info, summary);
    return undefined;
  }

  /**
   * (디버그 빌드) 저장한 MP4를 다시 읽어 분석하고 진단 로그를 남긴다. 디버그 모드면 로그 복사 알림을 띄운다.
   * 배포 빌드에서는 부르는 곳이 빠지므로 diagnose.js(Mediabunny 읽기 기능)도 함께 빠진다.
   */
  async function debugReport(result, summary) {
    const { blob, info, snapshot } = result;
    // 진단 로그는 MP4를 다시 읽어 분석한 뒤 완성된다. 복사 버튼은 그때까지 기다렸다가 복사한다.
    let analysis;
    const logReady = inspectMp4(blob)
      .catch((e) => ({ error: `${e.name}: ${e.message}` }))
      .then((mp4) => {
        analysis = mp4;
        const log = JSON.stringify({ version, info, snapshot, mp4 }, null, 2);
        console.log(TAG, '저장 (진단용 전체 결과)', log);
        onSaved?.({ ...result, mp4 });
        return log;
      });
    if (!getConfig().debug) {
      summaryToast(info, summary);
      await logReady;
      return analysis;
    }
    toast(
      `${summary}\n진단 로그를 클립보드에 복사할까요?`,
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
    return analysis;
  }

  return {
    save,
    frameEditorAnswer,
    openFrameEditor,
    /** 저장(MP4 묶기·편집 창 준비) 중인지 */
    get saving() {
      return saving;
    },
  };
}
