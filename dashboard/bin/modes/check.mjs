import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { resolveScanAndProjectRoots } from "../lib/resolve-project.mjs";
import { defaultReportPath } from "../lib/project-root.mjs";
import { discoverApps, selectApp } from "../lib/workspace.mjs";
import { explorerConflictMessage } from "../lib/explore-lock.mjs";
import { startExplorer, version } from "./explore.mjs";

const USAGE = `Usage: dslinter check [PATH] [options]

Open every component preview in a headless browser and record whether its default
render works. Without PATH, checks the current folder (like \`dslinter\`).
Results are what the MCP tool dslinter_failing_previews reports.
Exits 1 when a preview fails. Needs Playwright (npm install -D playwright).

Options:
  --component ID    Check one component (repeatable; id or unique name)
  --app APP         Only components that preview in this app
  --concurrency N   Pages checked in parallel (default 4)
  --timeout S       Seconds to wait for one preview (default 45)
  --json            Print results as JSON
`;

/** @param {string[]} argv */
export function parseCheckArgs(argv) {
  const options = {
    path: null,
    components: [],
    app: null,
    concurrency: 4,
    timeoutMs: 45_000,
    json: false,
    help: false,
  };
  const value = (flag, raw) => {
    if (raw === undefined || raw.startsWith("-"))
      throw new Error(`dslinter check: ${flag} needs a value`);
    return raw;
  };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let inline;
    if (arg.startsWith("--") && arg.includes("="))
      [arg, inline] = [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)];
    const next = () => value(arg, inline ?? argv[++i]);
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--component") options.components.push(next());
    else if (arg === "--app") options.app = next();
    else if (arg === "--concurrency" || arg === "--timeout") {
      const number = Number(next());
      if (!Number.isFinite(number) || number <= 0)
        throw new Error(`dslinter check: ${arg} needs a positive number`);
      if (arg === "--concurrency") options.concurrency = Math.floor(number);
      else options.timeoutMs = Math.round(number * 1000);
    } else if (arg.startsWith("-")) throw new Error(`dslinter check: unknown option ${arg}`);
    else if (options.path === null) options.path = arg;
    else throw new Error(`dslinter check: unexpected argument ${arg}`);
  }
  return options;
}

/** Human summary: counts, then each failure with the first line of its message. */
export function formatCheckSummary({ results, skipped }) {
  const failures = results.filter((result) => result.status === "error");
  const lines = [];
  for (const failure of failures) {
    lines.push(`✗ ${failure.name}  ${failure.path}`);
    const message = (failure.message || "Preview failed").split("\n")[0];
    lines.push(
      `    ${message}${failure.setupAction === "fixture" ? " (fix: dslinter_write_preview_fixture)" : ""}`,
    );
  }
  for (const skip of skipped) lines.push(`- ${skip.name}  ${skip.path}\n    ${skip.reason}`);
  lines.push(
    `${results.length - failures.length} rendered · ${failures.length} failing` +
      (skipped.length ? ` · ${skipped.length} skipped` : ""),
  );
  return `${lines.join("\n")}\n`;
}

/** @param {{ argv: string[]; cwd?: string }} opts */
export async function runCheckMode({ argv, cwd = process.cwd() }) {
  let options;
  try {
    options = parseCheckArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const check = await tsImport("../../vite/previewCheck.ts", import.meta.url);
  const { previewStatusPath } = await tsImport("../../vite/previewStatus.ts", import.meta.url);
  const { scanPath } = resolveScanAndProjectRoots(options.path, cwd);
  const log = (text) => process.stderr.write(text);

  let chromium;
  try {
    chromium = check.loadChromium([
      scanPath,
      cwd,
      fileURLToPath(new URL("../..", import.meta.url)),
    ]);
  } catch (error) {
    log(`${error.message}\n`);
    return 2;
  }

  const apps = discoverApps(scanPath);
  let appFilter;
  try {
    appFilter = options.app ? selectApp(apps, options.app, cwd).id : undefined;
  } catch (error) {
    log(`${error.message}\n`);
    return 2;
  }
  const selected = appFilter ?? selectApp(apps, null, cwd)?.id;

  // Reuse a running explorer for this workspace; otherwise start one without a browser window.
  let explorerUrl;
  let explorer;
  const startedAt = Date.now();
  const reportPath = defaultReportPath(scanPath, null);
  try {
    explorer = await startExplorer(
      { scanPath, outputPath: null, scannerArgs: [], app: options.app },
      { quiet: true },
    );
  } catch (error) {
    log(`${error instanceof Error ? error.message : error}\n`);
    return 2;
  }
  if (!explorer.started) {
    const { holder } = explorer;
    if (!holder.url || (holder.version && holder.version !== version)) {
      log(explorerConflictMessage(holder, version, scanPath));
      return 2;
    }
    explorerUrl = holder.url;
    log(`Using the running explorer at ${explorerUrl}\n`);
  } else {
    explorerUrl = explorer.url;
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
      process.once(signal, () => {
        explorer.stop();
        process.exit(130);
      });
  }

  let browser;
  try {
    log(`Scanning ${scanPath}…\n`);
    if (explorer.started) await explorer.ready;
    const report = await check.waitForCatalog(reportPath, scanPath, {
      notBefore: explorer.started ? startedAt : 0,
    });
    const { targets, skipped } = check.planPreviewCheck(report, apps, {
      components: options.components,
      app: appFilter,
      selected,
    });
    if (!targets.length) {
      // A check that opened nothing would pass in CI while guarding nothing.
      log(
        `dslinter check: no previews to check (the scan of ${report.root} found ` +
          `${report.components?.length ?? 0} components)\n`,
      );
      if (explorer.started && explorer.logs()) log(`\nExplorer output:\n${explorer.logs()}\n`);
      return 2;
    }
    log(`Checking ${targets.length} preview${targets.length === 1 ? "" : "s"}…\n`);
    browser = await check.launchBrowser(chromium);
    const progress = process.stderr.isTTY && !options.json;
    const results = await check.checkPreviews({
      browser,
      explorerUrl,
      targets,
      statusPath: previewStatusPath(report.root),
      concurrency: options.concurrency,
      timeoutMs: options.timeoutMs,
      onResult: (result, done, total) => {
        if (progress)
          log(
            `\r${done}/${total} ${result.status === "rendered" ? "✓" : "✗"} ${result.name}\x1b[K`,
          );
      },
    });
    if (progress) log("\r\x1b[K");
    const failing = results.filter((result) => result.status === "error");
    if (options.json)
      process.stdout.write(
        `${JSON.stringify(
          {
            checked: results.length,
            rendered: results.length - failing.length,
            failing: failing.length,
            skipped,
            failures: failing,
          },
          null,
          2,
        )}\n`,
      );
    else process.stdout.write(formatCheckSummary({ results, skipped }));
    return failing.length ? 1 : 0;
  } catch (error) {
    log(`dslinter check: ${error instanceof Error ? error.message : error}\n`);
    if (explorer.started && explorer.logs()) log(`\nExplorer output:\n${explorer.logs()}\n`);
    return 2;
  } finally {
    await browser?.close().catch(() => {});
    if (explorer.started) {
      explorer.stop();
      await Promise.race([explorer.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  }
}
