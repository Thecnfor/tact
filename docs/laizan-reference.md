# `laizan` v0.1.1 逆向分析报告与 Tauri 2.0 迁移蓝本

> 来源安装包：`laizan-0.1.1-setup.exe`（188,962,980 B / 180.2 MiB，NSIS-3 Unicode + 内嵌 `app-64.7z`，`LZMA2:20 + LZMA:20 + BCJ2`）
> 应用信息：`laizan` v0.1.1（AppUserModelId `com.wubianji.laizan`，作者 `ira.huang`，主页 `github.com/GHkmmm/laizan`）
> 自我描述：「抖音自动营销工具，支持抖音首页自动浏览视频，自动评论引流获客」

## 0. 分析证据与方法（可复现）

| 项 | 值 |
| --- | --- |
| 安装包 SHA-256 | `b2577f0413ddce7163a39cb68935efbd33fce9c365364e2080c61356f29d1f10` |
| `resources/app.asar` SHA-256 | `2eebb6c72aa3f130547d47921eac2fdd9a57daabfbbd64ead22d3a961c5792b0` |
| 安装包 Authenticode | **无签名**（PE Security Directory `Size=0`） |
| 打包时间戳 | `2025-11-04 21:44–21:46`（构建产物），PE `TimeDateStamp` 为 MSVC 链接器固定值 |
| Electron | **38.1.2**（内嵌 Chromium `140.0.7339.133`） |
| Node 运行时 | 20.1（`.nvmrc`） |
| 自动化引擎 | `playwright` / `playwright-core` **1.55.1**（`@playwright/test` 依赖） |
| 分析方式 | 纯静态：`7zz` 解 NSIS → `7zz` 解 `app-64.7z` → 手工解析 ASAR 头（`uint32 ×4` + JSON 索引）还原全部 3,894 个文件 |

```bash
7zz x laizan-0.1.1-setup.exe -o out/            # NSIS 层
7zz x 'out/$PLUGINSDIR/app-64.7z' -o app/       # Electron 层
# ASAR: header = [u32=4][u32=headerSize][u32=aligned][u32=jsonLen]，之后是 jsonLen 字节 JSON 索引
python3 -c "import struct,json;f=open('app/resources/app.asar','rb');h=struct.unpack('<IIII',f.read(16));print(h)"
```

**关键结论：Electron 应用的"打包"不构成任何逆向屏障。** `app.asar` 只是「JSON 目录 + 未压缩原始字节」，30 行 Python 即可无损还原全部源码、注释与目录结构。真实体积（180 MiB）中 76% 是一个从未被引用的演示 GIF，与代码保护无关。

---

## 1. 原版技术栈与体积拆解

| 层级 | 原版选型 | 证据 |
| --- | --- | --- |
| 桌面壳 | Electron **38.1.2** + `@electron-toolkit/utils` / `preload` | 单窗口 `1280×720`，`show:false` + `ready-to-show`，`autoHideMenuBar:true`，`sandbox:false`（preload 可直连 `require`） |
| 前端框架 | Vue 3 + Vite + Pinia（6 个 store）+ `vue-router` **Hash 模式** | `createWebHashHistory()`；`auth` / `settings` / `task` / `taskDetail` / `taskHistory` / `logs` |
| UI 组件库 | Naive UI + Tailwind CSS v4（`@tailwindcss/vite`） | 暗色玻璃拟态：`bg-[#101014]/50 backdrop-blur-2xl` |
| 浏览器自动化 | `@playwright/test` 1.55.1，**拉起用户本机 Chrome**（`executablePath`），`headless:false` | 不捆绑浏览器（`.local-browsers` 为空），必须用户配置 Chrome 路径 |
| 本地持久化 | `electron-store` 10.1.0（`conf` 14.0.0）+ `localStorage` | 4 个业务键 + 1 个历史键；`localStorage` 仅存 2 个「不再提示」开关 |
| 自动更新 | `electron-updater` 6.3.9 已打包但**代码中零引用** | `app-update.yml` 为占位 `https://example.com/auto-updates`；主进程无 `autoUpdater` 调用 |
| 渲染进程 CSP | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:` | `out/renderer/index.html` |

### 体积归因（`app.asar` = 122,693,387 B；有效文件内容 121,678,531 B，差值 1,014,856 B 为 ASAR 头与对齐填充）

| 项 | 大小 | 占内容比 | 说明 |
| --- | --- | ---: | --- |
| `assets/feed-ac.gif` | 92,705,006 B | **76.2%** | **全项目零引用**的演示 GIF |
| `assets/wechat_qr_code.JPG` | 224,127 B | 0.2% | 同样零引用（疑似旧版「加微信」入口残留） |
| `node_modules/` | 26,776,439 B | 22.0% | 主要是 `playwright` 10.0 MB、`highlight.js` 5.4 MB、`jiti` 1.7 MB、`@tailwindcss` 1.6 MB、`conf` 1.0 MB、`ajv-formats` 1.0 MB —— **均为运行时不需要的构建期依赖** |
| `out/`（业务代码） | 1,970,057 B | 1.6% | 主进程 65 KB + preload 3.7 KB + 渲染层 ~1.9 MB |
| 其余 | 2,902 B | 0.0% | `package.json`、`playwright.config.ts`、`.nvmrc` |

> 删掉一个 GIF + 清掉构建期依赖，安装包可从 180 MiB 压到约 25 MiB。**这是原版最大的工程问题，不是功能问题。**

---

## 2. 页面与路由结构（Route Map）

Hash 路由 + 全局守卫（`router.beforeEach`）：

```
to.meta.requiresAuth && !hasAuth  →  redirect /login
to.name === "login" && hasAuth    →  redirect /index
```

| 路由 | name | 功能 | 关键实现 |
| --- | --- | --- | --- |
| `/login` | `login` | 三步初始化向导 | ① Chrome 路径选择/测试（`browserExec:testLaunch`，`headless:true` + `--no-sandbox`）→ ② 「登录抖音」拉起有头浏览器，等 `#login-panel-new` 可见→隐藏（**最长 180 s**），再校验 `localStorage.HasUserLogin === "1"` 后落盘 `storageState` → ③ 「设置完成，进入系统」 |
| `/` | `index` | 主布局 | 侧栏：营销工具 → 抖音 →「自动评论引流」；「小红书 → 自动评论引流（开发中）」禁用；「建议与反馈」外链 GitHub Issues；「全局设置」；底部退出登录。`redirect: /tools/feed-ac-tasks/config` |
| `/tools/feed-ac-tasks/config` | `feedAcTasksConfig` | 规则配置页 | 吸顶栏（历史任务按钮 + 运行中绿点、配置管理下拉：导入/导出/清空、开始任务）；10 个行业模板快捷横幅；树形规则组表格；评论次数 1–999；「运行设置」折叠；「关键词屏蔽设置」折叠 |
| `/tools/feed-ac-tasks/history` | `feedAcTasksHistory` | 历史任务列表 | 状态标签（运行中/已完成/已停止/异常错误）、评论成功数、起止时间、单条删除、清空所有。**硬上限 10 条** |
| `/tools/feed-ac-tasks/detail/:taskId` | `feedAcTasksDetail` | 实时监控 + 明细 | 吸顶统计（状态、评论成功、处理视频、**评论成功率 = commentCount / videoRecords.length**、起止时间、停止按钮）；运行日志面板；视频记录表（筛选 全部/已评论） |
| `/settings` | `settings` | 全局设置 | 模型设置（火山引擎 / DeepSeek 可用；阿里百炼、OpenAI 标注「暂未开放」）；Chrome 路径；**开发模式调试入口**（`isDev` 才渲染，一键带登录态打开抖音首页） |

