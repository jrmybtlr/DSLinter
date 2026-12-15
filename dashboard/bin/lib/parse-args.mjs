/**
 * Parse dslinter CLI argv into mode + scanner args (no subprocess).
 */

import { resolveScanAndProjectRoots, SCANNER_VALUE_FLAGS } from "./resolve-project.mjs";

const MODE_FLAGS = new Set(["--report", "--watch", "--build"]);
const YES_FLAGS = new Set(["--yes", "-y"]);

/** @param {string | undefined} raw */
function parseServePort(raw) {
  const n = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(n) || n < 1 || n > 65_535) return null;
  return n;
}

/**
 * @param {string[]} argv process.argv.slice(2)
 * @returns {{
 *   mode: "dev" | "report" | "watch" | "build" | "scanner";
 *   scannerArgs: string[];
 *   scanPath: string;
 *   projectRoot: string;
 *   outputPath: string | null;
 *   servePort: number | null;
 *   yes: boolean;
 *   app: string | null;
 *   explicitScanPath: string | null;
 * }}
 */
export function parseDslinterArgs(argv) {
  const modes = [];
  // `dslinter report [PATH]` is the subcommand spelling of `--report`, like `check`, `mcp` and
  // `init`; without this, "report" became the scan path and the explorer started instead.
  if (argv[0] === "report") {
    modes.push("report");
    argv = argv.slice(1);
  }
  const scannerArgs = [];
  let yes = false;
  let app = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--app") {
      app = argv[++i];
      if (!app || app.startsWith("-"))
        throw new Error("dslinter: --app requires an application path or name");
      continue;
    }
    if (arg.startsWith("--app=")) {
      app = arg.slice(6);
      continue;
    }
    if (MODE_FLAGS.has(arg)) modes.push(arg.slice(2));
    else if (YES_FLAGS.has(arg)) yes = true;
    else scannerArgs.push(arg);
  }

  if (modes.length > 1) {
    throw new Error(
      `dslinter: mode flags are mutually exclusive (got ${modes.map((m) => `--${m}`).join(", ")})`,
    );
  }

  let servePort = null;
  let outputPath = null;
  let positional = null;

  for (let i = 0; i < scannerArgs.length; i++) {
    const arg = scannerArgs[i];
    if (arg === "--serve") {
      servePort = parseServePort(scannerArgs[i + 1]);
      i++;
    } else if (arg.startsWith("--serve=")) {
      servePort = parseServePort(arg.slice("--serve=".length));
    } else if (arg === "--output" || arg === "-o") {
      outputPath = scannerArgs[i + 1] ?? null;
      i++;
    } else if (arg.startsWith("--output=")) {
      outputPath = arg.slice("--output=".length);
    } else if (SCANNER_VALUE_FLAGS.has(arg)) {
      i++;
    } else if (!arg.startsWith("-") && positional === null) {
      positional = arg;
    }
  }

  let mode;
  if (servePort !== null && modes.length === 0) {
    mode = "scanner";
  } else if (modes.length === 1) {
    mode = modes[0];
  } else if (modes.length === 0) {
    const ci = process.env.CI === "true" || process.env.CI === "1";
    mode = ci ? "report" : "dev";
  } else {
    mode = "dev";
  }

  const explicitScanPath = positional ?? null;
  const { scanPath, projectRoot } = resolveScanAndProjectRoots(explicitScanPath);

  return {
    mode,
    scannerArgs,
    scanPath,
    projectRoot,
    outputPath,
    servePort,
    yes,
    app,
    explicitScanPath,
  };
}
