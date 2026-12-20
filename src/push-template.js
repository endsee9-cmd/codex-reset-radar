'use strict';

// PushPlus HTML 推送模板：把雷达的 Markdown 文案渲染成一张适配微信内嵌网页的卡片。
// 只用内联样式，不依赖外部图片/字体，公众号和 App 内置浏览器都能正常显示。
// 适配精简版消息结构：
//   ## 标题
//   > **来源**：codex-reset.com · 重置雷达
//   > **帖子**：正文            （单条）
//   - 正文1 / - 正文2           （多条，最多两条）
//   > **时间**：... + 普通段落  （测试消息）

const FONT =
  "-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei','Helvetica Neue',Arial,sans-serif";

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeUrl(url) {
  return /^https?:\/\//i.test(String(url || '')) ? esc(url) : '#';
}

// 行内：**加粗**、`代码`
function inline(text) {
  let s = esc(text);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong style="color:#111827;font-weight:700">$1</strong>');
  s = s.replace(/`([^`]+)`/g, '<code style="background:#f1f5f9;border-radius:4px;padding:1px 5px;font-size:13px;color:#be123c">$1</code>');
  return s;
}

/**
 * @param {{title?: string, content: string, link?: string, now?: number}} msg
 * @returns {string} 完整 HTML 文档
 */
function renderPushHtml({ title = '', content = '', link = '', now = Date.now() }) {
  const lines = String(content).split(/\r?\n/);
  let heading = title || 'Codex 重置雷达';
  let headingSeen = false;
  const meta = []; // {label, value}
  const posts = []; // 帖子正文
  const notes = [];
  const paragraphs = [];
  let button = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      if (!headingSeen) { heading = line.slice(3).trim(); headingSeen = true; }
      continue;
    }
    const linkMatch = line.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (linkMatch) { button = { label: linkMatch[1], url: linkMatch[2] }; continue; }
    if (line.startsWith('- ')) { posts.push(line.slice(2).trim()); continue; }
    const quote = line.startsWith('> ') ? line.slice(2).trim() : null;
    const body = quote === null ? line : quote;
    const m = body.match(/^\*\*(.+?)\*\*[：:]\s*(.*)$/);
    if (m) {
      if (/^(帖子|正文|原文)$/.test(m[1])) posts.push(m[2].trim());
      else meta.push({ label: m[1], value: m[2] });
      continue;
    }
    if (quote !== null) notes.push(quote);
    else paragraphs.push(line);
  }

  const isTest = /测试/.test(heading);
  const accentColor = isTest ? '#2563eb' : '#dc2626';
  const postBg = isTest ? '#eff6ff' : '#fff7f6';
  const gradient = isTest
    ? 'linear-gradient(135deg,#1d4ed8 0%,#3b82f6 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%)';

  const bj = new Date(now + 8 * 3600_000);
  const pad = n => String(n).padStart(2, '0');
  const footerTime = `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())} ${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}`;

  const metaHtml = meta.length
    ? `<div style="margin:0 0 14px;font-size:13px;line-height:22px;color:#64748b">` +
      meta.map(item => `<span style="color:#94a3b8">${esc(item.label)}</span>　<span style="color:#334155;font-weight:500">${inline(item.value)}</span>`).join('　·　') +
      `</div>`
    : '';

  const postsHtml = posts.length
    ? `<div>${posts.map((text, i) => {
        const tag = posts.length > 1
          ? `<div style="margin-bottom:8px;font-size:11px;font-weight:700;letter-spacing:1.5px;color:${accentColor}">POST ${pad(i + 1)}</div>`
          : '';
        return (
          `<div style="margin-top:${i === 0 ? 0 : 12}px;padding:14px 16px;background:${postBg};border-left:4px solid ${accentColor};border-radius:2px 12px 12px 2px">` +
          tag +
          `<div style="font-size:16px;line-height:28px;color:#111827;word-break:break-word">${inline(text)}</div>` +
          `</div>`
        );
      }).join('')}</div>`
    : '';

  const noteHtml = notes.map(n => `<p style="margin:12px 0 0;font-size:13px;line-height:21px;color:#6b7280">${inline(n)}</p>`).join('');
  const paraHtml = paragraphs.map(p => `<p style="margin:14px 0 0;font-size:15px;line-height:26px;color:#374151">${inline(p)}</p>`).join('');

  const target = button || (link ? { label: '查看详情', url: link } : null);
  const radarLink = target && /codex-reset\.com/i.test(target.url);
  const buttonLabel = target ? (radarLink ? '打开重置雷达看实时标注' : target.label) : '';
  const buttonHtml = target
    ? `<div style="margin:22px 0 2px"><a href="${safeUrl(target.url)}" style="display:block;padding:13px 18px;background:${accentColor};color:#ffffff;font-size:15px;font-weight:600;text-align:center;text-decoration:none;border-radius:10px;letter-spacing:0.5px">${esc(buttonLabel)} →</a></div>`
    : '';

  const bodyHtml = [metaHtml, postsHtml, noteHtml, paraHtml, buttonHtml].filter(Boolean).join('\n      ');

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#eef2f7;-webkit-text-size-adjust:100%">
<div style="max-width:640px;margin:0 auto;padding:16px 12px;font-family:${FONT}">
  <div style="border-radius:16px;overflow:hidden;box-shadow:0 6px 20px rgba(15,23,42,0.12);background:#ffffff">
    <div style="padding:22px 22px 20px;background:${gradient}">
      <div style="font-size:11px;letter-spacing:2px;color:rgba(255,255,255,0.65);font-weight:600">CODEX RESET RADAR</div>
      <div style="margin-top:8px;font-size:21px;line-height:29px;color:#ffffff;font-weight:700">${esc(heading)}</div>
      <div style="margin-top:10px"><span style="display:inline-block;width:36px;height:3px;border-radius:2px;background:${isTest ? '#93c5fd' : '#f87171'}"></span></div>
    </div>
    <div style="padding:20px 22px 22px">
      ${bodyHtml}
    </div>
    <div style="padding:14px 22px;background:#f8fafc;border-top:1px solid #e5e7eb;font-size:12px;line-height:19px;color:#94a3b8">
      监控来源：codex-reset.com · 重置雷达（按页面上的“重置”标签筛选）<br>
      生成于 ${footerTime}（北京时间）
    </div>
  </div>
</div>
</body></html>`;
}

module.exports = { renderPushHtml };