### 两个「不再提示」开关（`localStorage`）

| key | 触发点 | 文案 |
| --- | --- | --- |
| `laizan-douyin-limit-dialog-dismissed` | 点击「开始任务」前 | 「由于抖音限制，无法获取前三条视频的数据，系统将会跳过前三条视频的处理」 |
| `laizan-template-alert-dismissed` | 配置页模板横幅 | 模板快捷导入提示 |

> 第一条揭示了原版最核心的架构缺陷：**数据来自 feed XHR 拦截，而首屏前 3 条视频不走该接口**，因此只能靠「丢弃前 3 条」绕过。这是整个方案的技术债源头（见 §4.3）。

---

## 3. 自动获客 + 自动评论 —— 全流程详解

原版所谓「自动获客」= **单账号、单窗口、单向漏斗**：`刷 Feed → 元信息拦截 → 硬过滤 → 规则树匹配 → 拟人观看 → 评论区活跃度判定 → 打字发评 → 翻页`。全文检索 `私信` / `关注` / `profile` / `user/` 命中 **0 次** —— **没有私信、没有关注、没有主页访问、没有线索落库、没有二次跟进**。所谓「获客」止步于「在你的目标视频下留一条评论，等作者/观众自己点进来」。

### 3.1 全景时序

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant R as 渲染进程 (Vue)
    participant M as 主进程 (ACTask)
    participant C as 本机 Chrome
    participant D as douyin.com
    participant AI as LLM API

    U->>R: 点击「开始任务」
    R->>R: validateForm() 规则组非空 + 叶子组有文案/图片
    R->>M: invoke task:start
    M->>M: createTask(settings) 写入历史 (status=running)
    M-->>R: {ok:true, taskId}
    R->>R: router.push(detail/:taskId)

    M->>C: chromium.launch({executablePath, headless:false})
    M->>C: newContext({storageState: auth})
    M->>D: page.goto(?recommend=1)  ← 未 await
    M->>M: _setupVideoDataListener() 监听 tab/feed 响应
    M->>D: waitForSelector(".recommend-fake-video-img", detached)
    M-->>R: progress: ready / loaded

    loop 直到 commentCount >= maxCount
        M->>D: 读 [data-e2e=feed-active-video] 的 data-e2e-vid
        M->>M: 从 _videoDataCache 取元信息（取后即删）
        alt 取不到 / aweme_type≠0 / 命中屏蔽词
            M->>D: ArrowDown 翻页
        else 规则树匹配成功
            opt simulateWatchBeforeComment
                M->>M: sleep(random(0..60s))
            end
            M->>D: 按 x 打开评论区，监听 comment/list
            D-->>M: comments[] → _checkVideoActivity()
            M->>M: sleep(2–4s) 假装浏览
            opt shouldComment
                M->>D: click .comment-input-inner-container
                M->>D: 逐字 type，100–300ms/字，10% 概率额外停 300–800ms
                opt 配置了图片
                    M->>D: filechooser.setFiles(随机图)
                end
                M->>D: Enter，监听 comment/publish → status_code==0
                alt 失败且出现 .second-verify-panel
                    M->>U: 提示人工输验证码（等 60s）
                end
            end
            M->>D: x 关评论区 → ArrowDown 翻页
        end
        M-->>R: progress: <stage>
    end
    M->>C: storageState() 回写 → close
    M-->>R: task:ended {status}
```

### 3.2 阶段 0 — 环境与登录态（前置）

| 步骤 | 实现 | 关键常量 |
| --- | --- | --- |
| Chrome 路径校验 | `chromium.launch({executablePath, headless:true, args:['--no-sandbox']})` 后立即 `close()` | 无超时保护 |
| macOS 默认路径 | `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` | `browserExec:get` 未保存时自动回填 |
| Windows | 仅弹文件选择框，**无自动探测注册表/常见路径** | 用户必须手动找 `chrome.exe` |
| 登录 | `launch(headless:false)` → `goto(douyin.com/?recommend=1)` → 等 `#login-panel-new` 出现（6 s，失败忽略）→ 等其消失（**180 s**） | 用户扫码/输码全靠人工 |
| 登录判定 | `context.storageState().origins["https://www.douyin.com"].localStorage` 中 `HasUserLogin === "1"` | 判定失败则**删除**已存 auth |
| 持久化 | `electron-store` 键 `auth` = 完整 Playwright `storageState`（cookies + origins.localStorage），**明文 JSON** | 无加密、无钥匙串 |

