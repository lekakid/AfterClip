/**
 * 저장 파일 이름 틀. 틀은 '<제목>_<날짜>-<시각>'처럼 항목을 < >로 감싼 글자다.
 * < >는 파일 이름에 쓸 수 없는 글자라 사용자가 적은 글자와 섞이지 않는다.
 * GM API·DOM을 쓰지 않으므로 설정 창 미리보기와 시험 페이지에서도 쓴다.
 */
import { siteOf } from '../prefs/sites.js';
import { stampText } from './screenshot.js';

export const DEFAULT_FILE_NAME = '<제목>_<날짜>-<시각>';

/** 항목 설명 (설정 창 단추·알약의 title) */
export const NAME_TOKEN_HINTS = {
  제목: '페이지 제목',
  사이트: '사이트 이름',
  날짜: '저장한 날짜',
  시각: '저장한 시각',
  '영상 길이': '저장한 영상의 길이(초)',
  '캡쳐 시각': '캡쳐한 영상의 재생 위치',
};

/** 녹화·스크린샷 파일 이름에 넣을 수 있는 항목 (설정 창 단추 순서) */
export const NAME_TOKENS = {
  record: ['제목', '사이트', '날짜', '시각', '영상 길이'],
  screenshot: ['제목', '사이트', '날짜', '시각', '캡쳐 시각'],
};

const MAX_LENGTH = 120;
const MAX_TEMPLATE_LENGTH = 300;

/**
 * 틀을 조각으로 나눈다. 아는 항목은 { token }, 나머지는 글자 그대로 (모르는 '<이름>'도 글자로 남는다).
 * @param {string} template
 * @returns {(string | { token: string })[]}
 */
export function parseFileName(template) {
  const out = [];
  let last = 0;
  for (const m of String(template).matchAll(/<([^<>]+)>/g)) {
    if (m.index > last) out.push(template.slice(last, m.index));
    out.push(m[1] in NAME_TOKEN_HINTS ? { token: m[1] } : m[0]);
    last = m.index + m[0].length;
  }
  if (last < template.length) out.push(template.slice(last));
  return out;
}

/** 조각을 틀 글자로 */
export const joinFileName = (parts) => parts.map((p) => (typeof p === 'string' ? p : `<${p.token}>`)).join('');

/** 저장된 틀 보정: 문자열이 아니거나 비었으면 기본 틀. 예전 항목 이름 '<영상 시각>'·'<길이>'는 '<캡쳐 시각>'·'<영상 길이>'로. 너무 길면 자른다 */
export function normalizeFileName(value) {
  if (typeof value !== 'string' || !value.trim()) return DEFAULT_FILE_NAME;
  return value.replace(/[\r\n]+/g, ' ').replaceAll('<영상 시각>', '<캡쳐 시각>').replaceAll('<길이>', '<영상 길이>').slice(0, MAX_TEMPLATE_LENGTH);
}

/**
 * 파일 이름으로 쓸 수 있게 다듬는다: 경로·제어 문자는 _, 공백은 하나로, 끝의 점·공백은 지우고 길이를 자른다.
 * Windows 예약 이름(CON, NUL, COM1 …)은 뒤에 _를 붙인다. 남는 글자가 없으면 fallback
 */
export function cleanFileName(name, fallback = 'AfterClip') {
  let s = String(name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LENGTH)
    .replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = `${s}_`;
  return s || fallback;
}

const pad = (n) => String(n).padStart(2, '0');

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SEP = '[-|–—·•/:]'; // 제목과 사이트 이름 사이의 구분 기호

/** 호스트의 이름 부분 (www.example.co.kr → example). 목록에 없는 사이트가 제목 끝에 붙인 이름을 찾는다 */
function hostLabel(host) {
  const parts = String(host).toLowerCase().replace(/:\d+$/, '').split('.').filter(Boolean);
  if (parts.length < 2) return '';
  const i = parts.length >= 3 && parts.at(-1).length === 2 && parts.at(-2).length <= 3 ? parts.length - 3 : parts.length - 2;
  return parts[i];
}

