# Integration contract — desktop host / contracts / core / sidecar

Repo: `/mnt/shared/recently/tact`. Target: a **generic local/staging web app QA workflow**
(not a third-party social platform). Read `docs/architecture.md` first: it holds the directory
tree, the SQLite DDL rationale, and the full NDJSON protocol.

Frozen cross-layer contract files — change these only together, with `pnpm verify:contracts` green:

- `packages/contracts/src/models.ts` — every domain type (`Account`, `RuleGroupNode`, `Settings`, `Job`,
  `Item`, `Classification`, `Outcome`, `JobCounts`, `AiSettings`, …) as Zod schemas
- `packages/contracts/src/protocol.ts` — `Frame`, `Request/Response/Notification`, all method params,
  `decodeFrameLine`/`encodeFrameLine`, constants `METHOD_*` / `HOST_*`
- `packages/contracts/src/rpc.ts` — the 31 invoke method schemas, `RPC_METHOD_NAMES`, `RPC_EVENT_NAMES`,
  `RPC_CHANNELS`, `uint8ArrayRpcSerializer`
- `packages/core/src/errors.ts` — `AppError`, display-message parity
- `packages/core/src/rpc/router.ts` — the flat snake_case oRPC router (exactly the 31 methods below)
- `sidecar/src/protocol.ts` — TS wire types used by the sidecar
- `packages/core/src/db/index.ts` — `SCHEMA_SQL`, mirrored by `packages/core/schema.sql`
- `package.json` / `pnpm-lock.yaml` — pinned dependency sets

## Module ownership

| Layer | Owns |
| --- | --- |
| contracts | `packages/contracts/**` — schemas, event names, channels, wire serializer |
| core | `packages/core/**` — SQLite, secrets, Chrome detection, process tree, sidecar manager/transport, engine (rules/activity/ai/migrate/templates), runner, commands, oRPC router |
| desktop shell | `apps/desktop/src/{main,preload,utility}/**` — window/security, bridge, host router, runtime hosting |
| renderer | `apps/desktop/src/renderer/**` — TanStack Router hash routes, stores, features, design-system UI |
| sidecar | `sidecar/**` — Bun/Patchright execution engine and its build script |
| tools | `tools/**` — architecture gates, contract verification/sync, version sync, desktop smoke |

## Core public API

- **db**: `openDb`/`openMemoryDb`/`closeDb`, `db/accounts`, `db/rules` (`loadTree`, `replaceTree`, `loadRows`, `assemble`),
  `db/fixtures` (`pickFixture`, `markFixtureUsed`), `db/jobs` (`insertJob`, `getJob`, `pageJobs`, `setJobStatus`,
  `bumpJobCounts`, `failOrphans`, `deleteJob`, `listRunning`), `db/steps` (`insertStep`, `pageSteps`), `db/events`
  (`appendJobEvent`, `listJobEvents`)
- **secrets**: `SecretStore` with keyring preference and AEAD encrypted-file fallback
- **sidecar**: `Sidecar.spawn(ctx)` (ready handshake + `hello` fallback), `call`, `notify`, `shutdown`, `killNow`;
  `Transport` (bidirectional NDJSON, 8 MiB cap, pending tables, timeouts)
- **engine** (pure, no IO except `ai`):
  - `engine/rules`: `matchesGroup(node, item, aiVerdict)`, `select(groups, item, verdict)`
  - `engine/activity`: `checkActivity(item, policy, now)` → `{ active, detail }`
  - `engine/ai`: `AiClient.analyze(item, prompt)` → `{ shouldRun, detail }`; 10s timeout, 2 retries with
    exponential backoff (400ms, 1200ms via `p-retry`), tolerant JSON extraction, failure ⇒ `shouldRun:false`
  - `engine/templates`: `seedTemplates()`, `loadTemplate(id)`, ten presets from `packages/core/templates/*.json`
  - `engine/migrate`: `migrateSettings(value)` (v1 flat `rules` → v2 tree)
- **commands**: `setup_*`, `account_*`, `settings_*`, `rule_group_*`, `template_*`, `job_*`, `ai_settings_*`,
  `chrome_*`, `runtime_info` — exposed through `packages/core/src/rpc/router.ts`