### 3.3 阶段 1 — 任务启动

主进程 `registerTaskIPC` 用三个模块级变量做**单例闸门**：`currentTask` / `running` / `currentTaskId`。

```
if (running) return {ok:false, message:"Task already running"}   // 无跨窗口/跨实例锁
settings = getFeedAcSettings()                                    // 读①：写入历史快照
taskRecord = taskHistoryService.createTask(settings)              // 深拷贝进历史
currentTask = new ACTask(taskId)
running = true
(async () => {
  try  { await currentTask.run(); endTask("completed"); send("task:ended",{status:"success"}) }
  catch(e) {
     isClosed = /Task stopped|has been closed/.test(String(e))
     endTask(isClosed ? "stopped" : "error", msg)
     send("task:ended", {status: isClosed ? "stopped" : "error", message: msg})
  } finally { running=false; currentTask=null; currentTaskId=null }
})()
```

注意两处细节：

1. `task:start` 在 `run()` 真正完成前就返回 `{ok:true, taskId}`，渲染层据此跳转详情页。
2. `ACTask.run()` 内部**又读了一次** `getFeedAcSettings()`（`main:813`）—— 即执行用的配置与历史快照的配置来自两次独立读取，两者之间有一个极小的竞态窗口。`run()` 读完后即固定，运行中改配置确实不生效，但「历史里记的配置」未必等于「实际执行的配置」。

### 3.4 阶段 2 — Feed 数据拦截（获客数据的唯一来源）

```js
page.on("response", async (response) => {
  if (response.url().includes("https://www.douyin.com/aweme/v1/web/tab/feed/")) {
    const body = await response.json();
    body.aweme_list.forEach(v => this._videoDataCache.set(v.aweme_id, v));  // Map<aweme_id, aweme>
  }
});
```

- **数据源**：仅 `tab/feed` 接口，不调任何官方/第三方 API，不解析 DOM 里的文本。
- **缓存语义**：`Map`，键为 `aweme_id`；`_getCurrentVideoInfo()` 读到后**立即 `delete`**（一次性消费）。
- **致命约束**：首屏前 3 条视频由 SSR 直出、不走该 XHR，缓存里没有 → 只能弹窗告知用户「跳过前三条」。
- **无翻页预取**：只有 `ArrowDown` 触发新 feed 请求时才补充缓存，所以每滑一次只有一批数据。
- **无缓存清理**：长任务会持续增长（实测无害，但无上限）。

### 3.5 阶段 3 — 当前视频识别

```js
const el  = await page.$('[data-e2e="feed-active-video"]');
const vid = await el.getAttribute('data-e2e-vid');
const videoInfo = this._videoDataCache.get(vid);   // 命中即 delete
```

取不到 → `_recordVideoSkip("unknown", "未获取到当前视频信息")` → `sleep(1–3s)` → 翻页。

### 3.6 阶段 4 — 硬过滤（规则树之前）

| 顺序 | 判定 | 命中动作 |
| --- | --- | --- |
| 1 | `videoInfo.aweme_type !== 0` | 跳过，记「非常规视频类型」，**不 sleep 直接翻页** |
| 2 | `authorBlockKeywords.some(k => author.nickname.includes(k))` | 跳过，记「命中屏蔽关键词」 |
| 3 | `blockKeywords.some(k => desc.includes(k))` | 同上 |

模板自带的屏蔽词（每个行业 3 个）值得注意：`04-电商带货` → `假货/退货/质量差`；`10-数码科技` → `翻车/不推荐/智商税`；`05-教育培训` → `骗子/交钱/割韭菜`。**逻辑是「避开差评视频」，因为负面视频下引流会被反噬。**

### 3.7 阶段 5 — 树形规则组递归匹配（核心决策）

数据结构：`RuleGroup { id, type:'manual'|'ai', name, relation:'or'|'and', rules[], aiPrompt, commentTexts[], commentImageType:'file'|'folder', commentImagePath, children[] }`

```js
async _matchRuleGroups(groups, videoInfo) {          // 同级顺序遍历，命中即停
  for (const g of groups) {
    const m = await this._matchRuleGroup(g, videoInfo);
    if (m) return m;
  }
  return null;
}

async _matchRuleGroup(group, videoInfo) {
  let matched = false;

  if (group.type === 'ai' && group.aiPrompt) {
    // 拼 {author, videoDesc, videoTag} 为 JSON 字符串，连同 aiPrompt 一起丢给 LLM
    const r = await aiService.analyzeVideoType(json, group.aiPrompt);
    matched = r.shouldWatch;                          // 异常 → false，不中断
  }
  if (group.type === 'manual' && group.rules?.length) {
    const hit = group.rules.map(rule =>
      rule.field === 'nickName'  ? author.nickname.includes(rule.keyword) :
      rule.field === 'videoDesc' ? (desc||'').includes(rule.keyword) :
      rule.field === 'videoTag'  ? (video_tag||[]).some(t => t.tag_name.includes(rule.keyword)) : false);
    matched = group.relation === 'and' ? hit.every(Boolean) : hit.some(Boolean);
  }

  if (!matched) return null;
  if (group.children?.length) return await this._matchRuleGroups(group.children, videoInfo) ?? null;  // 必须继续命中子组
  return group;                                        // 叶子组 = 最终评论文案来源
}
```

语义要点：

