'use strict';

const fs = require('node:fs');
const path = require('node:path');
const sources = require('./src/sources');
const { classify, isRelevant, normText, CATEGORY_META } = require('./src/analyze');
const { computeForecast } = require('./src/predict');
const { analyzeBatch } = require('./src/llm');
const push = require('./src/push');
const time = require('./src/util');

const HOUR = 3600_000;
const file = path.resolve('data/state.json');
const threshold = time.clamp(Number(process.env.LLM_THRESHOLD) || 60, 1, 99);

function loadState() {
  if (!fs.existsSync(file)) return { posts: {}, events: {}, lastSent: {} };
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!state.startedAt || !state.posts || !state.events || !state.lastSent) {
    throw new Error('状态文件格式错误，请检查 radar-state 分支');
  }
  return state;
}

function saveState(state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(file + '.tmp', file);
}

async function collect() {
  const tasks = {
    feed: async () => {
      const data = await sources.fetchTrackerFeed();
      const posts = sources.trackerTweetsToPosts(data);
      if (!posts.length) throw new Error('动态为空或格式已变更');
      if (data.stale) console.warn('动态源标记为过期，请核对最新消息时间');
      return posts;
    },
    timeline: async () => {
      const events = sources.trackerTimelineToEvents(await sources.fetchTrackerTimeline());
      if (!events.length) throw new Error('时间线为空或格式已变更');
      return events.filter(e => !e.preview);
    },
    bing: async () => sources.newsItemsToPosts(await sources.fetchBingNews(), 'media', 'n'),
    google: async () => sources.newsItemsToPosts(await sources.fetchGoogleNews(), 'media', 'g'),
    wechat: async () => sources.newsItemsToPosts(await sources.fetchWechatWeb(), 'wechat', 'w'),
  };
  const results = {};
  await Promise.all(Object.entries(tasks).map(async ([name, fetchItems]) => {
    try {
      results[name] = await fetchItems();
      console.log(name, results[name].length);
    } catch (error) {
      console.warn(name, error.cause?.code || error.message);
    }
  }));
  return results;
}

function ingest(state, data, now) {
  const fresh = [];
  const titleKey = p => normText(p.title || '').replace(/[^\w\u4e00-\u9fa5]/g, '');
  const titles = new Set(Object.values(state.posts).map(titleKey).filter(Boolean));

  function add(post, analysis) {
    const age = now - Date.parse(post.publishedAt);
    if (!Number.isFinite(age) || age > 48 * HOUR || age < -5 * 60000) return;
    if (state.posts[post.id]) return;
    const key = titleKey(post);
    if (key && titles.has(key)) return;
    if (key) titles.add(key);
    const item = { ...post, analysis };
    state.posts[post.id] = item;
    if (state.startedAt && Date.parse(post.publishedAt) >= state.startedAt) fresh.push(item);
  }

  for (const event of data.timeline || []) {
    const analysis = classify(event.summary, { ...event, publishedAt: event.announcedAt });
    state.events[event.id] = {
      category: analysis.category, announcedAt: event.announcedAt,
      summary: event.summary, window: analysis.window,
    };
  }
  for (const post of data.feed || []) {
    const analysis = classify(post.text, { ...post.hints, publishedAt: post.publishedAt });
    add(post, analysis);
    if (['landed', 'announced'].includes(analysis.category) && state.events[post.id]?.category !== 'landed') {
      state.events[post.id] = {
        category: analysis.category, announcedAt: post.publishedAt,
        summary: post.text, window: analysis.window,
      };
    }
  }
  // The timeline can still carry a new announcement during a feed outage.
  for (const e of data.timeline || []) {
    add({
      id: e.id, channel: 'x', sourceName: 'codex-reset.com 时间线',
      text: e.summary, url: e.url, publishedAt: e.announcedAt,
    }, classify(e.summary, { ...e, publishedAt: e.announcedAt }));
  }
  const media = [...(data.bing || []), ...(data.google || []), ...(data.wechat || [])];
  for (const post of media) {
    if (!isRelevant(post.text)) continue;
    const analysis = classify(post.text, { publishedAt: post.publishedAt });
    if (analysis.category !== 'noise') add(post, analysis);
  }
  return fresh;
}

function forecastFor(state, now) {
  const events = Object.values(state.events);
  const resets = events.filter(e => e.category === 'landed')
    .map(e => Date.parse(e.announcedAt)).sort((a, b) => a - b);
  const active = events.filter(e => e.category === 'announced')
    .filter(e => Date.parse(e.announcedAt) > Math.max(resets.at(-1) || 0, now - 48 * HOUR))
    .sort((a, b) => Date.parse(b.announcedAt) - Date.parse(a.announcedAt))[0];
  return {
    ...computeForecast(resets, active, now),
    recentResets: resets.slice(-6).reverse().map(t => time.fmtBJ(t, 'iso')),
    activeAnnouncement: active,
  };
}