/**
 * 페이지 제목에서 사이트 이름을 뗀다: '영상 - YouTube', '방송 | SOOP', '영상_哔哩哔哩_bilibili', 'Video on Vimeo', 'Twitch - 채널'처럼
 * 앞뒤에 구분 기호와 함께 붙은 것을 한 번씩만 ('가수 - 숲 - YouTube'의 '숲'은 남는다). YouTube 알림 수 '(3) '도 뗀다.
 * 사이트 이름은 그 호스트의 사이트(sites.js titles)와 호스트의 이름 부분(목록에 없는 사이트). 다 떼어 비면 원래 제목을 둔다.
 * @param {string} title
 * @param {string[]} [hosts] 영상·제목을 가져온 페이지의 호스트
 */
export function stripSiteName(title, hosts = []) {
  const original = String(title).trim();
  const names = new Set();
  for (const h of hosts.filter(Boolean)) {
    for (const t of siteOf(String(h).replace(/:\d+$/, ''))?.titles ?? []) names.add(t);
    const label = hostLabel(h);
    if (label.length >= 3) names.add(label);
  }
  let out = original.replace(/^\(\d+\+?\)\s+/, '');
  if (names.size) {
    // 긴 것부터 ('네이버 TV'가 '네이버'보다 먼저)
    const alt = [...names].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
    out = out
      .replace(new RegExp(`(?:\\s+${SEP}\\s*|\\s*${SEP}\\s+|_+|\\s+on\\s+)(?:${alt})\\s*$`, 'i'), '')
      .replace(new RegExp(`^\\s*(?:${alt})\\s*${SEP}\\s+`, 'i'), '');
  }
  return out.trim() || original;
}

/**
 * 항목 값을 만든다.
 * @param {object} ctx
 * @param {string} [ctx.title] 페이지 제목 (사이트 이름은 뗀다, stripSiteName)
 * @param {string} [ctx.host] 영상이 있는 프레임의 호스트 (사이트 이름을 찾는다. 목록에 없으면 호스트 그대로)
 * @param {string} [ctx.pageHost] 제목을 가져온 페이지의 호스트 (영상이 iframe이면 최상위)
 * @param {number} [ctx.durationSec] 저장한 길이 (녹화)
 * @param {number | null} [ctx.pos] 영상 재생 위치(초). 길이를 모르는 영상(라이브)은 null
 * @param {Date} [ctx.now]
 */
export function fileNameValues({ title = '', host: rawHost = '', pageHost = '', durationSec, pos = null, now = new Date() } = {}) {
  const host = String(rawHost).replace(/:\d+$/, ''); // location.host로 받으면 포트가 붙어 있다
  return {
    제목: (title && stripSiteName(title, [host, pageHost])) || host,
    사이트: host ? (siteOf(host)?.name ?? host) : '',
    날짜: `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    시각: `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
    '영상 길이': Number.isFinite(durationSec) ? `${Math.round(durationSec)}초` : '',
    '캡쳐 시각': Number.isFinite(pos) ? stampText(pos).replaceAll(':', '-') : '',
  };
}

/**
 * 틀에 값을 채운 파일 이름 (확장자 없음)
 * @param {string} template
 * @param {Record<string, string>} values fileNameValues
 */
export function fillFileName(template, values) {
  const text = parseFileName(normalizeFileName(template)).map((p) => (typeof p === 'string' ? p : values[p.token] ?? '')).join('');
  return cleanFileName(text);
}

/**
 * 다른 프레임·탭이 보낸 스크린샷의 영상 시각·호스트·제목 (파일 이름에 씀). 형식이 다르면 없는 것으로 본다.
 * 제목은 영상이 있는 문서의 것이라, 키를 받은 프레임·탭의 제목 대신 쓴다 (비었으면 받는 쪽 제목)
 */
export const shotPlace = (m) => ({
  title: typeof m?.title === 'string' ? m.title.slice(0, 500) : '',
  pos: typeof m?.pos === 'number' && Number.isFinite(m.pos) ? m.pos : null,
  host: typeof m?.host === 'string' ? m.host.slice(0, 255) : '',
});