1. **同级是「或」链**：顺序遍历，第一个命中就返回，后面不再评估（AI 调用因此可被前面的 manual 组短路，省 token）。
2. **父子是「与」链**：父组命中后**必须**再命中某个子组，否则整条链作废。因此父组天然是「品类粗筛」，子组是「细分文案」。
3. **只有叶子组携带 `commentTexts` / `commentImagePath`**。UI 上给父组新增子组时会弹窗「新增子规则组将会清空当前规则组配置的评论内容」，正是这个约束的体现。
4. **`manual` 组必须有非空 `rules` 才会评估**；`ai` 组必须有非空 `aiPrompt`。两者都为空 → 永远不命中。
5. **`relation` 默认 `or`**；`and` 时所有规则（含空关键词 → `false`）必须全部为真。
6. **AI 组失败即 false**：网络/解析/Key 错误只打日志，不会中断任务。

#### AI 判定协议

```js
const prompt = `
  目标：根据视频信息，判断是否需要观看这个视频，最后按JSON格式 {"shouldWatch":true|false} 返回，只需要结果不需要多余的东西。

  规则：
  ${customPrompt}          // ← 用户填的「AI 提示词」，UI 占位符：「请输入提示词，描述您希望AI以什么规则判断是否观看视频」

  视频信息：
  ${videoInfo}             // ← JSON.stringify({author, videoDesc, videoTag})
`;
```

| 平台 | 端点 | 模型 | 状态 |
| --- | --- | --- | --- |
| 火山引擎 Ark | `POST https://ark.cn-beijing.volces.com/api/v3/chat/completions` | `doubao-seed-1.6-250615` | **可用** |
| DeepSeek | `POST https://api.deepseek.com/chat/completions` | `deepseek-chat` / `deepseek-reasoner` | **可用** |
| 阿里百炼 | — | `[]` 空 | `throw new Error("Method not implemented.")` |
| OpenAI | — | `[]` 空 | `throw new Error("Method not implemented.")` |

- **单轮、无 system 角色、无 few-shot、无 JSON mode、无重试、无超时、无并发控制**。
- 返回体直接 `JSON.parse(content)`，解析失败即 `{shouldWatch:false}`。
- **API Key 明文存 `electron-store`**，UI 用密码框掩盖但磁盘上是明文。
- 模型与平台强绑定校验：`PLATFORM_MODELS[platform].includes(model)` 不通过则抛「所选模型与平台不匹配」。

### 3.8 阶段 6 — 拟人化观看（可选）

```js
_calculateWatchTime(settings) {
  const [min, max] = settings.watchTimeRangeSeconds || [5, 15];
  return (Math.floor(Math.random() * (max - min + 1)) + min) * 1000;
}
```

UI 滑块 `min:0 / max:60`，双端点，显示为「视频将随机播放 X秒 至 Y秒 后评论」。默认 `[5,15]`，且 `simulateWatchBeforeComment` 默认 `false`。

> 注意：这里是**纯 `sleep`**，不检测视频是否在播、不检测是否卡在广告/直播、不做任何交互。所谓「模拟观看」只是等待。

### 3.9 阶段 7 — 打开评论区 + 活跃度判定

```js
// 1. 先挂监听，再按键，避免竞态
const promise = new Promise(resolve => {
  page.on("response", h);                     // 匹配 .../aweme/v1/web/comment/list/
  setTimeout(() => resolve({shouldComment:false, activityInfo:"监听超时，未捕获到评论数据"}), 10_000);
});
await page.keyboard.press("x");               // 抖音 Web 快捷键：开/关评论区
const r = await promise;
```

`_checkVideoActivity(commentData)` 阈值（`now` 为秒级时间戳）：

| 评论总数 | 判定条件 | 结果文案 |
| --- | --- | --- |
| `>= 5` | 前 **5 条**中 `now - create_time < 2 天` 的**数量 ≥ 2** | 「前5条评论中有N条在2天内，符合活跃标准」 |
| `< 5` | **任意一条** `now - create_time < 1 天` | 「评论数量为N，有M条在1天内，符合活跃标准」 |
| 格式异常 | — | 「评论数据格式错误」 |

若 `onlyCommentActiveVideo === false`（默认），则**跳过活跃度检查**，强制 `shouldComment = true`，`activityInfo = "跳过活跃度检查，直接评论"`。

随后无条件 `sleep(2000–4000ms)` 假装「浏览评论区」。

> UI 提示文案有错别字：「开启此选项将会只评论**2天人有人**评论的视频」（应为「2天内有人」）。

### 3.10 阶段 8 — 评论撰写与图片上传

```js
// 文案选取：纯随机，无去重、无轮转、无上下文
_getRandomComment(group) {
  if (!group?.commentTexts?.length) throw new Error("未配置评论文案，请在规则组中配置评论内容");
  return group.commentTexts[Math.floor(Math.random() * group.commentTexts.length)];
}
```

输入序列（严格按序）：

| 步骤 | 动作 | 时间 |
| --- | --- | --- |
| 1 | `waitForSelector('.comment-input-inner-container', 5s)` | 失败即 `{success:false, reason:"未找到评论输入框容器"}` |
| 2 | `inputContainer.click()` | — |
| 3 | `sleep(1000)` | 1 s |
| 4 | 逐字符 `keyboard.type(ch)` | 每字 **100–300 ms**；`Math.random()<0.1` 时额外 `300–800 ms`（10% 概率） |
| 5 | `sleep(1000–3000)` | 1–3 s |
| 6 | 图片（可选） | 见下 |
| 7 | `sleep(500–1000)` | 0.5–1 s |
| 8 | `keyboard.press("Enter")` | 同时监听 publish 响应 |

图片上传：

```js
if (group.commentImageType === 'file')   return existsSync(path) ? path : '';
if (group.commentImageType === 'folder') return 随机取 folder 下 *.png|jpg|jpeg|gif|webp;
// 上传：
const [fc] = await Promise.all([
  page.waitForEvent('filechooser', {timeout: 5_000}),
  page.click('.commentInput-right-ct > div > span:nth-child(2)'),
]);
await fc.setFiles(imagePath);
await sleep(2000);                       // 等预览
// 任何上传异常 → 直接取消整条评论：{success:false, reason:"图片上传失败"}
```

> 上传按钮选择器 `.commentInput-right-ct > div > span:nth-child(2)` 是**位置依赖**的脆弱选择器，抖音改版即失效。

