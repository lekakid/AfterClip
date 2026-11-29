/** 영상·소리 인코더가 함께 쓰는 WebCodecs 도움 함수 */

/** 이 설정으로 인코더를 만들 수 있는지 (확인하다 예외가 나면 지원하지 않는 것으로 본다) */
export async function isConfigSupported(Encoder, config) {
  try {
    return (await Encoder.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

/**
 * Chrome은 한동안 입력이 없는 코덱을 회수한다 (탭이 백그라운드일 때, 하드웨어 코덱은 자원이 부족할 때도).
 * 이때 error 콜백으로 QuotaExceededError("Codec reclaimed due to inactivity")가 오고 코덱은 닫힌다.
 * 녹화 시계는 일시정지·탭 숨김 중에 멈추므로 오래 멈춰 두면 생긴다. 고장이 아니므로 다음 입력 때 새로 만든다.
 * 회수와 다음 입력 사이에 시간 차가 커서, 새로 만들 때 onRevive로 알려 이전 녹화를 버리게 한다.
 */
export const isReclaimError = (e) => e?.name === 'QuotaExceededError' || /reclaimed/i.test(e?.message ?? '');
