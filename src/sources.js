'use strict';

const RADAR_URL = 'https://codex-reset.com/zh/';

function plainText(html) {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  return html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-fA-F]+);/g, (entity, code) => {
      if (named[code]) return named[code];
      const n = code.startsWith('#x') ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : entity;
    })
    .replace(/\s+/g, ' ').trim();
}

// Read the visible chip on each radar card. The raw feed's kind can differ
// from the displayed label, and the historical timeline has its own tags.
function parseRadar(html) {
  const list = html.match(/<ul\b[^>]*\bid=["']feed-list["'][^>]*>([\s\S]*?)<\/ul>/i);
  const cards = list?.[1].match(/<li\b[^>]*>[\s\S]*?<\/li>/gi);
  if (!cards?.length) throw new Error('未找到雷达帖子列表，请检查站点页面结构');

  const marked = new Map();
  for (const card of cards) {
    const chip = card.match(/<span\b[^>]*class=["']chip(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i);
    if (!chip) throw new Error('无法读取雷达帖子的标签');
    if (plainText(chip[1]) !== '重置') continue;

    // Reply cards can also link to the post being replied to.
    const anchor = card.match(/<a\b[^>]*class=["'][^"']*\bfeed-time\b[^"']*["'][^>]*>/i)?.[0];
    const id = anchor?.match(/href=["'][^"']*\/status\/(\d+)(?:[/?#][^"']*)?["']/i)?.[1];
    const visible = card.match(/<p\b[^>]*class=["']feed-text["'][^>]*>([\s\S]*?)<\/p>/i);
    const text = plainText(visible?.[1] || '');
    if (!id || !text) throw new Error('重置帖缺少正文或帖子标识');
    marked.set(id, { id, text });
  }
  console.log('雷达帖子', cards.length, '条，标注“重置”', marked.size, '条');
  return [...marked.values()];
}

async function fetchResetPosts() {
  const response = await fetch(RADAR_URL, {
    headers: { Accept: 'text/html', 'Accept-Language': 'zh-CN' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('雷达页面 HTTP ' + response.status);
  return parseRadar(await response.text());
}

module.exports = { fetchResetPosts, RADAR_URL };
