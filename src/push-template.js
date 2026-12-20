'use strict';

// PushPlus HTML 推送模板：把雷达的 Markdown 文案渲染成一张适配微信内嵌网页的卡片。
// 只用内联样式，不依赖外部图片/字体，公众号和 App 内置浏览器都能正常显示。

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

// 行内：**加粗**、[文字](链接)、`代码`
function inline(text) {
  let s = esc(text);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong style="color:#111827;font-weight:700">$1</strong>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) =>
    `<a href="${safeUrl(url)}" style="color:#2563eb;text-decoration:none;border-bottom:1px solid #bfdbfe">${label}</a>`);
  s = s.replace(/`([^`]+)`/g, '<code style="background:#f3f4f6;border-radius:4px;padding:1px 5px;font-size:13px;color:#be123c">$1</code>');
  return s;
}

function labelRow(label, value, accent) {
  const color = accent ? '#dc2626' : '#111827';
  return (
    `<tr>` +
    `<td style="padding:8px 0;vertical-align:top;width:96px;font-size:13px;line-height:20px;color:#6b7280;white-space:nowrap">${esc(label)}</td>` +
    `<td style="padding:8px 0;vertical-align:top;font-size:15px;line-height:22px;color:${color};font-weight:${accent ? 700 : 500}">${value}</td>` +
    `</tr>`
  );
}

/**
 * @param {{title?: string, content: string, link?: string, now?: number}} msg
 * @returns {string} 完整 HTML 文档
 */
function renderPushHtml({ title = '', content = '', link = '', now = Date.now() }) {
  const lines = String(content).split(/\r?\n/);
  let heading = title || 'Codex 重置雷达';
  let headingSeen = false;
  const rows = []; // {label, value, accent}
  const notes = [];
  const bullets = [];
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
    if (line.startsWith('- ')) { bullets.push(line.slice(2).trim()); continue; }
    const quote = line.startsWith('> ') ? line.slice(2).trim() : null;
    if (quote !== null) {
      const m = quote.match(/^\*\*(.+?)\*\*[：:]\s*(.*)$/);
      if (m) rows.push({ label: m[1], value: m[2], accent: false });
      else notes.push(quote);
      continue;
    }
    const m = line.match(/^\*\*(.+?)\*\*[：:]\s*(.*)$/);
    if (m) {
      const accent = /概率|窗口|研判/.test(m[1]);
      rows.push({ label: m[1], value: m[2], accent });
      continue;
    }
    paragraphs.push(line);
  }

  const isTest = /测试/.test(heading);
  const accentColor = isTest ? '#2563eb' : '#dc2626';
  const gradient = isTest
    ? 'linear-gradient(135deg,#1d4ed8 0%,#3b82f6 100%)'
    : 'linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%)';

  const bj = new Date(now + 8 * 3600_000);
  const pad = n => String(n).padStart(2, '0');
  const footerTime = `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())} ${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}`;

  const rowHtml = rows.map(r => labelRow(r.label, inline(r.value), r.accent)).join('');
  const noteHtml = notes.map(n => `<p style="margin:10px 0 0;font-size:13px;line-height:21px;color:#6b7280">${inline(n)}</p>`).join('');
  const bulletHtml = bullets.length
    ? `<div style="margin:14px 0 0;padding:12px 14px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:10px">` +
      bullets.map(b => `<div style="margin:6px 0;font-size:14px;line-height:21px;color:#374151"><span style="color:${accentColor};margin-right:6px">•</span>${inline(b)}</div>`).join('') +
      `</div>`
    : '';
  const paraHtml = paragraphs.map(p => `<p style="margin:12px 0 0;font-size:14px;line-height:23px;color:#374151">${inline(p)}</p>`).join('');
  const target = button || (link ? { label: '查看详情', url: link } : null);
  const buttonHtml = target
    ? `<div style="margin:20px 0 4px"><a href="${safeUrl(target.url)}" style="display:inline-block;padding:10px 22px;background:${accentColor};color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px">${esc(target.label)}</a></div>`
    : '';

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
    <div style="padding:8px 22px 22px">
      ${rowHtml ? `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">${rowHtml}</table>` : ''}
      ${noteHtml}${paraHtml}${bulletHtml}${buttonHtml}
    </div>
    <div style="padding:14px 22px;background:#f8fafc;border-top:1px solid #e5e7eb;font-size:12px;line-height:19px;color:#94a3b8">
      监控来源：codex-reset.com 时间线 · Tibo @thsottiaux<br>
      概率来自历史统计与 AI 研判，仅供参考 · 生成于 ${footerTime}（北京时间）
    </div>
  </div>
</div>
</body></html>`;
}

module.exports = { renderPushHtml };
