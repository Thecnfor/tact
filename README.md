<div align="center">

<h3>tact — 本地/预发布 Web 应用 QA 工作流自动化</h3>

<p>
  <strong>tact</strong><br>
  单账号推荐流巡检 · 规则树过滤 · 活跃度判定 · 发布结果确认
</p>

<p>
  <a href="./VERSION"><img src="https://img.shields.io/badge/version-0.2.0-09090B?style=flat-square" alt="Version 0.2.0"></a>
  <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/TypeScript-7.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Sidecar-Bun%20%2B%20Patchright-F472B6?style=flat-square" alt="Bun + Patchright">
</p>

</div>

四层架构：**React 19 Renderer (Electron)** → **Main / UtilityProcess oRPC over MessagePort** → **SQLite (`node:sqlite`) + OS keyring / encrypted-file fallback** → **Bun + Patchright Sidecar (NDJSON over stdio)**。

架构、Schema 与完整线协议见 [`docs/architecture.md`](docs/architecture.md)；冻结的 31 个 invoke / 3 个事件面见 [`docs/worker-contract.md`](docs/worker-contract.md)。

## 仓库结构

```
tact/
├── apps/desktop/               # Electron 桌面端（main / preload / utility / renderer）
│   ├── src/main/               # 窗口、单实例、CSP、tact-app:// 协议、桥接守护
│   ├── src/preload/            # contextBridge：tactDesktop / 事件与 MessagePort 转发
│   ├── src/utility/            # 业务宿主进程：@tact/core runtime + oRPC router
│   └── src/renderer/           # React 19 + TanStack Router + Zustand + React Query
├── packages/
│   ├── contracts/              # 31 个 invoke 的 Zod schema、事件名、sidecar 协议、序列化器
│   ├── core/                   # SQLite、密钥、规则引擎、AI 客户端、任务编排、sidecar 管理
│   └── design-system/          # @tact/design-system 设计令牌与组件库
├── sidecar/                    # Bun + Patchright 浏览器执行层（独立包）
│   ├── src/                    # index / browser / interceptor / dom / humanize / workflow / douyin
│   └── scripts/                # build.ts（编译到 build/bin/）、live-e2e-verify.ts、douyin-smoke.ts
├── tools/                      # arch_check / verify_contracts / sync_contracts / sync_templates / version_sync / smoke
├── build/bin/                  # sidecar 编译产物 tact-sidecar-<triple>[.exe]（gitignore）
├── assets/                     # 应用图标
└── docs/                       # architecture.md / worker-contract.md / laizan-reference.md
```

## 开发与运行

```bash
pnpm install
pnpm build:sidecar                    # bun 编译 -> build/bin/tact-sidecar-<triple>
pnpm dev                              # electron-vite 开发模式（主进程 / 渲染层 / utility）
```

首次启动：`/login` 向导检测 Chrome（Windows/macOS/Linux 三端），测试拉起浏览器，然后打开
`https://www.douyin.com/?recommend=1` 等待人工登录；要求 `#login-panel-new` 出现后消失（最长
180 秒）且 `localStorage.HasUserLogin === "1"`，随后把完整 `storageState` 写入系统密钥链
（Linux 无 secret service 时降级为加密文件），绝不落明文。

## 校验

```bash
pnpm build                            # contracts/core/design-system/desktop 全量构建
pnpm typecheck                        # 全 workspace tsc
pnpm test                             # workspace vitest + tools node:test
pnpm check                            # Biome 格式与 lint
pnpm arch:check                       # UI/环境变量/文件体积硬门禁
pnpm verify:contracts                 # 31 invoke / 3 event / DDL / 协议 / 模板对齐
pnpm contracts:sync                   # 重新生成 packages/contracts/generated/*.params.schema.json
pnpm templates:sync                   # 重新生成 packages/core/src/engine/templates/*.ts
pnpm version:check                    # VERSION 与 package.json / README 徽章一致
pnpm knip                             # 未使用文件/导出/依赖检查
cd sidecar && bun run typecheck && bun test && bun run build
```

真实桌面桥端到端烟测（Xvfb + 生产 `tact-app://local/` 构建 + utilityProcess 真崩溃重启）：

```bash
pnpm build && pnpm smoke:desktop
```

对真实抖音站点的手工/联网验收脚本位于 `sidecar/scripts/`：

```bash
bun sidecar/scripts/douyin-smoke.ts
bun sidecar/scripts/live-e2e-verify.ts --user-data-dir .tmp-live-profile --keyword 火锅
```

## 执行引擎

`sidecar/src/` 是抖音执行层，所有站点相关的 URL、选择器、按键与时间常量都集中在
`sidecar/src/douyin.ts`：

| 文件 | 职责 |
| --- | --- |
| `douyin.ts` | 全部站点 URL、选择器、按键与时间常量；站点改版只改这里 |
| `browser.ts` | Chrome 启动（按账号持久化 profile、无 `--enable-automation`、屏蔽 `navigator.webdriver`、可选代理）、会话捕获/恢复、`captureLogin` |
| `interceptor.ts` | `tab/feed` → 有界 LRU 的 `aweme`；`comment/list` → 时间戳；`comment/publish` → `status_code` |
| `dom.ts` | 语义定位（无 `nth-child`）、当前视频读取、面板开关、验证码遮罩探测 |
| `humanize.ts` | 按种子逐字输入与随机停顿 |
| `workflow.ts` | 推荐流主循环与 19 种进度阶段 |

决策权在宿主 `@tact/core`：过滤、规则树、AI、活跃度阈值、冷却与熔断通过 `host.classify` /
`host.activity` / `host.record` / `host.shouldContinue` 回答，sidecar 只执行 DOM 与网络观测。

## 行业模板

`packages/core/templates/*.json` 保存十套预设（`01-food` … `10-digital`，共 120 条评论），
构建时通过 `templates-data.ts` 内嵌。每套为 2 个顶层组 × 2 个叶子组 × 3 条评论文案，外加该行业
三个屏蔽关键词；文案为观众口吻，不含产品名或品牌名。

成功唯一依据是发布响应 `status_code === 0`；超时或非零码一律失败并携带 `skipReason`，`attempted`
与 `confirmed` 分列统计。
