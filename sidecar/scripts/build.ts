import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const platform = process.platform;
const arch = process.arch;

/** Host target triple used for `tact-sidecar-{triple}[.exe]` artifacts. */
function hostTargetTriple(os: NodeJS.Platform, cpu: string): string {
  const normalized = cpu === "x64" ? "x86_64" : cpu === "arm64" ? "aarch64" : cpu;
  if (os === "win32") return `${normalized}-pc-windows-msvc`;
  if (os === "darwin") return `${normalized}-apple-darwin`;
  return `${normalized}-unknown-linux-gnu`;
}

const triple = hostTargetTriple(platform, arch);
const exe = platform === "win32" ? ".exe" : "";
const outDir = resolve(root, "..", "build", "bin");
const outfile = resolve(outDir, `tact-sidecar-${triple}${exe}`);

mkdirSync(dirname(outfile), { recursive: true });

const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as { version: string };

const result = Bun.spawnSync(
  [
    "bun",
    "build",
    "--compile",
    "--minify",
    "--target=bun",
    `--define=__SIDECAR_VERSION__="${pkg.version}"`,
    "--outfile",
    outfile,
    resolve(root, "src", "index.ts"),
  ],
  { cwd: root, stdout: "inherit", stderr: "inherit" },
);

if (result.exitCode !== 0) {
  console.error(`sidecar build failed with exit ${result.exitCode}`);
  process.exit(result.exitCode ?? 1);
}

console.log(`sidecar -> ${outfile}`);
