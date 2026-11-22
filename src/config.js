import { GM_getValue, GM_setValue } from '$';

import { DEFAULTS } from './defaults.js';

export { DEFAULTS, SHORT_SIDES, autoBitrate } from './defaults.js';

export function loadConfig() {
  return { ...DEFAULTS, ...GM_getValue('config', {}) };
}

/**
 * 기본값과 다른 항목만 저장한다. 그래야 다음 버전에서 기본값을 바꾸면 손대지 않은 항목은 새 기본값을 따른다.
 * @returns 저장 후 전체 설정
 */
export function saveConfig(next) {
  const diff = {};
  for (const [k, v] of Object.entries(next)) if (k in DEFAULTS && v !== DEFAULTS[k]) diff[k] = v;
  GM_setValue('config', diff);
  return { ...DEFAULTS, ...diff };
}
