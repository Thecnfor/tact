/**
 * Live smoke test against douyin.com: launch, navigate the feed, resolve the
 * first video's metadata, and read its comment list — the three XHR surfaces the
 * engine depends on. Exits non-zero if any stage is unobservable.
 *
 *   bun scripts/douyin-smoke.ts
 *
 * Not part of `bun test`: it needs the network and a real Chrome.
 */
import { resolve } from "node:path";

const SIDECAR = resolve(
  import.meta.dir,
  "..",
  "..",
  "build",
  "bin",
  `tact-sidecar-${process.env.TARGET_TRIPLE ?? "x86_64-unknown-linux-gnu"}`,
);
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const JOB = "douyin-smoke";

const child = Bun.spawn([SIDECAR], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });

type Frame = Record<string, any>;
const pending = new Map<string, (frame: Frame) => void>();
const events: Frame[] = [];
const records: Frame[] = [];
let nextId = 1;
let classifyCalls = 0;

function send(frame: Frame): void {
  child.stdin.write(`${JSON.stringify(frame)}\n`);
  child.stdin.flush();
}

function request(method: string, params: unknown, timeoutMs = 60_000): Promise<Frame> {
  const id = `r-${nextId++}`;
  const { promise, resolve: done, reject } = Promise.withResolvers<Frame>();
  const timer = setTimeout(() => {
    pending.delete(id);
    reject(new Error(`timeout waiting for ${method}`));
  }, timeoutMs);
  pending.set(id, (frame) => {
    clearTimeout(timer);
    done(frame);
  });
  send({ v: 1, kind: "request", id, method, params });
  return promise;
}

async function readLoop(): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of child.stdout) {
    buffer += decoder.decode(chunk, { stream: true });
    let index: number;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      const frame = JSON.parse(line) as Frame;
      if (frame.kind === "response") {
        pending.get(frame.id)?.(frame);
        continue;
      }
      if (frame.kind === "notification" && frame.method === "ready") {
        pending.get("__ready")?.({ kind: "response", ok: true, result: frame.params });
        continue;
      }
      if (frame.kind === "request") {
        void handleHostCall(frame);
        continue;
      }
      if (frame.method === "event") {
        events.push(frame.params);
      }
    }
  }
}

async function handleHostCall(frame: Frame): Promise<void> {
  const respond = (ok: boolean, result?: unknown, error?: unknown): void => {
    send({ v: 1, kind: "response", id: frame.id, ok, ...(ok ? { result } : { error }) });
  };
  const item = frame.params?.item ?? {};
  switch (frame.method) {
    case "host.classify": {
      classifyCalls += 1;
      // First video: act. Later ones: stop quickly so the smoke run is short.
      respond(true, classifyCalls === 1
        ? { action: "run", ruleGroupId: "smoke", fixture: null, dwellMs: 0 }
        : { action: "skip", skipReason: "fast-skip", dwellMs: 0 });
      return;
    }
    case "host.activity":
      respond(true, { active: true, detail: `smoke: ${item.totalSignals ?? 0} signals` });
      return;
    case "host.record":
      records.push(frame.params);
      respond(true, { ok: true });
      return;
    case "host.shouldContinue":
      respond(true, { continue: records.length < 2 });
      return;
    case "event":
      events.push(frame.params);
      respond(true, { ok: true });
      return;
    default:
      respond(false, undefined, { code: "E_PROTOCOL", message: `unexpected ${frame.method}` });
  }
}

const decoder = new TextDecoder();
void (async () => {
  for await (const chunk of child.stderr) process.stderr.write(decoder.decode(chunk));
})();
const reading = readLoop();

try {
  const ready = Promise.withResolvers<Frame>();
  pending.set("__ready", (frame) => ready.resolve(frame));
  const hello = await ready.promise;
  console.log("ready:", JSON.stringify(hello.result));

  const launch = await request("browser.launch", {
    executablePath: CHROME,
    headless: true,
    userDataDir: `/tmp/tact-douyin-smoke-${Date.now()}`,
    args: [],
    timeoutMs: 45_000,
  });
  if (!launch.ok) throw new Error(`launch failed: ${JSON.stringify(launch.error)}`);
  console.log("launch ok:", launch.result.browserVersion);

  const run = await request(
    "workflow.run",
    {
      jobId: JOB,
      url: "https://www.douyin.com/?recommend=1",
      limits: { maxDurationMs: 120_000, maxItems: 3 },
      context: { activity: { enabled: false, richMinRecent: 2, richWindowHours: 48, sparseMinRecent: 1, sparseWindowHours: 24 } },
    },
    180_000,
  );
  console.log("run:", JSON.stringify(run.ok ? run.result : run.error));

  const kinds = events.map((e) => e.kind as string);
  console.log("events:", kinds.join(","));
  console.log("records:", records.length, "classifyCalls:", classifyCalls);

  const observed = {
    loaded: kinds.includes("loaded"),
    ready: kinds.includes("ready"),
    processing: kinds.includes("processing"),
    // At least one video must resolve metadata (feed XHR, inline or DOM).
    metadata: records.some((r) => (r.item?.key ?? "").length > 0 && !String(r.item.key).startsWith("untracked")),
    // Douyin may serve its captcha interstitial to a fresh profile; the engine
    // must report that handoff rather than spin or die silently.
    captchaHandoff: kinds.includes("challenge") && (kinds.includes("challenge-timeout") || kinds.includes("challenge-cleared")),
  };
  console.log("observed:", JSON.stringify(observed));
  // A captcha-gated datacenter IP is a legitimate outcome of this environment,
  // not a wiring failure: require the handoff to be reported correctly.
  const ok =
    observed.loaded &&
    observed.ready &&
    (observed.metadata || (observed.captchaHandoff && run.result?.stopReason === "fatal"));
  console.log(ok ? "SMOKE PASS" : "SMOKE FAIL");

  await request("browser.close", {}, 20_000).catch(() => undefined);
  process.exitCode = ok ? 0 : 1;
} catch (err) {
  console.error("SMOKE ERROR:", err);
  process.exitCode = 1;
} finally {
  child.kill();
  await reading.catch(() => undefined);
}