## Renderer contract

TanStack Router code-based tree in `apps/desktop/src/renderer/router.tsx`, hash history, five routes:
`/login`, `/tools/web-qa/config`, `/tools/web-qa/history`, `/tools/web-qa/detail/$jobId`, `/settings`.
All IPC goes through `apps/desktop/src/renderer/lib/api.ts` → `window.__tactOrpc` (oRPC over `MessagePort`).
Subscribe to `job:event`, `job:ended`, `sidecar:state` through `apps/desktop/src/renderer/lib/events.ts`
(`CustomEvent('tact:event')` dispatched by the preload). No HTTP/TCP, no direct `fetch`.

## Invoke surface (frozen) — names are final

```
setup_state() -> SetupState
setup_test_chrome(path: String) -> LaunchTestResult
setup_login(account_id: String) -> LoginResult
setup_logout(account_id: String) -> ()
account_create(NewAccount) -> Account
account_list() -> Account[]
settings_get(account_id) -> Settings
settings_save(account_id, Settings) -> SettingsValidation
settings_validate(account_id, Settings) -> SettingsValidation
settings_export(account_id) -> String            // JSON text
settings_import(account_id, json: String) -> SettingsValidation
settings_reset(account_id) -> Settings
rule_group_save(account_id, RuleGroupNode) -> RuleGroupNode
rule_group_delete(account_id, group_id) -> ()
rule_group_move(account_id, group_id, parent_id: Option<String>, position: i32) -> ()
template_list() -> TemplateSummary[]
template_apply(account_id, template_id) -> Settings
job_start(StartJobRequest) -> Job
job_stop(job_id) -> ()
job_page(cursor: Option<String>, limit: u32) -> JobPage
job_get(job_id) -> JobDetail
job_steps(job_id, after_seq: Option<i64>, limit: u32) -> StepPage
job_events(job_id, after_seq: i64) -> JobEvent[]
job_delete(job_id) -> ()
job_delete_all() -> ()
job_current() -> Option<JobSummary>
ai_settings_get() -> AiSettings
ai_settings_save(AiSettingsUpdate) -> AiSettings
chrome_detect() -> ChromeCandidate[]
chrome_select() -> Option<String>        // dialog plugin
runtime_info() -> RuntimeInfo
```

Events: `job:event` (payload `JobEvent`), `job:ended` (payload `JobSummary`),
`sidecar:state` (payload `{ state: "starting"|"ready"|"crashed"|"stopped", message: string }`).

## Sidecar API

Methods and payloads exactly as in `packages/contracts/src/protocol.ts` and `sidecar/src/protocol.ts`.
`workflow.run` returns `WorkflowSummary` and emits `event` notifications through `host` RPC
(`host.record` persists; progress events go through the `event` notification with `EventParams`).

Target-specific execution lives **only** in `sidecar/src/workflow.ts` + `sidecar/src/douyin.ts`
(the site constants). `dom.ts`, `interceptor.ts` and `humanize.ts` are generic helpers;
`index.ts` owns the NDJSON loop and `browser.ts` the Chrome lifecycle.

Build output: `sidecar/scripts/build.ts` compiles with
`bun build --compile --outfile build/bin/tact-sidecar-<triple>[.exe]` where `<triple>` is derived from
`process.platform`/`process.arch` (`x86_64-unknown-linux-gnu`, `x86_64-pc-windows-msvc`,
`aarch64-apple-darwin`, …). Dependency pins: `patchright@1.64.3`, `chromium-bidi@0.8.0` (required —
patchright-core imports `chromium-bidi/lib/cjs/...`), plus `@types/bun`.

## Verification (before reporting done)

- contracts/core/desktop/design-system: `pnpm typecheck && pnpm test && pnpm build`
- sidecar: `cd sidecar && bun run typecheck && bun test && bun run build` (must produce the binary)
- gates: `pnpm arch:check && pnpm verify:contracts && pnpm version:check && pnpm check && pnpm knip`
- end-to-end: `pnpm build && pnpm smoke:desktop`
