'use strict';

const U = require('./util');
const { renderPushHtml } = require('./push-template');

function cutBytes(str, maxBytes) {
  if (Buffer.byteLength(str, 'utf8') <= maxBytes) return str;
  let s = str;
  while (Buffer.byteLength(s, 'utf8') > maxBytes - 3) s = s.slice(0, -1);
  return s + '…';
}

function cleanInline(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/[<>]/g, '')
    .trim();
}

function pct(p) {
  return Math.round((Number(p) || 0) * 100) + '%';
}

const TITLES = {
  landed: 'Codex 额度重置信号',
  announced: 'Codex 重置预告',
  grant: 'Codex 重置卡 / 额外额度',
  policy: 'Codex 额度规则变化',
  incident: 'Codex 服务状态',
  rumor: 'Codex 重置相关爆料',
  noise: 'Codex 重置雷达信号',
};

function buildPostMessage(post, forecast) {
  const a = post.analysis || {};
  const lines = [];
  lines.push(`## ${TITLES[a.category] || TITLES.noise}`);
  const src = cleanInline(post.sourceName + (post.author && post.author !== post.sourceName ? ' · ' + post.author : ''));
  lines.push(`> **来源**：${src}`);
  lines.push(`> **时间**：${U.fmtBJ(post.publishedAt, 'full')}（北京时间）`);
  const body = cleanInline(post.text || post.title);
  if (body) lines.push(`> **原文**：${U.truncate(body, 170)}`);
  lines.push('');

  if (a.by === 'llm' && a.llm) {
    const l = a.llm;
    if (l.summary) lines.push(`**AI 研判**：${cleanInline(l.summary)}`);
    lines.push(`**重置概率**：未来 24h ${l.p24}% · 48h ${l.p48}%（AI 评估）`);
    if (l.aiWindow) lines.push(`**预计窗口**：${cleanInline(l.aiWindow)}`);
    if (l.reasoning) lines.push(`> 依据：${cleanInline(l.reasoning)}`);
  } else if (a.window && a.window.label) {
    lines.push(`**预计窗口**：${a.window.label}`);
  }

  if (a.category === 'landed' && forecast) {
    lines.push('');
    lines.push(
      `**下次重置预测**：24h ${pct(forecast.p24)} · 48h ${pct(forecast.p48)}` +
        (forecast.peak ? ` · 高概率时段 ${forecast.peak.label}` : '')
    );
  }
  if (post.url) lines.push(`\n[查看原文](${post.url})`);
  return cutBytes(lines.join('\n'), 3900);
}

function buildDigestMessage({ forecast, recentPosts, activeAnnouncement, now }) {
  const lines = [];
  lines.push('## Codex 重置雷达 · 每日简报');
  lines.push(`> **生成时间**：${U.fmtBJ(now, 'full')}（北京时间）`);

  if (forecast.lastResetAt) {
    const elapsed = now - new Date(forecast.lastResetAt).getTime();
    lines.push(`> **上次重置**：${U.fmtBJ(forecast.lastResetAt, 'datetime')}（北京时间）· 距今 ${U.humanDuration(elapsed)}`);
  } else {
    lines.push('> **上次重置**：暂无记录');
  }
  lines.push(
    `> **节奏**：近 30 天 ${forecast.count30} 次 · 平均间隔 ${forecast.avg30 != null ? forecast.avg30 + ' 天' : '--'} · ${forecast.rhythmLabel}`
  );
  lines.push('');
  lines.push(`**未来重置概率**：24h ${pct(forecast.p24)} · 48h ${pct(forecast.p48)}`);
  if (forecast.peak) lines.push(`**高概率时段**：${forecast.peak.label}（北京时间）`);
  if (forecast.expectedNextAt) {
    lines.push(`**按节奏推算**：下一次约 ${U.fmtBJ(forecast.expectedNextAt, 'datetime')}（北京时间）`);
  }
  if (forecast.boostNote) lines.push(`**提示**：${cleanInline(forecast.boostNote)}`);
  if (activeAnnouncement && activeAnnouncement.summary) {
    lines.push('');
    lines.push(`**官方预告**：${U.truncate(cleanInline(activeAnnouncement.summary), 120)}`);
    if (activeAnnouncement.window && activeAnnouncement.window.label) {
      lines.push(`**预计窗口**：${activeAnnouncement.window.label}`);
    }
  }
  lines.push('');
  const items = (recentPosts || []).slice(0, 3);
  if (items.length) {
    lines.push(`**近 24 小时信号（${recentPosts.length} 条）**`);
    for (const p of items) {
      const tag = (p.analysis && p.analysis.short) || '动态';
      lines.push(`- [${tag}] ${U.truncate(cleanInline(p.title || p.text), 42)}（${cleanInline(p.sourceName)}）`);
    }
  } else {
    lines.push('**近 24 小时**：暂无新的重置信号');
  }
  return cutBytes(lines.join('\n'), 3900);
}

