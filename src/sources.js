'use strict';

const U = require('./util');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TRACKER_BASE = 'https://codex-reset.com';

async function fetchWithTimeout(url, options = {}, ms = 15000) {
  const res = await fetch(url, {
    ...options,
    headers: { 'User-Agent': UA, Accept: '*/*', ...(options.headers || {}) },
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim());
  return res;
}

async function fetchJSON(url, ms = 15000) {
  const res = await fetchWithTimeout(url, {}, ms);
  return res.json();
}

async function fetchText(url, ms = 15000) {
  const res = await fetchWithTimeout(url, {}, ms);
  return res.text();
}

/* ------------------------------- RSS / Atom ------------------------------- */

function pickTag(block, tag) {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? U.decodeEntities(m[1]).trim() : '';
}

function parseFeed(xml) {
  const out = [];
  if (!xml) return out;
  if (!/<(?:rss|feed|rdf:RDF)[\s>]/i.test(xml)) throw new Error('Invalid RSS/Atom response');
  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const blocks = isAtom
    ? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || []
    : xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const b of blocks) {
    let link = pickTag(b, 'link');
    if (!link) {
      const m = b.match(/<link[^>]*href=["']([^"']+)["']/i);
      if (m) link = U.decodeEntities(m[1]);
    }
    const guid = pickTag(b, 'guid') || pickTag(b, 'id');
    if (!link && /^https?:\/\//.test(guid)) link = guid;
    const title = U.cleanText(pickTag(b, 'title'), 220);
    const description = pickTag(b, 'description') || pickTag(b, 'summary') || pickTag(b, 'content');
    const pubRaw = pickTag(b, 'pubDate') || pickTag(b, 'published') || pickTag(b, 'updated') || pickTag(b, 'dc:date');
    const source = U.cleanText(pickTag(b, 'source'), 40);
    const date = pubRaw ? new Date(pubRaw) : null;
    if (!date || !Number.isFinite(date.getTime())) continue;
    out.push({
      title,
      link: link.trim(),
      description: U.cleanText(description, 500),
      publishedAt: date.toISOString(),
      source,
    });
  }
  return out;
}

function unwrapBingLink(link) {
  try {
    if (/bing\.com\/news\/apiclick\.aspx/i.test(link)) {
      const u = new URL(link);
      const real = u.searchParams.get('url');
      if (real) return real;
    }
  } catch (_) {}
  return link;
}

/* --------------------------------- tracker --------------------------------- */

async function fetchTrackerFeed() {
  return fetchJSON(`${TRACKER_BASE}/api/feed`, 15000);
}

async function fetchTrackerTimeline() {
  return fetchJSON(`${TRACKER_BASE}/api/timeline`, 20000);
}

function trackerTweetsToPosts(feed) {
  const tweets = Array.isArray(feed && feed.tweets) ? feed.tweets : [];
  return tweets.filter((t) => t?.id && Number.isFinite(Date.parse(t.at))).map((t) => ({
    id: `x-${t.id}`,
    channel: 'x',
    sourceName: 'X · @thsottiaux',
    author: '',
    title: '',
    text: U.cleanText(t.text, 600),
    url: t.url || `https://x.com/thsottiaux/status/${t.id}`,
    publishedAt: new Date(t.at).toISOString(),
    hints: { kind: t.kind, lane: t.tibo_lane, tweetId: t.id },
  }));
}

function trackerTimelineToEvents(tl) {
  const events = Array.isArray(tl && tl.events) ? tl.events : [];
  return events
    .filter((e) => e && e.id && Number.isFinite(Date.parse(e.announced_at || e.date)) && (e.type === 'reset' || e.type === 'credits'))
    .map((e) => ({
      id: `x-${e.id}`,
      tweetId: e.id,
      type: e.type === 'credits' ? 'credits' : 'reset',
      announcedAt: new Date(e.announced_at || e.date).toISOString(),
      summary: U.cleanText(e.summary || '', 600),
      url: e.url || `https://x.com/thsottiaux/status/${e.id}`,
      trackerState: e.announcement_state === 'announced' ? 'announced' : 'none',
      preview: !!e.preview,
    }));
}

/* -------------------------------- news RSS -------------------------------- */

const BING_NEWS_QUERIES = ['Codex 重置', 'Codex 额度 重置', 'Tibo Codex 重置'];
const GOOGLE_NEWS_QUERIES = ['Codex 重置 OR "Codex 额度"', 'Tibo Codex reset'];
const WEB_WECHAT_QUERIES = ['site:mp.weixin.qq.com Codex 重置', 'site:mp.weixin.qq.com Codex 额度'];

async function fetchBingNews() {
  const items = [];
  for (const q of BING_NEWS_QUERIES) {
    // Do not add mkt/setlang: Bing answers those with a redirect that drops the RSS format.
    const url = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`;
    const xml = await fetchText(url, 15000);
    items.push(...parseFeed(xml));
  }
  return items;
}

async function fetchGoogleNews() {
  const items = [];
  for (const q of GOOGLE_NEWS_QUERIES) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
    const xml = await fetchText(url, 15000);
    items.push(...parseFeed(xml));
  }
  return items;
}

async function fetchWechatWeb() {
  const items = [];
  for (const q of WEB_WECHAT_QUERIES) {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&count=20`;
    const xml = await fetchText(url, 15000);
    items.push(...parseFeed(xml));
  }
  return items;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (_) {
    return '';
  }
}

// Third-party tracker homepages are not news; ingesting them would feed our own signal stream with noise.
const TRACKER_HOSTS = [
  'codex-reset.com',
  'codexreset.today',
  'codexreset.dev',
  'tibosay.com',
  'tiboreset.com',
  'codex.markets',
  'betteropc.com',
  'reset.aixiaobo.cn',
  'usage.extrastu.cn',
];

function isTrackerHost(host) {
  const h = String(host || '').toLowerCase();
  return TRACKER_HOSTS.some((t) => h === t || h.endsWith('.' + t));
}

function newsItemsToPosts(items, channel, prefix) {
  const out = [];
  for (const it of items) {
    let link = unwrapBingLink(it.link || '');
    if (!link || !/^https?:\/\//i.test(link)) continue;
    // Low-quality SEO aggregators and tracker homepages add noise without new information.
    if (/(^|\.)csdn\.net$/i.test(hostOf(link))) continue;
    if (isTrackerHost(hostOf(link))) continue;
    // 公众号检索只接受真正的公众号文章链接。
    if (channel === 'wechat' && !/(^|\.)mp\.weixin\.qq\.com$/i.test(hostOf(link))) continue;
    let title = it.title || '';
    let sourceName = it.source || '';
    if (channel === 'media') {
      // Google News appends " - Source" to every headline; strip it so it does not repeat next to the source name.
      const m = title.match(/^(.*?)\s+-\s+([^-]{2,28})$/);
      if (m) {
        if (!sourceName) sourceName = m[2].trim();
        if (m[2].trim() === sourceName) title = m[1].trim();
      }
    }
    if (channel === 'wechat') {
      sourceName = /mp\.weixin\.qq\.com/i.test(link) ? '微信公众号' : hostOf(link) || '网页';
    }
    if (!sourceName) sourceName = hostOf(link);
    if (/csdn/i.test(sourceName) || /(^|\.)csdn\.net$/i.test(hostOf(link))) continue;
    const text = [title, it.description].filter(Boolean).join('。');
    out.push({
      id: `${prefix}-${U.sha1(link)}`,
      channel,
      sourceName,
      author: sourceName,
      title,
      text: U.cleanText(text, 600),
      url: link,
      publishedAt: it.publishedAt,
    });
  }
  return out;
}

module.exports = {
  fetchTrackerFeed, fetchTrackerTimeline, trackerTweetsToPosts, trackerTimelineToEvents,
  fetchBingNews, fetchGoogleNews, fetchWechatWeb, newsItemsToPosts,
};
