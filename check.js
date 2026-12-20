'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { fetchResetPosts, RADAR_URL } = require('./src/sources');
const push = require('./src/push');

const file = path.resolve('data/state.json');

function loadSeen() {
  if (!fs.existsSync(file)) return null;
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(state.resetIds) && state.resetIds.every(id => typeof id === 'string' && /^\d+$/.test(id))) {
    return new Set(state.resetIds);
  }
  // The old classifier tracked all tweets, regardless of their visible tags.
  if (state.startedAt && state.posts && state.events) return null;
  throw new Error('状态文件格式错误，请检查 radar-state 分支');
}

function saveSeen(ids) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify({ resetIds: [...ids] }, null, 2) + '\n');
  fs.renameSync(file + '.tmp', file);
}

async function main() {
  if (process.argv.includes('--test-push')) {
    const mode = process.env.PUSH_TEST_MODE?.trim() || 'auto';
    await push.send('Codex 重置雷达 · 测试', push.buildTestMessage(Date.now()), undefined, mode);
    console.log('测试消息已受理，请查看微信');
    return;
  }

  const seen = loadSeen();
  const marked = await fetchResetPosts();
  if (!seen) {
    saveSeen(marked.map(post => post.id));
    console.log('已建立基线，跳过当前页面的历史重置帖');
    return;
  }

  const unseen = marked.filter(post => !seen.has(post.id));
  if (!unseen.length) {
    console.log('没有新标注“重置”的推文，保持静默');
    return;
  }

  // The radar lists newest cards first. A tag can be added long after publication.
  const fresh = unseen.slice(0, 2);
  const title = fresh.length === 1 ? 'Codex 雷达 · 重置' : 'Codex 雷达 · 重置（' + fresh.length + ' 条）';
  await push.send(title, push.buildPostMessage(title, fresh), RADAR_URL);
  // Older posts in this batch must not fill a later notification.
  for (const post of unseen) seen.add(post.id);
  saveSeen(seen);
  console.log('已发送', fresh.length, '条新标记推文');
}

main().catch(error => {
  console.error('运行失败', error.message);
  process.exitCode = 1;
});
