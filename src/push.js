'use strict';

const { renderPushHtml } = require('./push-template');

function cutBytes(str, maxBytes) {
  if (Buffer.byteLength(str, 'utf8') <= maxBytes) return str;
  let s = str;
  while (Buffer.byteLength(s, 'utf8') > maxBytes - 3) s = s.slice(0, -1);
  return s + '…';
}

function buildPostMessage(title, posts) {
  const lines = ['## ' + title, '> **来源**：codex-reset.com · 重置雷达'];
  for (const post of posts) {
    const prefix = posts.length === 1 ? '> **帖子**：' : '- ';
    lines.push(prefix + cutBytes(post.text, 15000 / posts.length));
  }
  return lines.join('\n');
}

function buildTestMessage(now) {
  const time = new Date(now).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  return [
    '## Codex 重置雷达 · 推送测试',
    '> **时间**：' + time + '（北京时间）',
    '雷达页面出现新标注“重置”的帖子时，你会收到页面正文和雷达链接。',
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
  buildPostMessage,
  buildTestMessage,
};