async function analyzeNew(posts, forecast, now) {
  const { LLM_API_KEY, LLM_MODEL, LLM_BASE_URL, LLM_ENABLED } = process.env;
  if (!LLM_API_KEY || !LLM_MODEL || /^(false|off|no|0)$/i.test(LLM_ENABLED)) return;
  const batch = posts.filter(p => p.analysis.category !== 'noise' || /reset|quota|limit/i.test(p.text))
    .slice(0, 8);
  if (!batch.length) return;
  try {
    const results = await analyzeBatch({
      apiKey: LLM_API_KEY, model: LLM_MODEL, baseUrl: LLM_BASE_URL || 'https://api.openai.com/v1',
      posts: batch, context: { ...forecast, now },
    });
    if (!results.length) throw new Error('未得到有效分类');
    for (const result of results) {
      const post = batch.find(p => p.id === result.id);
      if (!post) continue;
      const a = post.analysis;
      if (a.category !== 'landed') {
        a.category = result.category;
        a.short = CATEGORY_META[a.category].short;
      }
      a.by = 'llm';
      a.llm = result;
    }
    console.log('AI 已分析', results.length, '条');
  } catch (error) {
    console.warn('AI 分析失败，本轮使用规则分类', error.message);
  }
}

function shouldNotify({ channel, analysis }) {
  const { category, llm } = analysis;
  if (['incident', 'policy'].includes(category)) return false;
  return ['landed', 'announced', 'grant'].includes(category)
    || (category === 'rumor' && channel !== 'x')
    || (llm?.isSignal && llm.p24 >= threshold);
}

async function notify(state, forecast, now) {
  const posts = Object.values(state.posts);
  const pending = posts.filter(p => p.pending)
    .sort((a, b) => Number(b.channel === 'x') - Number(a.channel === 'x')
      || b.analysis.score - a.analysis.score);
  let sent = 0;
  for (const post of pending) {
    const category = post.analysis.category;
    if (post.channel !== 'x' && now - state.lastSent[category] < 8 * HOUR) {
      delete post.pending;
      continue;
    }
    if (sent >= 6) break;
    const content = push.buildPostMessage(post, forecast);
    const title = content.split('\n')[0].replace(/^##\s*/, '');
    await push.send(title, content, post.url);
    delete post.pending;
    if (post.channel === 'x') state.lastSent[category] = now;
    sent++;
    saveState(state);
  }
  console.log('已提交推送', sent, '条');
  const today = time.bjDateKey(now);
  if (time.bjMinutes(now) >= 540 && state.lastDigestDate !== today) {
    const recentPosts = posts.filter(p => !['noise', 'incident'].includes(p.analysis.category))
      .filter(p => now - Date.parse(p.publishedAt) <= 24 * HOUR)
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    const content = push.buildDigestMessage({ forecast, recentPosts, activeAnnouncement: forecast.activeAnnouncement, now });
    await push.send('Codex 重置雷达 · 每日简报', content, 'https://codex-reset.com/');
    state.lastDigestDate = today;
    console.log('已提交每日简报');
  }
}

async function main() {
  if (process.argv.includes('--test-push')) {
    const mode = process.env.PUSH_TEST_MODE?.trim() || 'auto';
    await push.send('Codex 重置雷达 · 测试', push.buildTestMessage(Date.now()), undefined, mode);
    console.log('测试消息已受理，请查看微信');
    return;
  }

  const state = loadState();
  const firstRun = !state.startedAt;
  const now = Date.now();
  const data = await collect();
  const trackerDown = !data.feed && !data.timeline?.length;
  if (trackerDown && (firstRun || ![data.bing, data.google, data.wechat].some(items => items?.length))) {
    throw new Error('主数据源不可用，无法初始化或获取有效更新，保留原状态');
  }
  for (const [id, post] of Object.entries(state.posts)) {
    if (now - Date.parse(post.publishedAt) > 48 * HOUR) delete state.posts[id];
  }
  const fresh = ingest(state, data, now);
  const forecast = forecastFor(state, now);
  console.log('新增', fresh.length, '条，上次重置信号', time.fmtBJ(forecast.lastResetAt, 'full'));
  console.log('历史估算 24h', Math.round(forecast.p24 * 100) + '%，48h', Math.round(forecast.p48 * 100) + '%');
  if (firstRun) {
    state.startedAt = now;
    console.log('已建立基线，跳过历史消息和首次简报');
  } else {
    await analyzeNew(fresh, forecast, now);
    for (const post of fresh) {
      if (shouldNotify(post)) post.pending = true;
    }
  }
  if (!push.ready) console.warn('未配置可用推送通道，仅记录和输出日志');
  saveState(state);
  if (push.ready && !firstRun) {
    await notify(state, forecast, now);
    saveState(state);
  }
  if (trackerDown) throw new Error('两个主接口均不可用，本轮仅处理了媒体来源');
}

main().catch(error => {
  console.error('运行失败', error.message);
  process.exitCode = 1;
});
