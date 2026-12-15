import { createLayer, el } from './layer.js';
import { hotkeyLabel } from './hotkey.js';
import { visibleRect, coveredAt } from './pointer.js';
import { isPreviewVideo } from '../record/detector.js';
import { BURST_HOLD_MS, BURST_MAX_MS } from '../app/burst.js';
import CSS from './overlay.css?inline';
import NOTICE_CSS from './overlay-notice.css?inline';

/**
 * 마우스가 올라가 있는 영상의 오른쪽 위에 녹화 상태와 버튼(녹화 시작/중단, 녹화 저장, 스크린샷, 설정)을 띄운다.
 * - 마우스가 영상 밖으로 나가면 바로 사라진다. 영상 위에서 움직임이 멈춰도 HIDE_MS 뒤 사라진다 (저장 중에는 계속 보임).
 * - 영상이 여럿이면 마우스 아래의 영상에만 뜬다. 녹화 대상이 아닌 영상에서는 스크린샷만 된다.
 * - 숨김 설정(revealOnly)이면 평소에는 뜨지 않고, REVEAL_KEY를 누른 채 영상 위에 마우스를 올리거나 영상 위에서 누르면 뜬다.
 *   한 번 뜨면 키를 놓아도 평소처럼 마우스가 영상 위에 있는 동안 보인다 (키를 누른 채 클릭하지 않아도 되게).
 *   Tampermonkey 메뉴가 없는 환경(AdGuard 등)에서도 설정 창을 다시 열 수 있게 숨김을 완전히 끄지 않는다.
 * - 왼쪽 끝의 손잡이를 끌어 영상 안에서 위치를 옮길 수 있다 (사이트별로 저장, 손잡이를 두 번 누르면 기본 위치).
 *   손잡이 숨김 설정(gripHidden)이면 REVEAL_KEY를 누른 동안만 손잡이가 보인다 (끄는 중에는 키를 놓아도 보임).
 *   위치는 영상 안 여백을 뺀 남는 공간에서의 비율 { x, y } (0~1)로 다뤄 영상 크기가 바뀌어도 같은 자리에 온다.
 * - 세로 영상(영상 요소가 가로보다 세로가 김, 쇼츠 등)에서는 버튼을 세로 한 줄로 쌓고 상태 글자를 짧게 쓴다.
 *   위치는 가로·세로를 따로 기억한다.
 *
 * 영상 위의 플레이어 컨트롤 등이 포인터 이벤트를 먼저 받으므로, 대상 요소 대신 좌표로 영상 위인지 판단한다.
 * 영상은 화면에 보이는 부분만 보고(visibleRect), 버튼 줄·알림도 그 안에 놓는다.
 * 보이는 동안에만 UPDATE_MS마다 위치와 상태를 고친다 (안 보일 때는 pointermove 말고는 아무 일도 하지 않음).
 */
const HIDE_MS = 2500;
const UPDATE_MS = 250;
const MOVE_CHECK_MS = 50; // pointermove마다 영상 위치를 재지 않도록. 마지막 움직임은 이 간격 뒤 한 번 더 확인한다
const MARGIN = 10; // 영상 가장자리와의 여백
const FLASH_MS = 1200; // 스크린샷 결과(체크·X)를 버튼에 보여 주는 시간
const NOTICE_MS = 1600; // 영상 구석 알림을 보여 주는 시간
const NOTICE_GAP = 6; // 영상 구석 알림과 버튼 줄 자리 사이
const SHOT_FORMAT_LABELS = { png: 'PNG', jpg: 'JPG', webp: 'WebP' }; // 스크린샷 버튼 안내에 쓰는 파일 유형 이름
// 버튼 줄을 아직 그린 적 없을 때 자리 계산에 쓰는 크기 (가로 줄, 세로 줄)
const BAR_SIZE = { w: 190, h: 32 };
const BAR_SIZE_V = { w: 34, h: 180 };
export const DEFAULT_POS = { x: 1, y: 0 }; // 오른쪽 위
// 숨김 설정에서 버튼 줄을 불러내는 키. Alt는 놓을 때 브라우저 메뉴(Firefox 메뉴 막대, Chrome 메뉴 초점)가 잡히고,
// Ctrl은 스크린샷 버튼의 Ctrl+클릭과 겹쳐서 Shift를 쓴다
export const REVEAL_KEY = 'Shift';

