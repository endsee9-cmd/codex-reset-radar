'use strict';

const U = require('./util');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TRACKER_BASE = 'https://codex-reset.com';

async function fetchJSON(url, timeout) {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

async function fetchTrackerFeed() {
  return fetchJSON(`${TRACKER_BASE}/api/feed`, 15000);
}

async function fetchTrackerTimeline() {
  return fetchJSON(`${TRACKER_BASE}/api/timeline`, 20000);
}

function trackerTweetsToPosts(feed) {
  const tweets = Array.isArray(feed && feed.tweets) ? feed.tweets : [];
  const tiboTweets = tweets.filter(t => {
    if (!t?.id || !Number.isFinite(Date.parse(t.at))) return false;
    return !t.url || /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/thsottiaux\/status\//i.test(t.url);
  });
  return tiboTweets.map((t) => ({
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

module.exports = {
  fetchTrackerFeed, fetchTrackerTimeline, trackerTweetsToPosts, trackerTimelineToEvents,
};
