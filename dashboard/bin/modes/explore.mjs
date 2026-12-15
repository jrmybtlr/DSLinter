import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defaultReportPath } from "../lib/project-root.mjs";
import { spawnScanner } from "../lib/run-scanner.mjs";
import { findAvailablePort } from "../lib/port-check.mjs";
import { discoverApps, selectApp } from "../lib/workspace.mjs";
import { workspaceCacheDir } from "../lib/cache.mjs";
import { resolveServePort } from "../lib/constants.mjs";
import { acquireExploreLock, explorerConflictMessage } from "../lib/explore-lock.mjs";
import { withScannerScanPath } from "../lib/resolve-project.mjs";

export const version = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
).version;

function openBrowser(url) {
  if (process.env.DSLINTER_OPEN_BROWSER === "0") return;
  const command =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "rundll32" : "xdg-open";
  const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  spawn(command, args, { stdio: "ignore" }).on("error", () => {});
}

/**
 * Start the scanner, catalog worker and explorer server for one workspace. Shared by the
 * interactive explorer and the headless preview check (`dslinter check`).
 *
 * @param {{ scanPath: string; outputPath?: string | null; scannerArgs: string[]; app?: string | null; servePort?: number | null }} options
 * @param {{ quiet?: boolean }} [settings] quiet: keep child output off the terminal (kept for error reports).
 * @returns {Promise<
 *   | { started: false; holder: { pid: number; url?: string; version?: string }; reportPath: string; apps: any[] }
 *   | { started: true; url: string; reportPath: string; apps: any[]; selected: any; ready: Promise<void>; exited: Promise<number>; logs: () => string; stop: () => void }
 * >}
 */
export async function startExplorer(options, settings = {}) {
  const { scanPath, outputPath, scannerArgs, app: requestedApp } = options;
  const quiet = Boolean(settings.quiet);
  const apps = discoverApps(scanPath);
  const selected = selectApp(apps, requestedApp);
  const apiPort = await findAvailablePort(options.servePort || resolveServePort());
  const uiPort = await findAvailablePort(Number(process.env.DSLINTER_DEV_UI_PORT) || 5175);
  const reportPath = defaultReportPath(scanPath, outputPath);
  const url = `http://127.0.0.1:${uiPort}/`;
  // Explorers sharing a report file rewrite each other's catalog metadata in a loop.
  const lock = acquireExploreLock(reportPath, { url, version });
  if (!lock.acquired) return { started: false, holder: lock.holder, reportPath, apps };
  process.once("exit", lock.release);
  let output = "";
  const capture = (child) => {
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", (data) => {
        output = (output + data).slice(-20000);
      });
  };
  const stdio = quiet ? ["ignore", "pipe", "pipe"] : "inherit";
  // The scanner must walk the same root the catalog worker and server resolve paths against;
  // without a path it falls back to its own working directory.
  const args = [...withScannerScanPath(scannerArgs, scanPath), "--serve", String(apiPort)];
  if (!outputPath) args.push("--output", reportPath);
  const scanner = await spawnScanner(args, {
    projectRoot: scanPath,
    stdio,
    env: {
      ...process.env,
      DSLINTER_QUIET: "1",
      DSLINTER_PROJECT_ROOT: scanPath,
      DSLINTER_ENRICH_SCRIPT: "",
      DSLINTER_SKIP_TS_ENRICH: "1",
    },
  });
  const metadata = spawn(
    process.execPath,
    [fileURLToPath(new URL("../lib/catalog-worker.mjs", import.meta.url)), reportPath, scanPath],
    { stdio },
  );
  const server = spawn(
    process.execPath,
    // tsx/esm, not tsx: the full hook also transpiles require()d ESM from node_modules and drops
    // import.meta.resolve, which @vitejs/plugin-react's React Compiler preset calls.
    [
      "--import",
      "tsx/esm",
      fileURLToPath(new URL("../../vite/explorerServer.ts", import.meta.url)),
    ],
    {
      cwd: fileURLToPath(new URL("../..", import.meta.url)),
      stdio: quiet ? ["ignore", "pipe", "pipe", "ipc"] : ["inherit", "inherit", "inherit", "ipc"],
      env: {
        ...process.env,
        DSLINTER_SCAN_ROOT: scanPath,
        DSLINTER_REPORT_PATH: reportPath,
        DSLINTER_SERVE_PORT: String(apiPort),
        DSLINTER_DEV_UI_PORT: String(uiPort),
        DSLINTER_CACHE_PATH: workspaceCacheDir(scanPath),
        DSLINTER_APPS: JSON.stringify(apps),
        DSLINTER_SELECTED_APP: selected?.id || "",
      },
    },
  );
  if (quiet) for (const child of [scanner, metadata, server]) capture(child);
  let stopping = false;
  let resolveExit;
  const exited = new Promise((resolve) => (resolveExit = resolve));
  function stop() {
    if (stopping) return;
    stopping = true;
    lock.release();
    scanner.kill("SIGTERM");
    metadata.kill("SIGTERM");
    server.kill("SIGTERM");
  }
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    rejectReady = reject;
    server.once("message", (message) => {
      if (message?.type === "ready") resolve();
    });
  });
  ready.catch(() => {});
  for (const child of [scanner, server, metadata]) {
    child.once("exit", (code, signal) => {
      const status = code ?? (signal ? 1 : 0);
      if (!stopping) rejectReady(new Error(`explorer process exited (${signal || code})`));
      stop();
      resolveExit(status);
    });
    child.once("error", (error) => {
      output += `${error.message}\n`;
      if (!quiet) process.stderr.write(`dslinter: ${error.message}\n`);
      if (!stopping) rejectReady(error);
      stop();
      resolveExit(1);
    });
  }
  return {
    started: true,
    url,
    reportPath,
    apps,
    selected,
    ready,
    exited,
    logs: () => output,
    stop,
  };
}

export async function runExplorerMode(options) {
  const { scanPath } = options;
  const explorer = await startExplorer(options);
  if (!explorer.started) {
    const { holder } = explorer;
    process.stderr.write(explorerConflictMessage(holder, version, scanPath));
    if (holder.version && holder.version !== version) process.exitCode = 1;
    else if (holder.url) openBrowser(holder.url);
    return;
  }
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.once(signal, () => {
      stopping = true;
      explorer.stop();
    });
  explorer.exited.then((code) => {
    if (!stopping) process.exitCode = code;
  });
  process.stderr.write(
    `\nDSLinter · ${scanPath}\nDashboard: ${explorer.url}\nCache: ${workspaceCacheDir(scanPath)}\n`,
  );
  if (explorer.apps.length > 1)
    process.stderr.write(
      `Preview app: ${explorer.selected?.name} (switch apps in the explorer or use --app)\n`,
    );
  explorer.ready.then(
    () => openBrowser(explorer.url),
    () => {},
  );
}