function buildTestMessage(now) {
  return [
    '## Codex 重置雷达 · 推送测试',
    '> 如果你在微信收到这条消息，说明推送通道已经配置成功。',
    `> **时间**：${U.fmtBJ(now, 'full')}（北京时间）`,
    '',
    '之后一旦监控到 Codex 额度重置、官方预告，或 AI 研判重置概率超过阈值，就会第一时间推送到这里。',
  ].join('\n');
}

const wechat = {
  appId: process.env.WECHAT_APP_ID?.trim(),
  secret: process.env.WECHAT_APP_SECRET?.trim(),
  openId: process.env.WECHAT_OPEN_ID?.trim(),
  templateId: process.env.WECHAT_TEMPLATE_ID?.trim(),
};
const pushPlusToken = process.env.PUSHPLUS_TOKEN?.trim();
const primary = process.env.PUSH_PRIMARY?.trim().toLowerCase() || 'wechat';
const channels = { wechat: sendWechat, pushplus: sendPushPlus };
const order = primary === 'pushplus' ? ['pushplus', 'wechat'] : ['wechat', 'pushplus'];
const configured = {
  wechat: Object.values(wechat).every(Boolean),
  pushplus: Boolean(pushPlusToken),
};
const available = order.filter(name => configured[name]);
if (!Object.hasOwn(channels, primary)) console.warn('PUSH_PRIMARY 无效，默认优先使用 wechat');
if (!configured.wechat && Object.values(wechat).some(Boolean)) {
  console.warn('微信测试号的四项配置未填全，跳过该通道');
}