### 3.11 阶段 9 — 发布结果判定（含严重缺陷）

```js
await page.keyboard.press("Enter");
const result = await promise;              // 5 s 内捕获 comment/publish
await sleep(1000);
if (!result.success) {                     // ← 失败分支
  console.log(`评论发送失败: ${result.reason}`);
  const v = await this._handleVerifyDialog();
  if (!v.success) throw new Error(`评论验证码处理失败: ${v.reason}`);
  console.log("无需处理验证码或验证码处理完成");
}
console.log("评论已发送成功");
return { success: true, commentText: randomComment };   // ← 无条件成功
```

**缺陷（`out/main/index.js:1236–1246`）**：只要没出现验证码弹窗，即使 `publish` 返回非 0 状态码或根本没捕获到响应（5 s 超时），函数仍返回 `success:true`。

后果链：

1. `commentCount++` 被错误累加；
2. `_recordVideoComment()` 把这条视频记为「已评论」并写入评论内容；
3. 详情页「评论成功率」被虚高（分母 `videoRecords.length`，分子 `commentCount`）；
4. 任务可能因虚假计数提前达到 `maxCount` 而结束；
5. 真实发评失败率被完全掩盖 —— **这个工具的实际效果数据不可信**。

只有两种情况会走失败分支：① `_handleVerifyDialog` 检测到 `.second-verify-panel` 且 60 s 内未消失 → 抛错终止整个任务；② 抛出被外层 `catch` 捕获 → `{success:false}`。

### 3.12 阶段 10 — 收尾、翻页与终止

```js
// 评论成功后
commentCount++;
_recordVideoComment(...);
sleep(1000–3000);
closeCommentSection();          // 按 x
sleep(1000–2000);
if (commentCount >= maxCount) break;

// 评论失败
_recordVideoSkip(aweme_id, reason);
closeCommentSectionByButton();  // 先试点击 [data-e2e=feed-comment-icon]，失败退回按 x
sleep(1000–2000);

// 活跃度不符
_recordVideoSkip(..., "视频活跃度不符合标准");
closeCommentSection(); sleep(1000–2000);

// 规则不匹配
sleep(500–1500); _recordVideoSkip(..., "不满足评论规则");   // "快速滑走"

// 每轮末尾
sleep(500–3000);
goToNextVideo();
```

`goToNextVideo()` 的自愈逻辑：

```
if 评论区开着 (#videoSideCard.clientWidth > 0) → 按 x → 等 1s
   if 还开着 → closeCommentSectionByButton() → 等 1s
press ArrowDown → 等 1s → waitForSelector('[data-e2e=feed-active-video]', 5s)（超时仅告警）
```

终止条件只有三个：

| 条件 | 结果 |
| --- | --- |
| `commentCount >= maxCount` | `break` → `run()` 返回 taskId → `completed` |
| `_stopped === true`（用户点停止） | 每轮开头 `throw new Error("Task stopped")` → `stopped` |
| 未捕获异常 | `error` + `errorMessage` 入历史 |

**没有**：最大视频处理数、最大运行时长、连续失败熔断、滑动频率限制、账号切换。

### 3.13 全流程时间常量总表

| 位置 | 值 | 可配置 |
| --- | --- | --- |
| 登录等 `#login-panel-new` 出现 | 6 s（失败忽略） | 否 |
| 登录等其消失 | **180 s** | 否 |
| 观看时长 | `[0,60]` s，默认 `[5,15]` | 是（滑块） |
| 评论列表监听超时 | **10 s** | 否 |
| 假装浏览评论区 | 2–4 s | 否 |
| 等评论输入框 | 5 s | 否 |
| 点击输入框后等待 | 1 s | 否 |
| 每字输入间隔 | 100–300 ms | 否 |
| 额外停顿（10% 概率） | 300–800 ms | 否 |
| 输入完成→发送 | 1–3 s | 否 |
| 上传后等预览 | 2 s | 否 |
| 发送前等待 | 0.5–1 s | 否 |
| publish 响应监听 | **5 s** | 否 |
| 验证码人工窗口 | **60 s** | 否 |
| 评论成功→关评论区 | 1–3 s | 否 |
| 关评论区后 | 1–2 s | 否 |
| 每轮末尾 | 0.5–3 s | 否 |
| 翻页后等新视频 | 1 s + 5 s 选择器 | 否 |
| 详情页刷新 | 2 s 轮询 + progress 事件 | 否 |
| 历史记录上限 | **10 条** | 否 |

### 3.14 进度事件（`task:progress` → 渲染层日志）

`_emitProgress(type, message)` 推送 `{type, message, timestamp}`，渲染层只取 `message` 追加到日志面板。共 19 种 `type`：

| type | 触发 |
| --- | --- |
| `ready` | feed 监听已挂载 |
| `loaded` | 首屏视频加载完成 |
| `processing` | 开始处理第 N 个视频 |
| `info-miss` | 取不到当前视频元信息 |
| `skip-nonstandard` | `aweme_type !== 0` |
| `skip-blocked` | 命中屏蔽关键词 |
| `fast-skip` | 不满足评论规则 |
| `watch` | 模拟观看 N 秒 |
| `open-comment` | 打开评论区 |
| `activity` | 活跃度判定结果 |
| `browse-comment` | 浏览评论区 2–4 s |
| `try-comment` | 尝试发布 |
| `comment-success` | 评论成功 N/max |
| `comment-fail` | 发布失败 |
| `inactive` | 活跃度不符 |
| `verify-dialog` / `verify-success` / `verify-timeout` / `verify-error` | 验证码四态 |
| `completed` | 达到上限 |

### 3.15 状态机

