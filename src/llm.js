'use strict';

const U = require('./util');

const ALLOWED = new Set(['landed', 'announced', 'grant', 'policy', 'incident', 'rumor', 'noise']);

const SYSTEM_PROMPT = `你是「Codex 重置雷达」的研判分析员。背景：OpenAI 的 Codex / ChatGPT Work 负责人 Tibo（@thsottiaux）会不定期宣布并发放"使用额度重置"（rate limit reset），作为福利、补偿或庆祝。用户想第一时间知道：什么时候会重置、是否已经重置、现在值不值得等。
输入是最近抓到的帖子：X 推文原文、科技媒体/公众号文章的标题和摘要、OpenAI 状态页事件。请逐条判断，并只输出 JSON。

字段要求：
- id: 原样返回输入里的 id
- category: 只能取 landed（已确认重置到账）/ announced（官方预告或承诺未来重置）/ grant（发放重置卡、额外重置次数、可存储重置）/ policy（额度规则调整，如 5 小时限额、周限额、共用额度）/ incident（服务故障或宕机）/ rumor（传闻、猜测、未经证实的爆料、媒体分析）/ noise（与重置无关）
- is_reset_signal: 布尔值，是否与"Codex 额度重置"直接相关
- probability_24h / probability_48h: 0-100 的整数。含义：从现在起 24 / 48 小时内，会发生一次 Codex 额度重置（到账，或官方明确宣布即将到账）的概率。判断依据：官方明确给出时间窗口且落在范围内 → 75-95；官方说"马上/几小时内/明天"但没给具体时刻 → 55-80；已确认到账的消息本身不提高未来概率，回到基准；媒体转述官方预告可参考官方口径；纯传闻/猜测 → 25-50；与重置无关 → 5-15。已到账的确认帖如果没有任何"还会有下一次"的暗示，24h 概率给基准 5-20。
- expected_window: 若帖子给出明确重置时间窗口，用一句话写成北京时间，如 "12月21日 08:00 前"；没有则 null
- summary_zh: 不超过 50 字的中文摘要，说明这条帖子说了什么
- reasoning: 不超过 60 字的中文理由，说明分类和概率的依据
- confidence: 0-100 的整数，表示你对该判断的把握

注意：
1. 区分"预告"和"已到账"：landing / will reset / 将重置 / 预告 / 即将 / 未来 N 小时内 → announced；landed / back to 100% / 已重置 / 重置完成 / 重置到账 → landed。
2. "赠送重置卡 / 额外一次重置 / 可储存重置" → grant，不是 landed。
3. 媒体文章可能是旧闻或标题党，按内容判断，不要因为标题里有"重置"就给高概率。
4. 严格输出 JSON 对象：{"results":[...]}，不要输出任何其他文字。`;

function endpointOf(baseUrl) {
  let b = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!b) return '';
  if (/\/chat\/completions$/i.test(b)) return b;
  if (/\/v\d+$/i.test(b)) return b + '/chat/completions';
  return b + '/v1/chat/completions';
}

function parseJsonLoose(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(s);
  } catch (_) {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(s.slice(start, end + 1));
    } catch (_) {}
  }
  return null;
}

async function chatCompletion({ baseUrl, apiKey, model, messages, useJsonFormat = true, timeoutMs = 45000 }) {
  const endpoint = endpointOf(baseUrl);
  if (!endpoint) throw new Error('LLM 接口地址为空');
  const body = {
    model,
    messages,
    temperature: 0.2,
    max_tokens: 1600,
  };
  if (useJsonFormat) body.response_format = { type: 'json_object' };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await res.text();
  if (!res.ok) {
    const err = new Error(`LLM 接口错误 HTTP ${res.status}`);
    err.status = res.status;
    err.body = raw;
    throw err;
  }
  const data = JSON.parse(raw);
  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) throw new Error('LLM 返回内容为空');
  return content;
}

/**
 * Analyze a batch of posts with an OpenAI-compatible chat completions API.
 * Returns array of normalized results (may be shorter than input).
 */
async function analyzeBatch({ baseUrl, apiKey, model, posts, context }) {
  if (!posts.length) return [];
  const compact = posts.map((p) => ({
    id: p.id,
    source: p.sourceName,
    channel: p.channel,
    published_bj: U.fmtBJ(p.publishedAt, 'iso'),
    text: U.truncate(p.text || p.title, 520),
  }));
  const userPayload = {
    now_bj: U.fmtBJ(context.now, 'iso'),
    last_reset_bj: context.lastResetAt ? U.fmtBJ(context.lastResetAt, 'iso') : null,
    resets_last_30d: context.count30,
    recent_reset_times_bj: context.recentResets || [],
    active_announcement: context.activeAnnouncement || null,
    posts: compact,
  };
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(userPayload) },
  ];
  let content;
  try {
    content = await chatCompletion({ baseUrl, apiKey, model, messages, useJsonFormat: true });
  } catch (e) {
    // Some OpenAI-compatible providers do not support response_format.
    if (e.status === 400 && /response_format|json_object/i.test(e.body || '')) {
      content = await chatCompletion({ baseUrl, apiKey, model, messages, useJsonFormat: false });
    } else {
      throw e;
    }
  }
  const parsed = parseJsonLoose(content);
  const list = parsed && Array.isArray(parsed.results) ? parsed.results : Array.isArray(parsed) ? parsed : [];
  const out = [];
  for (const r of list) {
    if (!r || !r.id) continue;
    const category = ALLOWED.has(String(r.category || '').toLowerCase()) ? String(r.category).toLowerCase() : 'noise';
    const num = (v, lo, hi, dflt) => {
      const n = Number(v);
      return Number.isFinite(n) ? U.clamp(Math.round(n), lo, hi) : dflt;
    };
    out.push({
      id: String(r.id),
      category,
      isSignal: !!r.is_reset_signal,
      p24: num(r.probability_24h, 0, 100, 10),
      p48: num(r.probability_48h, 0, 100, 20),
      aiWindow: r.expected_window ? String(r.expected_window).slice(0, 60) : null,
      summary: String(r.summary_zh || '').slice(0, 120),
      reasoning: String(r.reasoning || '').slice(0, 160),
      confidence: num(r.confidence, 0, 100, 60),
    });
  }
  return out;
}

module.exports = { analyzeBatch };
