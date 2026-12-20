# Codex 重置雷达 · GitHub Actions 版

每小时第 7、37 分钟检查一次公开的 Codex 重置消息，识别重置、预告和额外额度。默认优先用微信公众平台测试号，失败时自动改用 PushPlus。北京时间 09:00 后的首次常规检查会发送当天简报。GitHub 定时任务可能延迟。

仅从 [codex-reset.com](https://codex-reset.com) 读取两个接口：`/api/timeline` 提供重置和额度记录，`/api/feed` 提供 [Tibo（@thsottiaux）](https://x.com/thsottiaux) 的 X 动态。两者都依赖该网站的更新。程序只读取公开消息，个人剩余额度请在自己的账号里查看。24/48 小时概率来自历史统计和预告，仅供参考。

## 部署

1. 建一个空的 GitHub 仓库。解压后在含 `check.js` 的目录打开终端，把下面的仓库地址换成自己的地址再执行。工作流必须位于默认分支根目录下的 `.github/workflows/`。
   
   ```bash
   git init -b main
   git add .github .gitignore .gitattributes check.js src README.md
   git commit -m "Add Codex reset radar"
   git remote add origin https://github.com/你的用户名/codex-reset-radar.git
   git push -u origin main
   ```

2. 按下表在仓库 **Settings → Secrets and variables → Actions → Secrets** 添加凭据。两条通道都配置好即可自动切换。
3. 按下方“测试推送”逐项检查，再取消测试勾选，运行一次常规检查。首次常规运行只建立基线，跳过历史消息和本轮简报。确认日志显示“已建立基线”并生成 `radar-state` 分支。若定时任务已先完成初始化，后续运行会直接检查新消息。

## 微信双通道

微信测试号用法参考技术爬爬虾的 [FreeWechatPush](https://github.com/tech-shrimp/FreeWechatPush/)。扫码登录[微信公众平台测试号](https://mp.weixin.qq.com/debug/cgi-bin/sandbox?t=sandbox/login)，用接收消息的微信关注测试号，再新增测试模板。标题可填“Codex 重置雷达”，内容复制下面这一行。

```text
消息：{{message.DATA}}
```

| Actions Secret | 从哪里获取 |
| --- | --- |
| `WECHAT_APP_ID` | 测试号信息中的 appID |
| `WECHAT_APP_SECRET` | 同一测试号的 appsecret |
| `WECHAT_OPEN_ID` | 用户列表中接收人的微信号（OpenID） |
| `WECHAT_TEMPLATE_ID` | 上述测试模板的模板 ID |
| `PUSHPLUS_TOKEN` | [PushPlus](https://www.pushplus.plus/) 的一对一推送 Token |

在同一页面的 **Variables** 中设置 `PUSH_PRIMARY` 来选顺序。

| 值 | 优先 | 备用 |
| --- | --- | --- |
| `wechat` 或留空 | 微信测试号 | PushPlus |
| `pushplus` | PushPlus | 微信测试号 |

每条提醒、简报和测试都按上述顺序发送。跳过未配齐的通道。首选接口受理即停止，超时、网络异常或接口报错会尝试备用通道。微信令牌过期时先刷新重试一次。两边都未配置时只记录状态和日志。若接口受理后才发生超时，可能重复收到消息。接口返回成功后手机端的实际送达情况无法触发切换。

从旧版升级时保留原来的 `radar-state` 分支和 `PUSHPLUS_TOKEN`，用新版文件覆盖代码并删除旧的 `src/pushplus.js`，再补齐四个微信 Secrets 即可。

## 测试推送

在 GitHub 仓库进入 **Actions → Codex 重置雷达 → Run workflow**，选择默认分支，**勾选“仅发送一条微信测试消息”**，再从下拉框选择下面的模式。每次选一种并点击 **Run workflow**，进入本次运行的 **radar → 测试微信推送与自动切换** 查看日志，同时核对手机收到的消息。测试只运行推送步骤，跳过数据抓取、AI 和状态分支读写。

| 建议顺序 | 下拉选项 | 默认优先微信测试号时的预期结果 |
| --- | --- | --- |
| 1 | `wechat` | 只测试公众号，日志显示 `wechat 已受理消息`，微信测试号收到一条消息 |
| 2 | `pushplus` | 只测试备用通道，日志显示 `pushplus 已受理消息`，PushPlus 收到一条消息 |
| 3 | `auto` | 按正式优先级发送，公众号成功时只收到公众号消息 |
| 4 | `failover` | 模拟公众号调用失败，日志先显示“模拟首选通道失败”，再显示 `pushplus 已受理消息`，只有备用通道实际发送 |

单通道测试失败会直接报错，方便单独排查。模拟切换需要两条通道都已配置，无需改坏任何 Secret。要验证反向切换，把 `PUSH_PRIMARY` 临时改成 `pushplus`，再测 `failover`，这次应由公众号收到消息。测完把变量改回 `wechat`。优先级变量也影响定时任务。

**恢复常规检查**时取消勾选“仅发送一条微信测试消息”，下拉选项会被忽略。定时任务始终使用正常优先级。测试按钮单独运行，已启用的定时任务仍按计划执行。

### 本机测试（可选）

在装有 Node.js 24 的电脑上进入项目目录。先在当前终端环境中设置上表的凭据，GitHub Secrets 仅在云端工作流中可用。PowerShell 示例使用交互输入，密钥无需写进脚本。

```powershell
$env:WECHAT_APP_ID = Read-Host "appID"
$env:WECHAT_APP_SECRET = [Net.NetworkCredential]::new('', (Read-Host "appSecret" -AsSecureString)).Password
$env:WECHAT_OPEN_ID = Read-Host "OpenID"
$env:WECHAT_TEMPLATE_ID = Read-Host "模板 ID"
$env:PUSHPLUS_TOKEN = [Net.NetworkCredential]::new('', (Read-Host "PushPlus Token" -AsSecureString)).Password
$env:PUSH_PRIMARY = 'wechat'
$env:PUSH_TEST_MODE = 'wechat'
node check.js --test-push
```

把 `$env:PUSH_TEST_MODE` 改成 `pushplus`、`auto` 或 `failover` 后重新执行最后一行。测试结束关闭该终端即可。正式入口 `node check.js` 会忽略测试模式。

### 常见问题

- **公众号配置不完整**：检查四个 Secret 名称是否与表格一致，尤其是 `WECHAT_OPEN_ID`。凭据应放在仓库的 Actions Secrets，优先级放在 Variables。
- **公众号发送失败**：先看日志中的微信错误码。确认接收人已关注该测试号，OpenID、模板 ID 与 appID 来自同一测试号，模板正文含 `{{message.DATA}}`。
- **测试成功却只有 PushPlus 消息**：查看日志中公众号是否被跳过或报错，选择 `wechat` 单独复测。若日志显示已受理但手机未收到，请核对关注状态和接收人。

## 可选的 AI 分类

在同一设置页添加 Secret `LLM_API_KEY` 和 Variable `LLM_MODEL` 即可启用。每轮最多发送 8 条新帖和历史摘要给模型，调用失败时使用内置规则。

| Actions 变量 | 用途 |
| --- | --- |
| `LLM_BASE_URL` | 兼容 Chat Completions 的服务地址，默认 `https://api.openai.com/v1` |
| `LLM_ENABLED` | 设置为 `false` 可关闭 |
| `LLM_THRESHOLD` | AI 判断为相关信号时的 24 小时概率推送阈值，默认 `60` |

## 运行与排查

- 使用 Node.js 24，直接运行 `node check.js`。本机状态保存在已忽略的 `data/state.json`。测试推送使用 `node check.js --test-push`。
- 工作流用内置 `GITHUB_TOKEN` 创建和更新独立分支 `radar-state`，仅在状态变化时提交。若保存失败，请检查仓库是否允许 Actions 写入该分支。公开仓库中，帖子、AI 摘要和去重状态也会公开。密钥只通过环境变量读取。
- 时间线和推文按同一条动态的 ID 去重，保留最近 48 小时。每轮最多推送 6 条信号，超出的和所有通道均失败的消息会在有效期内重试。推送受理后若远端状态保存失败，下一轮可能重复发送。
- 任一接口可用即可运行。两个接口同时不可用时任务报错并保留上次状态。升级后首次成功检查会清理旧版新闻和公众号文章的待推送记录。