```mermaid
stateDiagram-v2
    [*] --> launched: task:start
    launched --> cacheReady: feed 监听挂载
    cacheReady --> videoLoaded: 首屏加载
    videoLoaded --> identify: 读 active-video
    identify --> videoLoaded: info-miss (1-3s)
    identify --> videoLoaded: skip-nonstandard
    identify --> videoLoaded: skip-blocked
    identify --> matching
    matching --> videoLoaded: 未命中规则 (0.5-1.5s 快速滑走)
    matching --> watching: 命中 + 开启模拟观看
    watching --> activity
    matching --> activity: 未开启模拟观看
    activity --> videoLoaded: 活跃度不符
    activity --> typing: 通过
    typing --> publishing
    publishing --> videoLoaded: 失败/成功且未达上限
    publishing --> verify: 检测到验证码
    verify --> videoLoaded: 60s 内消失
    verify --> [*]: 超时 → error
    publishing --> [*]: commentCount >= maxCount → completed
    identify --> [*]: _stopped → stopped
```

---

## 4. 数据结构与持久化

### 4.1 `electron-store` 键（`%APPDATA%/laizan/config.json`，**明文**）

| 键 | 类型 | 内容 |
| --- | --- | --- |
| `auth` | `StorageState` | `{cookies[], origins:[{origin, localStorage:[{name,value}]}]}` —— 完整抖音登录态 |
| `browserExecPath` | `string` | Chrome/Chromium 可执行文件绝对路径 |
| `aiSettings` | `{platform, model, apiKeys: Record<platform,string>}` | 默认 `{volcengine, doubao-seed-1.6-250615, {volcengine:"", bailian:"", openai:"", deepseek:""}}` |
| `feedAcSetting` | `FeedAcSettingsV2` | 见下 |
| `task-history-records` | `TaskRecord[]` | **最多 10 条**，按 `startTime` 倒序 |

### 4.2 `FeedAcSettingsV2`

```ts
interface FeedAcSettingsV2 {
  version: "v2";
  ruleGroups: RuleGroup[];
  blockKeywords: string[];            // 匹配 videoDesc
  authorBlockKeywords: string[];      // 匹配 author.nickname
  simulateWatchBeforeComment: boolean; // 默认 false
  watchTimeRangeSeconds: [number, number]; // 默认 [5,15]，UI 范围 [0,60]
  onlyCommentActiveVideo: boolean;    // 默认 false
  maxCount: number;                   // 默认 10，UI 范围 [1,999]
}

interface RuleGroup {
  id: string;                         // nanoid(customAlphabet("1234567890abcdef", 16))
  type: "manual" | "ai";
  name: string;
  relation?: "or" | "and";            // 仅 manual，默认 or
  rules?: { field: "nickName" | "videoDesc" | "videoTag"; keyword: string }[];
  aiPrompt?: string;                  // 仅 ai，maxlength 1000
  commentTexts?: string[];            // 仅叶子组
  commentImageType?: "file" | "folder";
  commentImagePath?: string;
  children?: RuleGroup[];
}
```

**v1 → v2 自动迁移**：检测 `!('version' in cfg) && Array.isArray(cfg.rules)` 判为 v1，把扁平 `rules` + `commentTexts` 包成单个「默认规则组」，`maxCount` 固定为 10。导入时 `needMigration:true` 会弹「检测到旧版本配置文件，系统将自动升级配置格式」。

### 4.3 `TaskRecord`

```ts
interface TaskRecord {
  id: string;                         // nanoid(62 字符表, 16)
  startTime: number;
  endTime: number | null;
  status: "running" | "completed" | "stopped" | "error";
  commentCount: number;
  videoRecords: VideoRecord[];
  settings: FeedAcSettingsV2;         // 启动时深拷贝快照
  errorMessage?: string;
}

interface VideoRecord {
  videoId: string;
  authorName: string;
  videoDesc: string;
  videoTags: string[];                // video_tag.map(t => t.tag_name)
  shareUrl: string;
  watchDuration: number;              // Date.now() - 本轮开始
  isCommented: boolean;
  commentText?: string;
  skipReason?: string;
  timestamp: number;
}
```

**崩溃自愈**：`taskHistoryService.init()` 在 `app.whenReady` 时把所有 `status === "running"` 的遗留记录改为 `error` + 「应用异常关闭，任务未正常结束」+ 补 `endTime`。

> 注意 `videoRecords` 与 `commentCount` **每次 add 都要读-改-写整个 store**（`conf` 的 `get`/`set` 是全量文件读写），长任务会产生 O(n²) 的 JSON 序列化开销。

### 4.4 内置行业模板（`resources/config-templates/douyin/feed-ac/v2/`）

10 个 JSON，结构完全同构：**2 个顶级组 × 2 个子组 × 每组 3 条文案 = 每模板 12 条文案，共 120 条**。

| 模板 | 顶级规则组 | 内置屏蔽词 |
| --- | --- | --- |
| `01-美食餐饮` | 餐厅探店 / 烹饪教学 | 广告, 推广, 加微信 |
| `02-美妆护肤` | 美妆教程 / 护肤分享 | 代购, 假货, 三无 |
| `03-健身运动` | 健身教学 / 减肥瘦身 | 减肥药, 代餐, 节食 |
| `04-电商带货` | 服装穿搭 / 好物分享 | 假货, 退货, 质量差 |
| `05-教育培训` | 学习方法 / 技能提升 | 骗子, 交钱, 割韭菜 |
| `06-母婴育儿` | 育儿知识 / 母婴好物 | 三无, 不合格, 有毒 |
| `07-旅游出行` | 旅游攻略 / 景点推荐 | 被坑, 宰客, 不推荐 |
| `08-汽车行业` | 汽车评测 / 用车技巧 | 事故车, 问题车, 召回 |
| `09-家居装修` | 装修设计 / 家居好物 | 甲醛, 质量差, 不环保 |
| `10-数码科技` | 数码评测 / 科技资讯 | 翻车, 不推荐, 智商税 |

文案风格样本（`01-美食餐饮` → `火锅烧烤`）：

> 「这个火锅看着太诱人了🍲请问锅底是什么口味的？」
> 「烧烤看着就很香！这家店排队吗？」
> 「收藏了！下次聚餐就来这家💕」