// Never include request URLs or provider response bodies in logs (credentials).
async function wechatRequest(url, body) {
  const options = { signal: AbortSignal.timeout(12000), redirect: 'error' };
  if (body) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const res = await fetch(url, options);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

let accessToken;
let templateFields;
async function getAccessToken() {
  if (!accessToken) {
    const query = new URLSearchParams({
      grant_type: 'client_credential', appid: wechat.appId, secret: wechat.secret,
    });
    const auth = await wechatRequest('https://api.weixin.qq.com/cgi-bin/token?' + query);
    if (!auth?.access_token) throw new Error('微信鉴权失败，错误码 ' + Number(auth?.errcode));
    accessToken = auth.access_token;
  }
  return accessToken;
}

// 读取模板正文里的 {{字段.DATA}}，兼容“消息”模板和天气模板等任意字段
async function getTemplateFields(token) {
  if (templateFields) return templateFields;
  try {
    const res = await wechatRequest(
      'https://api.weixin.qq.com/cgi-bin/template/get_all_private_template?access_token=' +
        encodeURIComponent(token)
    );
    const tpl = (res?.template_list || []).find(t => t.template_id === wechat.templateId);
    if (!tpl) throw new Error('模板列表中没有该模板');
    const fields = [...String(tpl.content || '').matchAll(/\{\{\s*([\w.]+?)\s*(?:\.DATA)?\s*\}\}/g)]
      .map(m => m[1]);
    // 模板正文没有任何占位符时按静态模板发送（data 传空对象）
    templateFields = [...new Set(fields)];
  } catch (error) {
    console.warn('读取模板字段失败，按 message 模板发送', error.message);
    templateFields = ['message'];
  }
  return templateFields;
}

function buildTemplateData(fields, title, text) {
  const body = cutBytes(text || title, 1800);
  if (!fields.length) return {};
  if (fields.includes('message')) return { message: { value: body } };
  const bj = new Date(Date.now() + 8 * 3600_000);
  const pad = n => String(n).padStart(2, '0');
  const values = {
    date: `${bj.getUTCFullYear()}年${pad(bj.getUTCMonth() + 1)}月${pad(bj.getUTCDate())}日`,
    region: 'Codex 重置雷达',
    weather: title,
    temperature: '—',
    temp: '—',
    wind_dir: '—',
    today_note: body,
  };
  const data = {};
  const hasLongField = fields.some(f => f === 'today_note' || f === 'content' || f === 'note' || f === 'remark');
  fields.forEach((field, i) => {
    let value = values[field];
    if (value === undefined) {
      // 未知模板：把正文塞进最后一个字段，其余用占位符
      value = !hasLongField && i === fields.length - 1 ? body : '—';
    }
    data[field] = { value: cutBytes(String(value), 1800) };
  });
  return data;
}

async function sendWechat(title, content, link) {
  const text = content.replace(/\n\[查看原文\]\([^\n]*\)$/, '')
    .replace(/^(?:## |>\s*)/gm, '').replaceAll('**', '').trim();
  const fields = await getTemplateFields(await getAccessToken());

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken();
    const payload = {
      touser: wechat.openId,
      template_id: wechat.templateId,
      data: buildTemplateData(fields, title, text),
    };
    if (link && /^https?:\/\//i.test(link)) payload.url = link;
    const url = 'https://api.weixin.qq.com/cgi-bin/message/template/send?access_token=';
    const result = await wechatRequest(url + encodeURIComponent(token), payload);
    if (result?.errcode === 0 || result?.errcode === '0') return;
    const code = Number(result?.errcode);
    if (attempt === 0 && [40001, 40014, 42001].includes(code)) {
      accessToken = undefined;
      continue;
    }
    throw new Error('微信发送失败，错误码 ' + code);
  }
}

async function send(title, content, link, mode = 'auto') {
  if (!['auto', 'wechat', 'pushplus', 'failover'].includes(mode)) {
    throw new Error('未知的推送测试模式');
  }
  if (!available.length) throw new Error('请配置微信测试号的四项 Secrets 或 PUSHPLUS_TOKEN');
  if (mode === 'failover' && available.length !== 2) {
    throw new Error('模拟切换需要同时配置微信测试号和 PushPlus');
  }
  const single = mode === 'wechat' || mode === 'pushplus';
  if (single && !configured[mode]) throw new Error(mode + ' 配置不完整');
  for (const name of single ? [mode] : available) {
    try {
      if (mode === 'failover' && name === order[0]) {
        throw new Error('模拟首选通道失败，跳过真实请求');
      }
      await channels[name](title, content, link);
      console.log(name, '已受理消息');
      return;
    } catch (error) {
      const reason = /^(模拟首选通道失败|HTTP |微信鉴权失败|微信发送失败|PushPlus )/.test(error.message)
        ? error.message : error.name;
      console.warn(name, '推送失败', reason);
    }
  }
  throw new Error(single ? mode + ' 单通道测试失败' : '所有尝试的推送通道均失败');
}

async function sendPushPlus(title, content, link) {
  let payload = { template: 'markdown', content: cutBytes(content, 18000) };
  try {
    const html = renderPushHtml({ title, content, link });
    if (Buffer.byteLength(html) <= 18000) payload = { template: 'html', content: html };
    else console.warn('推送模板超出长度限制，改用 markdown 发送');
  } catch (error) {
    console.warn('推送模板渲染失败，改用 markdown 发送', error.message);
  }
  const res = await fetch('https://www.pushplus.plus/send', {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: pushPlusToken, title, ...payload }),
    signal: AbortSignal.timeout(12000),
  });
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch (_) {}
  if (!res.ok) throw new Error(`PushPlus 接口 HTTP ${res.status}`);
  if (!data) throw new Error(`PushPlus 返回异常`);
  if (Number(data.code) !== 200) throw new Error(`PushPlus 返回错误 ${data.code}`);
  return data;
}

module.exports = {
  send,
  ready: available.length > 0,
  buildPostMessage,
  buildDigestMessage,
  buildTestMessage,
};