// 아이콘 (24x24 기준 SVG path). Trusted Types 때문에 innerHTML 없이 만든다
const ICONS = {
  // 끌기 손잡이: 점 여섯 개
  grip: [[2, 3], [8, 3], [2, 9], [8, 9], [2, 15], [8, 15]].map(([cx, cy]) => ['circle', { cx, cy, r: 1.6, fill: 'currentColor' }]),
  // 녹화 시작: 원 안의 점 (녹화 버튼 모양)
  record: [['circle', { cx: 12, cy: 12, r: 8.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }], ['circle', { cx: 12, cy: 12, r: 4.5, fill: 'currentColor' }]],
  // 녹화 중단: 네모
  stop: [['rect', { x: 6.5, y: 6.5, width: 11, height: 11, rx: 1.5, fill: 'currentColor' }]],
  // 녹화 저장: 아래 화살표와 받침
  download: [['path', { d: 'M12 4v11M7 10.5l5 5 5-5M5 19.5h14', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]],
  // 스크린샷: 카메라
  camera: [
    ['path', { d: 'M4 8h3l1.6-2.4h6.8L17 8h3v11H4z', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linejoin': 'round' }],
    ['circle', { cx: 12, cy: 13.2, r: 3.4, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }],
  ],
  // 스크린샷 완료: 체크 표시
  check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]],
  // 스크린샷 실패: X 표시
  cross: [['path', { d: 'M6.5 6.5l11 11M17.5 6.5l-11 11', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round' }]],
  // 설정: 톱니바퀴
  gear: [
    ['path', { d: 'M12 2.8l1.6 2.5 2.9-.7.7 2.9 2.5 1.6-1.5 2.9 1.5 2.9-2.5 1.6-.7 2.9-2.9-.7L12 21.2l-1.6-2.5-2.9.7-.7-2.9-2.5-1.6 1.5-2.9-1.5-2.9 2.5-1.6.7-2.9 2.9.7z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }],
    ['circle', { cx: 12, cy: 12, r: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 }],
  ],
};

function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', name === 'grip' ? '0 0 10 18' : '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of ICONS[name]) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export class Overlay {
  /**
   * @param {{ getTarget: () => HTMLVideoElement | null, getBrief: () => object, getConfig: () => object,
   *           onToggle: (video: HTMLVideoElement, opts?: { discard?: boolean }) => void, onClearHeld?: () => void, onSave: (opts: { edit: boolean }) => void, onScreenshot: (video: HTMLVideoElement, opts: { clipboard: boolean }) => void, onSettings: () => void,
   *           getPosition?: (vertical: boolean) => ({ x: number, y: number } | null), setPosition?: (pos: { x: number, y: number } | null, vertical: boolean) => void }} deps
   *   getTarget: 녹화 대상 영상. 이 영상 위에서만 녹화 상태와 저장 버튼이 쓰인다
   *   getBrief: 녹화 상태 (manager.brief()). armed: 녹화를 켰는지
   *   onToggle: 녹화를 켜거나 끈다. 켤 때는 버튼을 누른 영상을 녹화한다. discard면 끌 때 버퍼를 남기지 않는다
   *   onBurst: 스크린샷 버튼을 길게 누르면 연사를 시작한다 (app/burst.js start). 손을 떼면 돌려받은 stop()을 부른다
   *   onClearHeld: 녹화가 꺼져 있을 때 중단하고 남긴 녹화를 비운다 (시작 버튼 오른쪽 클릭)
   *   getPosition/setPosition: 이 사이트에 저장된 버튼 줄 위치 (null이면 기본 위치). vertical: 세로 영상의 세로 줄 위치 (가로와 따로)
   *   isBlocked: true인 동안(설정 창이 떠 있음) 버튼 줄을 띄우지 않는다. 설정 창은 화면 전체를 덮지만
   *     pointermove는 문서에서 잡으므로 그대로 두면 창 뒤 영상 자리에서 버튼 줄이 설정 창 위로 뜬다
   */
  constructor({ getTarget, getBrief, getConfig, onToggle, onClearHeld = () => {}, onSave, onScreenshot, onBurst = null, onSettings, getPosition = () => null, setPosition = () => {}, isBlocked = () => false }) {
    this.getTarget = getTarget;
    this.isBlocked = isBlocked;
    this.getPosition = getPosition;
    this.setPosition = setPosition;
    this.drag = null; // 끄는 중: { pos, startX, startY, startLeft, startTop }
    this.flip = false; // 버튼 줄이 영상 왼쪽 절반에 있어 손잡이·시간을 오른쪽 끝에 둠
    this.vertical = false; // 세로 영상이라 버튼을 세로 한 줄로 쌓음 (#update에서 영상마다 정함)
    this.getBrief = getBrief;
    this.getConfig = getConfig;
    this.enabled = false;
    this.revealOnly = false; // 숨김 설정: REVEAL_KEY를 눌러야 뜬다
    this.gripHidden = false; // 손잡이 숨김 설정: REVEAL_KEY를 누른 동안만 손잡이를 보인다
    this.revealDown = false; // REVEAL_KEY를 누르고 있음 (keydown/keyup과 pointermove의 modifier로 따라감)
    this.saving = false;
    this.video = null; // 지금 버튼을 띄운 영상
    this.hovered = false; // 버튼 줄 위에 마우스가 있음
    this.pointer = null; // 마지막 마우스 위치 { x, y }
    this.lastMove = 0;
    this.lastCheck = 0;
    this.checkTimer = null;
    this.timer = null;
    this.barSizes = { h: null, v: null }; // 가로·세로 줄을 마지막으로 그린 크기 { w, h } (숨긴 뒤에도 알림 자리 계산에 씀)
    this.noticeLayer = null;
    this.noticeTimer = null;

    this.layer = createLayer('afterclip-overlay', { hostCss: 'inset:auto;', css: CSS, isolate: true });
    this.dot = el('span', { className: 'dot' });
    this.label = el('span', { className: 'label' });
    this.grip = el('span', { className: 'grip', title: '끌어서 위치 옮기기 (이 사이트에 저장)\n두 번 누르면 기본 위치', ariaLabel: '위치 옮기기' }, icon('grip'));
    this.recBtn = el('button', { className: 'rec', onclick: () => this.video && onToggle(this.video) }, icon('record'));
    // 오른쪽 클릭: 녹화 중이면 버퍼를 비우면서 중단 (남겨 두지 않음). 녹화가 꺼져 있고 남은 녹화가 있으면 그것을 비움
    this.recBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault(); // 브라우저 메뉴를 띄우지 않는다
      if (!this.video) return;
      if (this.recOn) onToggle(this.video, { discard: true });
      else if (this.recHeld && !this.saving) onClearHeld();
    });
    this.recOn = false; // 시작/중단 버튼이 지금 중단 모양인지
    this.recHeld = false; // 녹화가 꺼져 있고 이 영상에 남은 녹화가 있는지 (오른쪽 클릭으로 비움)
    // 저장 버튼: 클릭은 바로 저장, 오른쪽 클릭은 편집 창 (설정 saveButtonSwap이면 서로 바꿈)
    const swap = () => !!this.getConfig().saveButtonSwap;
    this.saveBtn = el('button', { className: 'primary', onclick: () => onSave({ edit: swap() }) }, icon('download'));
    this.saveBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault(); // 브라우저 메뉴를 띄우지 않는다
      if (!this.saveBtn.disabled) onSave({ edit: !swap() });
    });
    // 스크린샷 버튼: 클릭은 클립보드(screenshotAlsoFile이면 파일도), 오른쪽 클릭은 파일 (설정 screenshotButtonSwap이면 서로 바꿈)
    // 클립보드 쓰기는 사용자 동작 직후여야 하므로 onScreenshot은 기다림 없이 바로 부른다. 결과는 버튼 모양으로 알린다
    const shot = async (right) => {
      if (!this.video) return;
      const ok = await onScreenshot(this.video, { clipboard: right === !!this.getConfig().screenshotButtonSwap });
      this.flashShot(ok !== false);
    };
    this.shotBtn = el('button', {
      onclick: () => {
        if (this.burstClick) {
          this.burstClick = false; // 길게 눌러 연사했으면 뒤따르는 클릭은 버린다
          return;
        }
        shot(false);
      },
    }, icon('camera'));
    this.burst = null; // 찍는 중인 연사 { stop }
    this.burstClick = false;
    this.holdTimer = null;
    if (onBurst) this.#bindBurst(onBurst);
    this.shotBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault(); // 브라우저 메뉴를 띄우지 않는다
      if (!this.shotBtn.disabled) shot(true);
    });
    this.shotFlash = null; // 버튼 모양을 되돌릴 타이머
    this.setBtn = el('button', { title: '설정', ariaLabel: '설정', onclick: () => onSettings() }, icon('gear'));
    this.bar = el('div', { className: 'bar' }, this.grip, this.dot, this.label, this.recBtn, this.saveBtn,
      el('span', { className: 'sep' }), this.shotBtn, el('span', { className: 'sep' }), this.setBtn);
    this.layer.root.append(this.bar);
    // 버튼 줄 위에 마우스가 있는 동안은 사라지지 않게. 벗어나면 그 자리가 영상 위인지 다시 본다
    this.bar.addEventListener('pointerenter', () => (this.hovered = true));
    this.bar.addEventListener('pointerleave', (e) => {
      this.hovered = false;
      this.#check(e.clientX, e.clientY);
    });

    this.#bindDrag();

    this.onMove = (e) => {
      this.pointer = { x: e.clientX, y: e.clientY };
      // 다른 프레임에 초점이 있으면 키 이벤트가 오지 않으므로 움직일 때의 modifier로도 따라간다
      this.#setRevealDown(e.getModifierState(REVEAL_KEY));
      // 숨김 설정에서는 키를 누른 채 움직일 때만 새로 띄운다 (떠 있을 때는 평소처럼 위치를 확인)
      if (this.revealOnly && !this.layer.shown && !e.getModifierState(REVEAL_KEY)) return;
      const now = performance.now();
      if (now - this.lastCheck >= MOVE_CHECK_MS) {
        this.#check(e.clientX, e.clientY);
        return;
      }
      // 간격 안의 움직임은 건너뛰되, 마지막 위치는 꼭 확인한다 (영상 밖으로 빠르게 나간 경우)
      if (!this.checkTimer) {
        this.checkTimer = setTimeout(() => {
          this.checkTimer = null;
          if (this.pointer) this.#check(this.pointer.x, this.pointer.y);
        }, MOVE_CHECK_MS);
      }
    };
    // 마우스가 창(또는 iframe) 밖으로 나가면 pointermove가 더 오지 않으므로 바로 숨긴다
    // 마우스를 영상 위에 둔 채 키를 누른 경우 (pointermove가 오지 않음)
    this.onKey = (e) => {
      if (e.key !== REVEAL_KEY) return;
      this.#setRevealDown(e.type === 'keydown');
      if (e.type !== 'keydown' || e.repeat || !this.revealOnly || this.layer.shown || !this.pointer) return;
      this.#check(this.pointer.x, this.pointer.y);
    };
    // 키를 누른 채 창을 떠나면 keyup이 오지 않는다
    this.onBlur = () => this.#setRevealDown(false);
    this.onOut = (e) => {
      if (e.relatedTarget || this.drag) return;
      this.pointer = null;
      if (!this.saving) this.#hide();
    };
    this.onFullscreen = () => {
      // 전체 화면 요소 안팎으로 옮겨 붙여야 보인다
      if (this.layer.shown) this.layer.show();
      this.#update();
    };
  }

  setEnabled(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) {
      document.addEventListener('pointermove', this.onMove, { capture: true, passive: true });
      document.addEventListener('mouseout', this.onOut, { capture: true, passive: true });
      document.addEventListener('keydown', this.onKey, { capture: true, passive: true });
      document.addEventListener('keyup', this.onKey, { capture: true, passive: true });
      window.addEventListener('blur', this.onBlur);
      document.addEventListener('fullscreenchange', this.onFullscreen);
    } else {
      document.removeEventListener('pointermove', this.onMove, { capture: true });
      document.removeEventListener('mouseout', this.onOut, { capture: true });
      document.removeEventListener('keydown', this.onKey, { capture: true });
      document.removeEventListener('keyup', this.onKey, { capture: true });
      window.removeEventListener('blur', this.onBlur);
      document.removeEventListener('fullscreenchange', this.onFullscreen);
      this.#hide();
    }
  }

  /** 숨김 설정: true면 REVEAL_KEY를 눌러야 뜬다. 떠 있던 버튼 줄은 그대로 둔다 (설정 창을 닫은 뒤 평소처럼 사라짐) */
  setRevealOnly(on) {
    this.revealOnly = on;
  }

  /** 손잡이 숨김 설정: true면 REVEAL_KEY를 누른 동안만 손잡이를 보인다 (끄는 중에는 키를 놓아도 보임) */
  setGripHidden(on) {
    this.gripHidden = on;
    this.#paintGrip();
  }

  #setRevealDown(on) {
    if (on === this.revealDown) return;
    this.revealDown = on;
    this.#paintGrip();
  }

  /** 손잡이를 숨기거나 보인다. 버튼 줄 너비가 바뀌므로 떠 있으면 다시 놓는다 */
  #paintGrip() {
    const hide = this.gripHidden && !this.revealDown && !this.drag;
    if (hide === this.bar.classList.contains('nogrip')) return;
    this.bar.classList.toggle('nogrip', hide);
    const rect = this.layer.shown && this.#rectOf(this.video);
    if (rect) this.#place(rect, this.#pos());
  }

  /**
   * @param {boolean} saving
   * @param {string} [label] 상태 글자 (기본 '저장 중…'. 편집 창을 여는 동안은 '준비 중…')
   */
  setSaving(saving, label = '저장 중…') {
    this.saving = saving;
    this.savingLabel = label;
    // 숨김 설정이면 단축키로 저장해도 새로 띄우지 않는다 (저장 결과는 알림으로)
    if (saving && this.enabled && !this.isBlocked() && (!this.revealOnly || this.layer.shown)) {
      // 단축키·메뉴로 저장하면 마우스가 영상 위에 없을 수 있다 → 녹화 중인 영상에 띄운다
      if (!this.video) this.video = this.getTarget();
      if (this.#rectOf(this.video)) this.#ensureShown();
    } else {
      this.#update();
    }
  }

  /**
   * 영상 구석에 짧은 알림을 띄운다 (단축키 스크린샷처럼 버튼 줄이 안 보일 때의 결과).
   * 영상 오른쪽 아래 구석에 놓고, 버튼 줄 자리(사이트별 위치)와 겹치면 다른 구석으로 옮긴다
   * (버튼 줄이 숨어 있어도 그 자리를 피해, 알림이 떠 있는 동안 버튼 줄이 다시 떠도 겹치지 않게).
   * @param {HTMLVideoElement} [video] 기본은 녹화 중인 영상
   * @returns {boolean} 영상이 작거나 안 보여 띄우지 못했으면 false (알림을 대신 띄우게)
   */
  notice(text, video = this.getTarget()) {
    const rect = this.#rectOf(video);
    if (!rect) return false;
    if (!this.noticeLayer) {
      this.noticeLayer = createLayer('afterclip-notice', { hostCss: 'inset:auto;pointer-events:none;', css: NOTICE_CSS });
      this.noticeEl = el('div', { className: 'n' });
      this.noticeLayer.root.append(this.noticeEl);
    }
    const { host } = this.noticeLayer;
    this.noticeEl.textContent = text;
    host.style.visibility = 'hidden'; // 크기를 잰 뒤 놓는다
    this.noticeLayer.show();
    const nw = this.noticeEl.offsetWidth;
    const nh = this.noticeEl.offsetHeight;

    // 버튼 줄이 놓일 자리 (#place와 같은 계산)
    const vertical = this.#isVertical(video);
    const pos = this.#pos(vertical);
    const bar = this.barSizes[vertical ? 'v' : 'h'] ?? (vertical ? BAR_SIZE_V : BAR_SIZE);
    const barLeft = rect.left + MARGIN + Math.max(0, rect.width - bar.w - MARGIN * 2) * pos.x;
    const barTop = rect.top + MARGIN + Math.max(0, rect.height - bar.h - MARGIN * 2) * pos.y;
    // 오른쪽 아래가 기본. 버튼 줄 자리와 겹치면 왼쪽 아래, 오른쪽 위, 왼쪽 위 순으로 겹치지 않는 구석
    const corners = [[1, 1], [0, 1], [1, 0], [0, 0]].map(([cx, cy]) => ({
      left: cx ? rect.right - MARGIN - nw : rect.left + MARGIN,
      top: cy ? rect.bottom - MARGIN - nh : rect.top + MARGIN,
    }));
    const hitsBar = (c) => c.left < barLeft + bar.w + NOTICE_GAP && c.left + nw + NOTICE_GAP > barLeft
      && c.top < barTop + bar.h + NOTICE_GAP && c.top + nh + NOTICE_GAP > barTop;
    let { left, top } = corners.find((c) => !hitsBar(c)) ?? corners[0];
    // 화면 안으로
    left = Math.max(4, Math.min(left, innerWidth - nw - 4));
    top = Math.max(4, Math.min(top, innerHeight - nh - 4));
    host.style.left = `${Math.round(left)}px`;
    host.style.top = `${Math.round(top)}px`;
    host.style.visibility = '';

    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.noticeTimer = null;
      this.noticeLayer.hide();
    }, NOTICE_MS);
    return true;
  }

  /**
   * 스크린샷 결과를 버튼 모양으로 잠깐 보여 준다: 성공은 초록 체크, 실패는 빨간 X (실패 이유는 알림으로).
   * 버튼 줄이 안 보이면 하지 않고 false (단축키로 찍었을 때 알림으로 대신 알리게)
   */
  flashShot(ok) {
    if (!this.layer.shown) return false;
    clearTimeout(this.shotFlash);
    this.shotBtn.classList.remove('done', 'fail');
    this.shotBtn.classList.add(ok ? 'done' : 'fail');
    this.shotBtn.replaceChildren(icon(ok ? 'check' : 'cross'));
    this.lastMove = performance.now(); // 결과를 보기 전에 버튼 줄이 사라지지 않게
    this.shotFlash = setTimeout(() => {
      this.shotFlash = null;
      this.shotBtn.classList.remove('done', 'fail');
      this.shotBtn.replaceChildren(icon('camera'));
    }, FLASH_MS);
    return true;
  }

  /**
   * 스크린샷 버튼 길게 누르기(왼쪽 버튼 BURST_HOLD_MS 넘게) → 연사. 그보다 짧게 떼면 보통 클릭.
   * 포인터를 붙잡아 버튼 밖으로 움직여도 뗄 때까지 찍고, 찍는 동안 버튼에 장 수를 보인다
   */
  #bindBurst(onBurst) {
    const btn = this.shotBtn;
    const endLook = () => this.burstLook(null);
    btn.addEventListener('pointerdown', (e) => {
      this.burstClick = false;
      if (e.button !== 0 || btn.disabled || !this.video || this.burst) return;
      btn.setPointerCapture(e.pointerId);
      clearTimeout(this.holdTimer);
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        if (!this.video) return;
        // 버튼 모양은 연사가 시작될 때만 바꾼다 (첫 장의 onCount). 못 하면(녹화 중 등) 그대로 두어 뗄 때 보통 클릭이 되게:
        // 누른 아이콘을 바꿔 끼우면 그 요소가 문서에서 빠져 click이 오지 않는다
        this.burst = onBurst(this.video, {
          onCount: (n) => this.burstLook(n),
          onEnd: () => {
            this.burst = null;
            endLook();
          },
        });
        this.burstClick = !!this.burst;
      }, BURST_HOLD_MS);
    });
    const release = () => {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
      this.burst?.stop();
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(t, release);
  }

  /**
   * 연사 중 스크린샷 버튼 모양: 빨간 바탕에 찍은 장 수. null이면 카메라로 되돌린다.
   * 파일 저장 키로 연사할 때도 부른다 (버튼 줄이 보이면 장 수가 보임)
   */
  burstLook(n) {
    const btn = this.shotBtn;
    if (n == null) {
      btn.classList.remove('burst');
      btn.replaceChildren(icon('camera'));
      return;
    }
    clearTimeout(this.shotFlash);
    btn.classList.remove('done', 'fail');
    btn.classList.add('burst');
    btn.replaceChildren(n ? el('span', { className: 'num', textContent: n }) : icon('camera'));
    this.lastMove = performance.now(); // 찍는 동안 버튼 줄이 사라지지 않게
  }

  /** 손잡이 끌기. 포인터를 붙잡아(setPointerCapture) 영상 밖이나 iframe 밖으로 나가도 놓을 때까지 따라온다 */
  #bindDrag() {
    const g = this.grip;
    g.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.video) return;
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      const { host } = this.layer;
      // grabX: 손잡이 안에서 잡은 가로 위치 (버튼 줄이 뒤집혀 손잡이가 반대쪽 끝으로 가도 포인터 아래에 두려고)
      this.drag = { pos: this.#pos(), startX: e.clientX, startY: e.clientY, grabX: e.clientX - g.getBoundingClientRect().left, startTop: parseFloat(host.style.top) || 0 };
      this.bar.classList.add('dragging');
    });
    g.addEventListener('pointermove', (e) => {
      const d = this.drag;
      const rect = this.#rectOf(this.video);
      if (!d || !rect) return;
      // 손잡이가 영상 가운데를 넘으면 바로 뒤집는다 (손잡이·시간이 늘 영상 안쪽). 세로 줄은 뒤집지 않음
      this.#setFlip(!this.vertical && e.clientX < rect.left + rect.width / 2);
      // 손잡이를 잡은 자리를 유지하며 옮긴 위치 → 영상 안 비율
      const { availW, availH } = this.#avail(rect);
      const gripOff = g.getBoundingClientRect().left - this.bar.getBoundingClientRect().left;
      const left = e.clientX - d.grabX - gripOff;
      const top = d.startTop + e.clientY - d.startY;
      d.pos = {
        x: availW > 0 ? clamp01((left - rect.left - MARGIN) / availW) : 1,
        y: availH > 0 ? clamp01((top - rect.top - MARGIN) / availH) : 0,
      };
      this.lastMove = performance.now();
      this.#place(rect, d.pos);
    });
    const end = (e) => {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      this.bar.classList.remove('dragging');
      this.#paintGrip(); // 키를 놓은 채 끌기를 마쳤으면 손잡이를 숨긴다
      if (g.hasPointerCapture(e.pointerId)) g.releasePointerCapture(e.pointerId);
      // 조금도 움직이지 않았으면(그냥 누름) 저장하지 않는다
      if (e.type === 'pointerup' && (e.clientX !== d.startX || e.clientY !== d.startY)) this.setPosition({ x: +d.pos.x.toFixed(4), y: +d.pos.y.toFixed(4) }, this.vertical);
      this.lastMove = performance.now();
      // 놓은 자리가 영상 밖이면 숨긴다
      this.#check(e.clientX, e.clientY);
    };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('dblclick', () => {
      this.setPosition(null, this.vertical);
      this.#update();
    });
  }

  /** 지금 쓸 위치 (끄는 중이면 끄는 위치). vertical: 세로 줄 위치 */
  #pos(vertical = this.vertical) {
    if (this.drag) return this.drag.pos;
    const p = this.getPosition(vertical);
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: clamp01(p.x), y: clamp01(p.y) } : DEFAULT_POS;
  }

  /** 영상 안에서 버튼 줄이 움직일 수 있는 폭과 높이 */
  #avail(rect) {
    return {
      availW: rect.width - this.bar.offsetWidth - MARGIN * 2,
      availH: rect.height - this.bar.offsetHeight - MARGIN * 2,
    };
  }

  /** 세로 영상인지. 보이는 부분(visibleRect)이 아니라 영상 요소 전체 상자로 봐서 스크롤로 잘려도 바뀌지 않게 */
  #isVertical(v) {
    const r = v?.getBoundingClientRect();
    return !!r && r.height > r.width;
  }

  #setFlip(on) {
    if (on === this.flip) return;
    this.flip = on;
    this.bar.classList.toggle('flip', on);
  }

  /** 비율 위치를 화면 좌표로 바꿔 놓는다 (화면 밖으로 나가지 않게) */
  #place(rect, pos) {
    const { host } = this.layer;
    // 영상 왼쪽 절반이면 손잡이·시간을 영상 안쪽(오른쪽 끝)으로. 끄는 중에는 손잡이 위치로 정한다 (pointermove)
    if (!this.drag) this.#setFlip(!this.vertical && pos.x < 0.5);
    const w = this.bar.offsetWidth;
    const h = this.bar.offsetHeight;
    if (w > 0) this.barSizes[this.vertical ? 'v' : 'h'] = { w, h };
    const { availW, availH } = this.#avail(rect);
    const left = Math.max(4, Math.min(rect.left + MARGIN + Math.max(0, availW) * pos.x, innerWidth - w - 4));
    const top = Math.max(4, Math.min(rect.top + MARGIN + Math.max(0, availH) * pos.y, innerHeight - h - 4));
    host.style.left = `${Math.round(left)}px`;
    host.style.top = `${Math.round(top)}px`;
  }

  #rectOf(v) {
    return visibleRect(v);
  }

  /** 좌표 아래의 영상. 녹화 대상을 먼저 보고, 겹치면 작은 쪽(위에 얹힌 쪽일 가능성이 큼)을 고른다. 미리보기 영상은 뺀다 */
  #videoAt(x, y) {
    const target = this.getTarget();
    let best = null;
    let bestArea = Infinity;
    for (const v of new Set([target, ...document.querySelectorAll('video')])) {
      const r = this.#rectOf(v);
      if (!r || !inside(r, x, y) || isPreviewVideo(v) || coveredAt(v, x, y)) continue;
      const area = r.width * r.height;
      if (area < bestArea) [best, bestArea] = [v, area];
    }
    return best;
  }

  #check(x, y) {
    this.lastCheck = performance.now();
    const v = this.isBlocked() ? null : this.#videoAt(x, y);
    if (v) {
      this.lastMove = this.lastCheck;
      this.video = v;
      this.#ensureShown();
    } else if (!this.hovered && !this.saving && !this.drag) {
      this.#hide();
    }
  }

  #ensureShown() {
    if (!this.layer.shown) this.layer.show();
    if (!this.timer) this.timer = setInterval(() => this.#update(), UPDATE_MS);
    this.#update();
  }

  #hide() {
    if (this.drag) return;
    clearInterval(this.timer);
    clearTimeout(this.checkTimer);
    this.timer = null;
    this.checkTimer = null;
    this.video = null;
    this.layer.hide();
  }

  #update() {
    if (!this.layer.shown) return;
    const video = this.video;
    const rect = this.#rectOf(video);
    const keep = this.saving || this.hovered || this.drag || this.burst;
    const idle = !keep && performance.now() - this.lastMove > HIDE_MS;
    // 스크롤 등으로 영상이 마우스 아래에서 빠지거나 페이지의 창·메뉴가 마우스 자리를 덮은 경우도 숨긴다
    const p = this.pointer;
    const away = !keep && (!p || !rect || !inside(rect, p.x, p.y) || coveredAt(video, p.x, p.y));
    if (!rect || idle || away || !this.enabled || this.isBlocked()) return this.#hide();

    const isTarget = video === this.getTarget();
    const brief = this.getBrief();
    // 대상이 아닌 영상: 녹화가 꺼져 있으면 그 영상으로 녹화를 시작할 수 있고, 켜져 있으면 녹화하지 않는 영상
    const b = isTarget ? brief : { state: brief.armed ? 'none' : 'idle', armed: brief.armed };
    const cfg = this.getConfig();
    const hk = hotkeyLabel(cfg.hotkey);
    const ehk = hotkeyLabel(cfg.editHotkey);
    const rhk = hotkeyLabel(cfg.recordHotkey);
    const shk = hotkeyLabel(cfg.screenshotHotkey);
    const sfhk = hotkeyLabel(cfg.screenshotFileHotkey);
    const held = b.state === 'stopped' && b.bufferedSec > 0;
    let text;
    let short = ''; // 세로 줄에 쓰는 짧은 글자 (빈 값이면 점만. 자세한 것은 툴팁)
    let mode = '';
    let tip;
    if (this.saving && isTarget) {
      text = this.savingLabel;
      short = text === '저장 중…' ? '저장' : '준비';
      mode = 'saving';
      tip = text === '저장 중…' ? '저장 중' : '편집 창을 여는 중';
    } else if (b.state === 'recording') {
      const sec = Math.min(b.bufferedSec, b.targetSec);
      text = `${Math.floor(sec)}초`;
      short = text;
      mode = 'recording';
      tip = `녹화 중: 최근 ${Math.floor(sec)}초 저장 가능 (최대 ${b.targetSec}초)`;
    } else if (b.state === 'starting') {
      [text, short, tip] = ['준비 중', '준비', '녹화를 준비하는 중'];
    } else if (b.state === 'unavailable') {
      [text, short, mode, tip] = ['녹화 불가', '불가', 'unavailable', `이 영상은 녹화할 수 없음\n${b.reason}`];
    } else if (b.state === 'finishing') {
      [text, short, tip] = ['중단 중…', '중단', '녹화를 중단하는 중: 소리가 영상 끝까지 들어오길 잠깐 기다림'];
    } else if (held) {
      const sec = Math.floor(Math.min(b.bufferedSec, b.targetSec));
      [text, short, tip] = [`중단 · ${sec}초`, `${sec}초`, `녹화를 중단함: 남은 ${sec}초를 저장할 수 있음\n저장하거나 녹화를 다시 시작하면 비워짐`];
    } else if (b.state === 'waiting') {
      [text, short, tip] = ['새 영상 대기', '대기', '영상 소스가 바뀌어 새 영상이 재생되면 다시 녹화'];
    } else if (!b.armed) {
      [text, short, tip] = ['녹화 대기', '0초', '녹화 시작 버튼을 누르면 이 영상을 녹화'];
    } else {
      [text, tip] = ['녹화 안 함', '이 영상은 녹화하고 있지 않음 (스크린샷은 가능)'];
    }
    // 영상이 바뀌면 세로 여부를 다시 본다 (끄는 중에는 그대로)
    if (!this.drag) this.vertical = this.#isVertical(video);
    if (this.vertical) this.flip = false;
    this.bar.className = `bar ${mode}`;
    this.bar.classList.toggle('vert', this.vertical);
    this.bar.classList.toggle('flip', this.flip);
    this.bar.classList.toggle('dragging', !!this.drag);
    this.bar.classList.toggle('nogrip', this.gripHidden && !this.revealDown && !this.drag);
    const noAudio = mode === 'recording' && !b.audioOk;
    if (this.vertical) {
      // 세로 줄은 폭이 좁아 짧은 글자만. 소리 없음은 글자 색으로
      this.label.replaceChildren(short);
      this.label.classList.toggle('warn', noAudio);
    } else {
      this.label.replaceChildren(text);
      this.label.classList.remove('warn');
      if (noAudio) this.label.append(' · ', el('span', { className: 'warn', textContent: '소리 없음' }));
    }
    if (noAudio) tip += '\n소리는 녹화되지 않음';
    this.label.title = tip;
    this.dot.title = tip;

    // 시작/중단: 녹화를 켰으면 중단(어느 영상 위에서든), 껐으면 이 영상으로 시작 (녹화 불가 영상은 못 켬)
    const on = !!b.armed;
    if (on !== this.recOn) {
      this.recOn = on;
      this.recBtn.replaceChildren(icon(on ? 'stop' : 'record'));
      this.recBtn.classList.toggle('on', on);
    }
    this.recHeld = !on && held;
    this.recBtn.disabled = !on && b.state === 'unavailable';
    this.recBtn.title = on
      ? `녹화 중단${rhk ? ` (${rhk})` : ''}\n중단한 뒤에도 남은 녹화를 저장할 수 있음\n오른쪽 클릭: 녹화를 비우고 중단`
      : this.recBtn.disabled ? '이 영상은 녹화할 수 없음'
      : `녹화 시작${rhk ? ` (${rhk})` : ''}${this.recHeld ? '\n오른쪽 클릭: 남은 녹화를 비움' : ''}`;
    this.recBtn.ariaLabel = this.recBtn.title;

    // 저장: 녹화 중이거나, 중단하고 남긴 녹화가 있을 때 (단축키는 녹화 중일 때만)
    this.saveBtn.disabled = this.saving || !isTarget || !(b.state === 'recording' || held);
    const quick = held ? '남은 녹화를 바로 MP4로 저장' : `최근 ${cfg.bufferSeconds}초를 바로 MP4로 저장`;
    const edit = held ? '남은 녹화를 편집해 저장' : '녹화를 편집해 저장';
    const [click, right] = cfg.saveButtonSwap ? [edit, quick] : [quick, edit];
    this.saveBtn.title = `${click}${held ? ' (저장하면 비워짐)' : ''}\n오른쪽 클릭: ${right}${!held && hk ? `\n${hk}: 바로 저장` : ''}${!held && ehk ? `\n${ehk}: 편집 창` : ''}`;
    this.saveBtn.ariaLabel = this.saveBtn.title;
    const shotOk = video.readyState >= 2 && video.videoWidth > 0 && b.state !== 'unavailable';
    this.shotBtn.disabled = !shotOk;
    const toFile = `${SHOT_FORMAT_LABELS[cfg.screenshotFormat] ?? 'PNG'} 파일로 저장`;
    const toClip = cfg.screenshotAlsoFile ? `클립보드에 복사 + ${toFile}` : '클립보드에 복사';
    const [shotClick, shotRight] = cfg.screenshotButtonSwap ? [toFile, toClip] : [toClip, toFile];
    this.shotBtn.title = shotOk
      ? `스크린샷: ${shotClick} (원본 해상도)\n오른쪽 클릭: ${shotRight}\n길게 누르기: 연사 (최대 ${BURST_MAX_MS / 1000}초)${sfhk ? `\n${sfhk}: ${toFile}` : ''}${shk ? `\n${shk}: ${toClip}` : ''}`
      : '스크린샷을 찍을 수 없음';
    this.shotBtn.ariaLabel = this.shotBtn.title;

    // 문구를 바꾼 뒤 너비를 재서 놓는다 (먼저 놓으면 문구가 길어질 때 다음 갱신까지 오른쪽으로 삐져나온다)
    this.#place(rect, this.#pos());
  }
}
