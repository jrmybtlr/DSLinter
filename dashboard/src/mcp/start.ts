#!/usr/bin/env node
/**
 * MCP stdio server entry: `dslinter mcp` runs this file with tsx; importing it only exports startMcp.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMcpConfig } from "./config";
import { runMcpSelfTest, runMcpServer } from "./server";

export type McpStartOptions = {
  cwd?: string;
  scanPath: string;
  projectRoot: string;
  reportPath?: string;
};

export async function startMcp(opts: McpStartOptions): Promise<void> {
  const config = buildMcpConfig({
    cwd: opts.cwd,
    scanPath: opts.scanPath,
    projectRoot: opts.projectRoot,
    reportPath: opts.reportPath,
  });

  if (process.argv.includes("--self-test")) {
    await runMcpSelfTest(config);
    return;
  }

  await runMcpServer(config);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startMcp({
    scanPath: process.env.DSLINTER_SCAN_ROOT || process.cwd(),
    projectRoot: process.env.DSLINTER_PROJECT_ROOT || process.cwd(),
    reportPath: process.env.DSLINTER_REPORT_PATH,
  }).catch((error) => {
    process.stderr.write(`dslinter mcp: ${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  });
}
