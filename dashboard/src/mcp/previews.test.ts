import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CatalogComponent, WorkspaceReport } from "../types/report";
import { readPreviewStatus, recordPreviewStatus } from "../../vite/previewStatus";
import {
  appForComponent,
  checkPreviewArgs,
  checkPreviews,
  summarizePreviewStatus,
  writePreviewFixture,
} from "./previews";

function component(
  rel_path: string,
  name: string,
  extra: Partial<CatalogComponent["preview"]> = {},
): CatalogComponent {
  return {
    id: `${rel_path}#${name}`,
    name,
    framework: rel_path.endsWith(".vue") ? "vue" : "react",
    preview: { id: name, rel_path, export_name: name, declared_props: [], ...extra },
    usages: [],
    dependencies: [],
    bindings: {},
  };
}

const card = component("web/src/Card.tsx", "Card", {
  declared_props: ["title"],
  declared_prop_optional: { title: false },
  sample_props: { title: "Quarterly report" },
});
const badge = component("web/src/Badge.tsx", "Badge");
const avatar = component("web/src/Avatar.tsx", "Avatar");

function workspace() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "dslinter-mcp-previews-")));
  mkdirSync(join(root, "web/src"), { recursive: true });
  writeFileSync(join(root, "web/src/Card.tsx"), "export function Card() { return null; }");
  const report = { root, components: [card, badge, avatar] } as WorkspaceReport;
  const app = {
    id: "web",
    name: "web",
    root: join(root, "web"),
    config: join(root, "web/vite.config.ts"),
    framework: "react" as const,
  };
  return { root, report, app, statusPath: join(root, ".cache/preview-status.json") };
}

describe("dslinter_failing_previews", () => {
  it("explains how to collect results when nothing was recorded", () => {
    const { report } = workspace();
    const summary = summarizePreviewStatus(report, { version: 1, apps: {} });
    expect(summary).toMatchObject({ catalog: 3, rendered: 0, failing: 0, unchecked: 3 });
    expect(summary.note).toContain("npx dslinter");
  });

  it("counts components once while keeping each app's failure details", () => {
    const { report, statusPath } = workspace();
    for (const app of ["web", "docs"]) {
      recordPreviewStatus(statusPath, app, card.id, { status: "error" });
      recordPreviewStatus(statusPath, app, badge.id, { status: "rendered" });
    }
    recordPreviewStatus(statusPath, "mobile", card.id, { status: "rendered" });
    const status = readPreviewStatus(statusPath);
    const summary = summarizePreviewStatus(report, status);
    expect(summary).toMatchObject({ rendered: 1, failing: 1, unchecked: 1 });
    expect(summary.failures.map((failure) => failure.app).sort()).toEqual(["docs", "web"]);
    expect(summarizePreviewStatus(report, status, { app: "mobile" })).toMatchObject({
      rendered: 1,
      failing: 0,
      unchecked: 2,
    });
  });

  it("lists failures with their suggested setup and drops removed components", () => {
    const { report, statusPath } = workspace();
    recordPreviewStatus(statusPath, "web", card.id, {
      status: "error",
      message: "Cannot read properties of undefined (reading 'title')",
      failurePhase: "render",
      setupAction: "fixture",
    });
    recordPreviewStatus(statusPath, "web", badge.id, { status: "rendered" });
    recordPreviewStatus(statusPath, "web", "web/src/Gone.tsx#Gone", { status: "error" });
    const summary = summarizePreviewStatus(report, readPreviewStatus(statusPath));
    expect(summary).toMatchObject({ catalog: 3, rendered: 1, failing: 1, unchecked: 1 });
    expect(summary.failures).toEqual([
      expect.objectContaining({
        id: card.id,
        app: "web",
        path: "web/src/Card.tsx",
        failure_phase: "render",
        setup_action: "fixture",
      }),
    ]);
    expect(
      summarizePreviewStatus(report, readPreviewStatus(statusPath), { app: "docs" }),
    ).toMatchObject({
      rendered: 0,
      failing: 0,
    });
  });
});

describe("dslinter_write_preview_fixture", () => {
  it("picks the innermost app of the component's framework", () => {
    const { report, app } = workspace();
    const outer = { ...app, id: ".", root: report.root };
    const vue = { ...app, id: "web-vue", framework: "vue" as const };
    expect(appForComponent([outer, vue, app], report.root, card)?.id).toBe("web");
    expect(appForComponent([vue], report.root, card)).toBeUndefined();
  });

  it("writes the sample fixture into the app's adapter and clears the stale failure", () => {
    const { root, report, app, statusPath } = workspace();
    recordPreviewStatus(statusPath, "web", card.id, { status: "error", setupAction: "fixture" });
    recordPreviewStatus(statusPath, "docs", card.id, { status: "error" });
    const result = writePreviewFixture(report, root, "Card", { apps: [app], statusPath });
    expect(result).toMatchObject({
      component: card.id,
      app: "web",
      path: "web/dslinter.preview.tsx",
      created: true,
    });
    const adapter = readFileSync(join(root, "web/dslinter.preview.tsx"), "utf8");
    expect(adapter).toContain("fixtures: {");
    expect(adapter).toContain('title: "Quarterly report"');
    expect(readPreviewStatus(statusPath).apps.web).toEqual({});
    expect(readPreviewStatus(statusPath).apps.docs[card.id].status).toBe("error");
  });

  it("explains when a component cannot get a fixture", () => {
    const { root, report, app, statusPath } = workspace();
    expect(() => writePreviewFixture(report, root, "Missing", { apps: [app], statusPath })).toThrow(
      "Component not found",
    );
    expect(() => writePreviewFixture(report, root, card.id, { apps: [], statusPath })).toThrow(
      "No React app",
    );
  });
});

describe("dslinter_check_previews", () => {
  type Callback = (error: Error | null, stdout: string, stderr: string) => void;
  function fakeRun(code: number | null, stdout: string, stderr = "") {
    const calls: string[][] = [];
    const run = ((_file: string, args: string[], _options: unknown, callback: Callback) => {
      calls.push(args);
      const error = code ? Object.assign(new Error(`exit ${code}`), { code }) : null;
      callback(error, stdout, stderr);
    }) as unknown as typeof import("node:child_process").execFile;
    return { run, calls };
  }
  const summary = {
    checked: 3,
    rendered: 1,
    failing: 2,
    skipped: [],
    failures: [
      { id: "a#A", name: "A", app: "web", path: "a", status: "error" },
      { id: "b#B", name: "B", app: "web", path: "b", status: "error" },
    ],
  };

  it("passes components as single arguments so names never become flags", () => {
    expect(
      checkPreviewArgs("/repo", { components: ["--json", "Card"], app: "web" }).slice(1),
    ).toEqual(["check", "/repo", "--json", "--component=--json", "--component=Card", "--app=web"]);
  });

  it("returns results when previews fail (exit 1) and trims to the limit", async () => {
    const { run, calls } = fakeRun(1, JSON.stringify(summary));
    const result = await checkPreviews("/repo", { components: ["A"], limit: 1 }, run);
    expect(calls[0]).toContain("--component=A");
    expect(result.failures).toHaveLength(1);
    expect(result.note).toBe("Showing 1 of 2 failures.");
  });

  it("reports the CLI's error when the check could not run", async () => {
    const { run } = fakeRun(2, "", "dslinter check needs Playwright to open previews");
    await expect(checkPreviews("/repo", {}, run)).rejects.toThrow(/needs Playwright/);
  });
});
