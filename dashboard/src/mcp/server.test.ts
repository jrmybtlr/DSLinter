import { readFileSync, mkdtempSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildMcpConfig } from "./config";
import { ReportCache } from "./report-cache";
import { createDslinterMcpServer } from "./server";
import { ruleCatalog } from "./rule-catalog";
import { MCP_TOOLS } from "./toolCatalog";

const __dirname = dirname(fileURLToPath(import.meta.url));
const demoRoot = join(__dirname, "../../../demo/react");
const fixtureDir = mkdtempSync(join(tmpdir(), "dslinter-mcp-test-"));
const demoReportPath = join(fixtureDir, "report.json");
copyFileSync(join(demoRoot, "public/dslinter-report.json"), demoReportPath);
afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

describe("MCP server", () => {
  it("creates server with tools registered", () => {
    const config = buildMcpConfig({
      scanPath: demoRoot,
      projectRoot: demoRoot,
      reportPath: demoReportPath,
    });
    const cache = new ReportCache(config);
    const server = createDslinterMcpServer(config, cache);
    expect(server).toBeDefined();
  });

  it("rule catalog has expected entries", () => {
    const rules = ruleCatalog();
    expect(rules.length).toBeGreaterThanOrEqual(20);
    expect(rules.some((r) => r.rule_id === "deprecated-component")).toBe(true);
  });

  it("loads demo report through cache", async () => {
    const config = buildMcpConfig({
      scanPath: demoRoot,
      projectRoot: demoRoot,
      reportPath: demoReportPath,
      ttlMs: 999_999_999,
    });
    const cache = new ReportCache(config);
    const report = await cache.getReport();
    expect(report.files.length).toBeGreaterThan(0);
    expect(readFileSync(demoReportPath, "utf8").length).toBeGreaterThan(100);
  });
});

describe("MCP tool catalog", () => {
  it("documents exactly the tools the server registers", () => {
    const config = buildMcpConfig({
      scanPath: demoRoot,
      projectRoot: demoRoot,
      reportPath: demoReportPath,
    });
    const server = createDslinterMcpServer(config, new ReportCache(config));
    // The SDK keeps registered tools on a private field; the docs page relies on this list.
    const registered = Object.keys(
      (server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools,
    ).sort();
    expect(registered).toEqual(MCP_TOOLS.map((tool) => tool.name).sort());
  });
});
