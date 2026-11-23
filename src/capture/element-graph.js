const RESUME_WAIT_MS = 500;

/**
 * video마다 한 번만 만드는 Web Audio 연결 { ctx, src }.
 * createMediaElementSource는 요소마다 한 번만 부를 수 있고, 한 번 연결하면 그 요소의 소리는
 * 영원히 이 그래프를 거쳐서 나온다. 그래서 세션이 끝나도 src → destination 연결은 남겨 둔다.
 * (ElementAudioSource, RecorderAudioSource가 같이 쓴다)
 */
const graphs = new WeakMap();

export function existingGraph(video) {
  return graphs.get(video) ?? null;
}

/**
 * video의 Web Audio 그래프를 연다.
 * AudioContext가 돌지 않는 상태(자동 재생 정책으로 suspended)에서 요소를 연결하면 원래 소리가 끊기므로,
 * 컨텍스트가 실제로 돌 때만 연결하고 아니면 null을 돌려준다 (사용자가 페이지를 누른 뒤 다시 부른다).
 * @param {() => boolean} alive 기다리는 동안 호출한 쪽이 멈췄는지
 * @returns {Promise<{ ctx: AudioContext, src: MediaElementAudioSourceNode } | null>}
 */
export async function openGraph(video, alive) {
  let graph = graphs.get(video);
  if (!graph) {
    const ctx = new AudioContext();
    if (ctx.state !== 'running') {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, RESUME_WAIT_MS))]);
    }
    if (ctx.state !== 'running' || !alive()) {
      // 아직 연결하지 않았으므로 원래 소리는 그대로 나온다
      ctx.close().catch(() => {});
      return null;
    }
    const src = ctx.createMediaElementSource(video); // 페이지가 이미 연결한 요소면 InvalidStateError
    src.connect(ctx.destination); // 원래 소리는 그대로 들리게
    graph = { ctx, src };
    graphs.set(video, graph);
  }
  if (graph.ctx.state !== 'running') graph.ctx.resume().catch(() => {});
  return graph;
}

/** 사용자가 페이지를 누르거나 키를 누를 때까지 기다린다 (자동 재생 정책). 돌려받은 함수로 그만 기다린다 */
export function waitGesture(onGesture) {
  const handler = () => {
    cancel();
    onGesture();
  };
  const cancel = () => {
    for (const t of ['pointerdown', 'keydown']) window.removeEventListener(t, handler, true);
  };
  for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, handler, true);
  return cancel;
}
