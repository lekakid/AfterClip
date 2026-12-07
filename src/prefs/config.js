import { GM_getValue, GM_setValue } from '$';

import { DEFAULTS, migrateConfig, normalizeConfig } from './defaults.js';

export { DEFAULTS, SHORT_SIDES, autoBitrate, migrateConfig, normalizeConfig } from './defaults.js';

export function loadConfig() {
  // 예전 버전에서 저장한 값(1440p, 10분, 저장 단축키 동작 등)은 지금 설정으로 맞춘다. 저장소는 다음에 설정을 저장할 때 고쳐진다
  return normalizeConfig({ ...DEFAULTS, ...migrateConfig(GM_getValue('config', {})) });
}

/**
 * 기본값과 다른 항목만 저장한다. 그래야 다음 버전에서 기본값을 바꾸면 손대지 않은 항목은 새 기본값을 따른다.
 * @returns 저장 후 전체 설정
 */
export function saveConfig(next) {
  const diff = {};
  const cfg = normalizeConfig({ ...DEFAULTS, ...next });
  for (const [k, v] of Object.entries(cfg)) if (k in DEFAULTS && v !== DEFAULTS[k]) diff[k] = v;
  GM_setValue('config', diff);
  return { ...DEFAULTS, ...diff };
}