规律很清晰：**提问式 + emoji + 收藏表态**，全部是「假装普通观众」的话术，不含任何产品/品牌信息。引流完全依赖评论者的头像、昵称和主页 —— **产品信息一条都没有**。这是原版商业模型最大的短板：它只负责「露脸」，不负责「转化」。

---

## 5. IPC 能力清单与 Tauri 2.0 映射

`contextBridge` 暴露两个全局：`window.electron`（toolkit 标准）与 `window.api`（业务，26 个方法）。

| 原版 IPC | 用途 | Tauri 2.0 对应 |
| --- | --- | --- |
| `hasAuth` / `login` / `logout` | 登录态检测 / 拉起浏览器登录 / 清除 | Rust Command + 自动化 Sidecar；`tauri-plugin-store` 或系统钥匙串 |
| `feedAcSetting:get` / `clear` | 读 / 重置配置 | Rust Command + `tauri-plugin-store` |
| `feedAcSetting:createRuleGroup` / `updateRuleGroup` / `deleteRuleGroup` / `copyRuleGroup` | 规则树 CRUD（id 用 nanoid 16 位十六进制） | Rust Command，递归操作 JSON/SQLite |
| `feedAcSetting:updateExceptRuleGroup` | 更新 `ruleGroups` 之外的字段（强制保持 `ruleGroups` 不变） | 同上 |
| `feedAcSetting:import` / `export` / `pickImport` | 完整配置导入导出 + 原生文件对话框 | `tauri-plugin-dialog` + `tauri-plugin-fs`；`pickImport` 需兼容「按模板文件名直读」双模式 |
| `feedAcSetting:getTemplateList` | 列 `resources/config-templates/douyin/feed-ac/v2/*.json` | `tauri.conf.json` `bundle.resources` + Rust `include_dir` |
| `aiSetting:get` / `update` / `clear` | 平台/模型/Key 管理（含平台-模型强校验） | Rust Command + `keyring` crate（**不要沿用明文**） |
| `browserExec:get` / `update` / `testLaunch` / `select` | Chrome 路径管理 | `tauri-plugin-dialog` + Rust 跨平台探测（macOS 默认路径、Windows 注册表 `App Paths\chrome.exe`、Linux `which`） |
| `imagePath:select` | 选图/选目录 | `tauri-plugin-dialog`（`file` / `directory` 双模式） |
| `task:start` / `task:stop` | 启停（主进程单例闸门） | Rust Command + `tokio` 任务句柄 + 取消令牌 |
| `task:progress` / `task:ended` | 流式日志 + 结束事件 | `app.emit("task:progress", ...)` / `listen()` |
| `taskHistory:getList` / `delete` | 历史列表 / 单删 | SQLite（`rusqlite`）或 JSON |
| `taskDetail:get` / `getCurrentRunning` | 详情 / 当前运行任务（供状态同步） | 同上 |
| `debug:openDouyinHomepage` | 带登录态开抖音首页（仅 `isDev` 渲染） | Rust Command + `cfg!(debug_assertions)` 门控 |
| `shell.openExternal` | 外链（GitHub、视频链接） | `tauri-plugin-opener` |
| （`electron-updater` 依赖存在但**零调用**） | — | `tauri-plugin-updater` + `tauri-plugin-process`（原版**没有**真正的更新能力） |

---

## 6. 缺陷与风险清单（逐条附证据）

### 6.1 功能性缺陷

| # | 缺陷 | 位置 | 影响 |
| --- | --- | --- | --- |
| 1 | **发布失败被当成成功** | `main:1236–1246` | `commentCount` 虚高、成功率失真、可能提前结束任务。**最严重** |
| 2 | 首页 `goto` 未 `await` | `main:808` | `waitForSelector` 与导航竞争，弱网下首轮必失败 |
| 3 | 只配置图片、不配文案的叶子组能通过 UI 校验，运行时抛错 | 渲染层 `validateForm` 用 `hasCommentTexts OR hasCommentImage`；`_getRandomComment` 要求必须有文案 | 任务跑到该组时 `throw`，整条任务 `error` 终止 |
| 4 | 首屏前 3 条视频永远拿不到元信息 | feed XHR 拦截方案固有 | 每个任务损失 3 条视频 |
| 5 | `_randomLike()` 定义了但**从未被调用** | `main:1125` | 原设计「10% 概率随机点赞」是死代码，实际从不点赞 |
| 6 | `_getAvailableCities()` 读 `process.cwd()/resources/ac_assets`，该目录不存在 | `main:1114` | 死代码，且用 `cwd` 而非 `app.getAppPath()`，路径本身就错 |
| 7 | 图片上传选择器依赖 `span:nth-child(2)` | `main:1170` | 抖音改版即失效 |
| 8 | 无 `maxDuration` / 无连续失败熔断 | `run()` 主循环 | 账号被限流后仍会持续空转 |
| 9 | 文案纯随机、不去重 | `_getRandomComment` | 同一文案可在相邻视频重复出现，是明显的机器特征 |
| 10 | AI 无重试、无超时、无并发控制 | `BaseAIService` | 单次网络抖动即判定「不匹配」，静默丢流量 |
| 11 | 「运行中不可删除」只是渲染层判断 | `index-8ZHn4CgI.js` 的 `handleDelete` 判 `status==="running"`；`taskHistory:delete` 主进程无状态校验 | 绕过 UI（或状态竞态）即可删掉正在运行的任务记录，后续 `addVideoRecord` 找不到 task 只打日志 |
| 12 | `getCurrentRunningTask` 在详情页 store 里定义但**从未调用** | `index-C_4BhGCJ.js` | 死代码；实际状态同步走的是配置页的 `syncTaskStatus()` |

### 6.2 反检测姿态（几乎为零）

