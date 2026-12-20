'use strict';

const crypto = require('crypto');

const BJ_OFFSET = 8 * 3600 * 1000;

/** Parts of a date in Beijing time (UTC+8). */
function bjParts(input) {
  const t = new Date(new Date(input).getTime() + BJ_OFFSET);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    h: t.getUTCHours(),
    mi: t.getUTCMinutes(),
    s: t.getUTCSeconds(),
    dow: t.getUTCDay(),
  };
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function bjDateKey(input) {
  const p = bjParts(input);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

function bjMinutes(input) {
  const p = bjParts(input);
  return p.h * 60 + p.mi;
}

/** Format a date in Beijing time. style: datetime | date | time | full | weekday */
function fmtBJ(input, style = 'datetime') {
  if (!input) return '--';
  const p = bjParts(input);
  switch (style) {
    case 'time':
      return `${pad(p.h)}:${pad(p.mi)}`;
    case 'date':
      return `${p.m}月${p.d}日`;
    case 'full':
      return `${p.y}年${p.m}月${p.d}日 ${pad(p.h)}:${pad(p.mi)}`;
    case 'weekday':
      return '周' + '日一二三四五六'[p.dow];
    case 'iso':
      return `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)}`;
    default:
      return `${p.m}月${p.d}日 ${pad(p.h)}:${pad(p.mi)}`;
  }
}

/** Human duration between two dates: "5 小时 24 分" / "3 天 2 小时" */
function humanDuration(ms) {
  ms = Math.max(0, ms);
  const d = Math.floor(ms / 86400e3);
  const h = Math.floor((ms % 86400e3) / 3600e3);
  const mi = Math.floor((ms % 3600e3) / 60e3);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${mi} 分`;
  return `${mi} 分钟`;
}

function sha1(str) {
  return crypto.createHash('sha1').update(String(str)).digest('hex').slice(0, 14);
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function cleanText(str, maxLen = 400) {
  let s = decodeEntities(stripTags(String(str || '')));
  s = s.replace(/https?:\/\/\S+/gi, '').replace(/\bt\.co\/\S+/gi, '');
  s = s.replace(/\s+/g, ' ').trim();
  if (maxLen && s.length > maxLen) s = s.slice(0, maxLen - 1).trimEnd() + '…';
  return s;
}

function truncate(str, n) {
  str = String(str || '');
  return str.length > n ? str.slice(0, n - 1).trimEnd() + '…' : str;
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function median(arr) {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function mean(arr) {
  if (!arr.length) return null;
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

/** Convert a wall-clock time in a fixed-offset timezone to a UTC Date. */
function zonedToUtc(y, m, d, h, mi, offsetHours) {
  return new Date(Date.UTC(y, m - 1, d, h, mi, 0) - offsetHours * 3600e3);
}

/** Wall-clock parts of a UTC date inside a fixed-offset timezone. */
function partsInZone(input, offsetHours) {
  const t = new Date(new Date(input).getTime() + offsetHours * 3600e3);
  return {
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    h: t.getUTCHours(),
    mi: t.getUTCMinutes(),
    dow: t.getUTCDay(),
  };
}

function addDays(parts, days) {
  const t = new Date(Date.UTC(parts.y, parts.m - 1, parts.d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function fmtWindowLabel(start, end, kind) {
  const a = bjParts(start);
  const b = bjParts(end);
  const sameDay = a.y === b.y && a.m === b.m && a.d === b.d;
  const isFullDay = a.h === 0 && a.mi === 0 && b.h === 23 && b.mi === 59;
  const endText = `${b.m}月${b.d}日 ${pad(b.h)}:${pad(b.mi)}`;
  if (kind === 'deadline') {
    if (b.h === 23 && b.mi === 59) return `${b.m}月${b.d}日 当天结束前（北京时间）`;
    return `${endText} 前（北京时间）`;
  }
  if (isFullDay) return `${b.m}月${b.d}日（北京时间）`;
  if (sameDay) return `${endText} 前（北京时间）`;
  return `${a.m}月${a.d}日 ${pad(a.h)}:${pad(a.mi)} 起，至 ${endText}（北京时间）`;
}

module.exports = {
  BJ_OFFSET,
  bjParts,
  bjDateKey,
  bjMinutes,
  fmtBJ,
  humanDuration,
  sha1,
  stripTags,
  decodeEntities,
  cleanText,
  truncate,
  clamp,
  median,
  mean,
  zonedToUtc,
  partsInZone,
  addDays,
  fmtWindowLabel,
  pad,
};
