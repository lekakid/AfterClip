/**
 * 단축키는 'Ctrl+Alt+Shift+Meta+코드' 형식의 문자열로 다룬다 (예: 'Ctrl+KeyS').
 * 키 이름(e.key) 대신 물리 키 코드(e.code)를 써서 한글 입력 상태나 자판 배열과 상관없이 같은 키로 동작한다.
 */
const MODS = [
  ['Ctrl', 'ctrlKey'],
  ['Alt', 'altKey'],
  ['Shift', 'shiftKey'],
  ['Meta', 'metaKey'],
];
const MOD_CODES = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/;

/** 키 입력을 단축키 문자열로. 수정 키만 눌렸으면 null */
export function hotkeyFromEvent(e) {
  if (!e.code || MOD_CODES.test(e.code)) return null;
  return [...MODS.filter(([, p]) => e[p]).map(([n]) => n), e.code].join('+');
}

/** 화면에 보여 줄 이름 (예: 'Ctrl+S') */
export function hotkeyLabel(hotkey) {
  if (!hotkey) return '';
  return hotkey
    .split('+')
    .map((p) => p.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '방향키 '))
    .join('+');
}

/** 글자를 입력하는 곳이면 단축키를 가로채지 않는다 */
function isEditable(el) {
  if (!(el instanceof Element)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].includes(el.type);
  return false;
}

/** 페이지에 선택한 글자가 있는지 (있으면 Ctrl+C는 원래대로 복사하게 둔다) */
export function hasTextSelection() {
  const sel = document.getSelection();
  return !!sel && !sel.isCollapsed && sel.toString().trim() !== '';
}

/**
 * 페이지 전체에 단축키를 건다. 페이지의 단축키 처리(YouTube 등)보다 먼저 받도록 window 캡처 단계에서 듣고,
 * 맞으면 페이지로 전달하지 않는다.
 * onFire는 keydown 처리 안에서 바로 부른다 (클립보드 쓰기처럼 사용자 동작 직후여야 하는 일).
 * @param {() => string} getHotkey 지금 설정된 단축키 (빈 문자열이면 끔)
 * @param {() => void} onFire
 * @param {{ passIf?: () => boolean, onRelease?: () => void }} [opts] passIf: true면 가로채지 않고 브라우저 동작 그대로 (예: 글자를 선택한 채 Ctrl+C)
 *   onRelease: onFire 뒤 그 키(수정 키가 아닌 키)를 떼면 부른다. 창이 초점을 잃거나 숨겨져도 뗀 것으로 본다 (길게 누르기)
 * @returns {() => void} 해제 함수
 */
export function bindHotkey(getHotkey, onFire, { passIf, onRelease } = {}) {
  let held = null; // onFire 뒤 누르고 있는 키 코드
  const release = () => {
    if (held == null) return;
    held = null;
    onRelease();
  };
  const onUp = (e) => {
    if (e.code === held) release();
  };
  const onKey = (e) => {
    const hotkey = getHotkey();
    if (!hotkey || e.isComposing) return;
    if (hotkeyFromEvent(e) !== hotkey) return;
    // Shadow DOM 안의 입력란도 찾도록 실제 대상(composedPath의 첫 요소)을 본다
    if (isEditable(e.composedPath()[0])) return;
    if (passIf?.()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (onRelease) held = e.code;
    onFire();
  };
  const onHide = () => document.hidden && release();
  window.addEventListener('keydown', onKey, true);
  if (onRelease) {
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', onHide);
  }
  return () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onUp, true);
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', onHide);
  };
}
