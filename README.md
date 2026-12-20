# Codex 重置雷达 · GitHub Actions 版

每 2 小时检查一次公开的 Codex 重置消息，按北京时间在偶数整点的第 07 分运行（00:07、02:07、04:07……22:07），全天 12 次。GitHub 定时任务可能延迟。

脚本只读取 [Codex 今天重置了吗](https://codex-reset.com/zh/) 首页雷达列表，按卡片上实际显示的“重置”标签筛选。推送包含雷达卡片正文和雷达网页链接。网页中的帖子 ID 仅用于去重。标签可能代表预告，个人额度以自己的账户为准。

2 小时是检查间隔。首次运行或从旧版升级时，脚本记录当前已标记的帖子，跳过历史消息。之后只要帖子首次被检测到带有“重置”标签，即使发布于几天前也符合条件。按雷达页面顺序取最新两条合为一次通知，只有一条就发一条。该批次其余旧帖一并记为已处理。没有新标记时保持静默。

## 已有仓库升级

在默认分支更新工作流、入口脚本、README 和 src 目录，保留现有的 radar-state 分支。原来的 PushPlus Token 和通道设置可直接沿用。旧版的分类、预测和模型配置已移除。仅使用 PushPlus 时只需配置 PUSHPLUS_TOKEN。若两条通道均已配置，设 PUSH_PRIMARY 为 pushplus 即可优先使用 PushPlus。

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
3. 按下方“测试推送”逐项检查，再取消测试勾选，运行一次常规检查。首次常规运行只建立基线，跳过历史消息。确认日志显示“已建立基线”并生成 `radar-state` 分支。若定时任务已先完成初始化，后续运行会直接检查新消息。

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

每条提醒和手动测试都按上述顺序发送。跳过未配齐的通道。首选接口受理即停止，超时、网络异常或接口报错会尝试备用通道。微信令牌过期时先刷新重试一次。两边都未配置时，遇到新标记会报告配置缺失。若接口受理后才发生超时，可能重复收到消息。接口返回成功后手机端的实际送达情况无法触发切换。

## 测试推送

在 GitHub 仓库进入 **Actions → Codex 重置雷达 → Run workflow**，选择默认分支，**勾选“仅发送一条微信测试消息”**，再从下拉框选择下面的模式。每次选一种并点击 **Run workflow**，进入本次运行的 **radar → 测试微信推送与自动切换** 查看日志，同时核对手机收到的消息。测试只运行推送步骤，跳过数据抓取和状态分支读写。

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

## 运行与排查

- 使用 Node.js 24，直接运行 `node check.js`。本机状态保存在已忽略的 `data/state.json`。测试推送使用 `node check.js --test-push`。
- 工作流用内置 `GITHUB_TOKEN` 创建和更新独立分支 `radar-state`，仅在状态变化时提交。若保存失败，请检查仓库是否允许 Actions 写入该分支。状态文件只保存已处理的推文 ID。
- 推送接口受理后记录本批次已处理的 ID。若发送失败，下次检查会重试仍在页面上带有“重置”标签的帖子。若受理后远程写入失败，可能重复收到消息。
- 页面无法访问、帖子列表为空或标签结构异常时，任务会报错并保留原记录。只检查当次页面可见的帖子，两次检查之间短暂出现又消失的标签可能漏掉。