| 项 | 原版状态 |
| --- | --- |
| `navigator.webdriver` | **暴露**。Playwright 1.55.1 在非 `assistantMode` 下默认注入 `--enable-automation`（`playwright-core/lib/server/chromium/chromiumSwitches.js:89`），原版未覆盖 |
| 持久化用户目录 | **无**（`newContext()` 每次全新 profile，仅靠 `storageState` 注入 cookie） |
| 指纹伪装 | 无（UA、Canvas、WebGL、时区全部默认） |
| 代理 | 无 |
| 多账号 | 无（全局单 `auth` 键，切号即覆盖） |
| 行为随机化 | 仅「打字间隔 + 停顿 + 观看时长 + 滚动等待」四项；随机点赞是死代码 |
| 验证码 | **交给人**（`.second-verify-panel` 出现后等 60 s 人工输入） |

> 这套方案的真实定位：**不是对抗风控，而是「足够慢 + 足够像人」的低强度脚本**。它的存活能力完全取决于 `maxCount` 低（默认 10）和打字延迟。

### 6.3 安全与工程问题

| 项 | 详情 |
| --- | --- |
| 安装包无签名 | Authenticode Security Directory `Size=0`，Windows SmartScreen 会告警 |
| 凭证明文落盘 | `auth`（完整 cookie + localStorage）与 `aiSettings.apiKeys` 均为明文 JSON，无 `encryptionKey` |
| `sandbox: false` | preload 拥有完整 Node 能力，渲染层 XSS 即可提权到系统命令执行 |
| 无自动更新 | `electron-updater` 打包了但零调用，`app-update.yml` 指向 `example.com` 占位 |
| 92.7 MB 死资源 | `assets/feed-ac.gif` + `wechat_qr_code.JPG` 全项目零引用 |
| 构建期依赖进包 | `playwright`（11 MB）、`highlight.js`（9.1 MB）、`@tailwindcss`（2.2 MB）等被整包塞进 `app.asar` |
| 历史 O(n²) 写盘 | 每条视频记录都全量读写 store |

---

## 7. 迁移到 Tauri 2.0 + Next.js + ShadcnUI 的关键设计决策

### 7.1 必须保留的能力（这是原版唯一被验证过的部分）

1. **树形规则组 + 叶子组文案** —— 这个结构被 10 个行业模板验证过，是最有价值的设计资产：父组做品类粗筛、子组做细分话术，同级或链、父子与链。
2. **双模式匹配**：`manual`（`nickName`/`videoDesc`/`videoTag` × `or`/`and`）+ `ai`（自定义 prompt → `{shouldWatch}`）。AI 组作为 manual 的兜底，能省 token 也能覆盖长尾。
3. **双层屏蔽词**（作者昵称 + 视频描述），以及「避开差评视频」的行业惯例。
4. **活跃度判定**（`≥5 条看前 5 条 2 天内 ≥2` / `<5 条看 1 天内 ≥1`）—— 这条规则直接影响评论曝光量，值得保留。
5. **`storageState` 复用登录态**，而不是每次扫码。
6. **崩溃自愈**（启动时把遗留 `running` 改 `error`）。

### 7.2 必须修正的（不要照搬）

| 原版做法 | 本方案 |
| --- | --- |
| 发布失败当成功 | 以 `publish` 响应 `status_code` 为唯一真相源；失败必须落 `skipReason`，成功率分「尝试成功率」与「确认成功率」两个指标 |
| `feed` XHR 拦截（丢前 3 条） | 优先从 DOM/`__RENDER_DATA__` 兜底，或接受「跳过前 N 条」但**显式标注为未处理**而非静默丢弃 |
| 明文存 cookie / API Key | `keyring` crate（macOS Keychain / Windows Credential Manager / libsecret） |
| `sandbox: false` | Tauri 的 IPC 白名单天然隔离；自动化能力全部收敛到 Rust 侧 |
| 历史只留 10 条 JSON | SQLite 全量 + 分页，`videoRecords` 单独建表（避免 O(n²) 写盘） |
| 92.7 MB 死资源 | 不打包任何演示媒体；构建期依赖不进 runtime bundle |
| 纯随机文案 | 文案池 + 已用标记 + 冷却期；或交给 AI 按视频内容改写 |
| 无更新能力 | `tauri-plugin-updater` + 签名流水线 |

### 7.3 仍需确认的架构问题

1. **功能边界**：只做抖音自动评论，还是扩展小红书（原版占位但禁用）、多账号、线索 CRM？
2. **自动化引擎选型**：
   - **A. Node/Bun Sidecar 跑 Playwright** —— 直接复用 `storageState`、`filechooser`、请求拦截，迁移成本最低；代价是多一个运行时与 ~50 MB 体积。
   - **B. 纯 Rust CDP**（`chromiumoxide` / `headless_chrome`）—— 零 Node 依赖，但请求拦截、文件选择器、`storageState` 语义都要重写。
   - **C. Tauri 多 Webview 内嵌** —— 受 WebView 差异与站点反爬限制最大，不推荐。
3. **Next.js 集成模式**：`output: 'export'` 静态导出 + 纯 CSR 是最稳妥路径；SSR 会引入 Node server 与 Tauri 生命周期冲突。
4. **跨平台细节**：Linux 下 WebKitGTK 的 DMABUF 渲染问题（`WEBKIT_DISABLE_DMABUF_RENDERER`）、三端 Chrome 探测（macOS 固定路径 / Windows 注册表 / Linux `which`）、安装包格式（`.deb` `.AppImage` `.dmg` `.msi`）。
5. **数据模型**：是否需要 `workspace_id` + `sync_version` 为后续 SaaS 同步预留（见 [architecture.md](./architecture.md) §5.3）。

---

## 8. 一句话总结

原版 `laizan` 是一个**用 2 MB 业务代码 + 90 MB 死 GIF 包装起来的单账号抖音刷流脚本**：它把「规则树匹配 + 拟人化打字 + 活跃度判定」这三件事做对了，但把「结果校验」做错了（发布失败当成功），并且完全没有「转化」环节 —— 评论里连产品名都不出现，所谓获客只是「在你的目标视频下露个脸」。
