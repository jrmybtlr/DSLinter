import { execFile, type ChildProcess } from "node:child_process";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { enrichCatalog } from "../../bin/lib/enrich-catalog.mjs";
import { discoverApps } from "../../bin/lib/workspace.mjs";
import { catalogFromReport, resolveCatalogComponent } from "../explorer/catalog";
import type { CatalogComponent, WorkspaceReport } from "../types/report";
import type { PreviewApp } from "../../vite/previewAdapter";
import { addPreviewSetup } from "../../vite/previewSetup";
import {
  clearPreviewStatus,
  previewStatusPath,
  readPreviewStatus,
  type PreviewStatusFile,
} from "../../vite/previewStatus";

export type FailingPreview = {
  id: string;
  name: string;
  app: string;
  path: string;
  message?: string;
  failure_phase?: string;
  /**
   * The setup the explorer offered: "fixture" means dslinter_write_preview_fixture can add
   * sample data; "notification" needs a toast provider, which the explorer can add.
   */
  setup_action?: "notification" | "fixture";
  recorded_at: string;
};

export type PreviewStatusSummary = {
  catalog: number;
  rendered: number;
  failing: number;
  unchecked: number;
  failures: FailingPreview[];
  note?: string;
};

/**
 * Sample props come from the explorer's catalog worker, but the MCP server may hold the
 * scanner's raw report. Resolve them for the one component being written (cheap, and the
 * same values the explorer would show); the rest of the catalog is only used for naming.
 */
function withSampleProps(report: WorkspaceReport, component: CatalogComponent): WorkspaceReport {
  if (!report.components || component.preview.sample_props) return report;
  const target = structuredClone(report.components.find((item) => item.id === component.id));
  if (!target) return report;
  try {
    enrichCatalog({ ...report, components: [target] }, report.root);
  } catch {
    return report;
  }
  return {
    ...report,
    components: report.components.map((item) => (item.id === target.id ? target : item)),
  };
}

/** Join recorded explorer results with the current catalog; results for removed components drop out. */
export function summarizePreviewStatus(
  report: WorkspaceReport,
  status: PreviewStatusFile,
  options: { app?: string; limit?: number } = {},
): PreviewStatusSummary {
  const catalog = catalogFromReport(report);
  const byId = new Map(catalog.map((component) => [component.id, component]));
  const checked = new Set<string>();
  const failing = new Set<string>();
  const failures: FailingPreview[] = [];
  for (const [app, entries] of Object.entries(status.apps)) {
    if (options.app && app !== options.app) continue;
    for (const [id, entry] of Object.entries(entries)) {
      const component = byId.get(id);
      if (!component) continue;
      checked.add(id);
      if (entry.status === "rendered") continue;
      failing.add(id);
      failures.push({
        id,
        name: component.name,
        app,
        path: component.preview.rel_path,
        message: entry.message,
        failure_phase: entry.failurePhase,
        setup_action: entry.setupAction,
        recorded_at: entry.recordedAt,
      });
    }
  }
  failures.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
  const summary: PreviewStatusSummary = {
    catalog: catalog.length,
    rendered: checked.size - failing.size,
    failing: failing.size,
    unchecked: catalog.length - checked.size,
    failures: failures.slice(0, options.limit ?? 100),
  };
  if (checked.size === 0)
    summary.note =
      "No preview results recorded yet. Call dslinter_check_previews (or run `npx dslinter check`) to render every preview headlessly; previews opened in `npx dslinter` are recorded too.";
  else if (summary.unchecked > 0)
    summary.note = `${summary.unchecked} components have not been checked yet. dslinter_check_previews checks them.`;
  return summary;
}

export function listFailingPreviews(
  report: WorkspaceReport,
  options: { app?: string; limit?: number; statusPath?: string } = {},
): PreviewStatusSummary {
  const status = readPreviewStatus(options.statusPath ?? previewStatusPath(report.root));
  return summarizePreviewStatus(report, status, options);
}

/** The innermost discovered app of the component's framework that contains its source file. */
export function appForComponent(
  apps: PreviewApp[],
  reportRoot: string,
  component: CatalogComponent,
): PreviewApp | undefined {
  const source = resolve(reportRoot, component.preview.rel_path);
  return apps
    .filter(
      (app) =>
        app.framework === component.framework &&
        (source === app.root ||
          source.startsWith(app.root.endsWith(sep) ? app.root : app.root + sep)),
    )
    .sort((a, b) => b.root.length - a.root.length)[0];
}

/**
 * Write the sample-data fixture the explorer's "Add preview setup" button would write, into
 * the app's dslinter.preview.tsx (created when missing). The entry is generated from scanned
 * sample props, never from tool input.
 */
export function writePreviewFixture(
  report: WorkspaceReport,
  scanRoot: string,
  component: string,
  options: { statusPath?: string; apps?: PreviewApp[] } = {},
): { component: string; app: string; path: string; created: boolean; note: string } {
  const found = resolveCatalogComponent(report, component);
  if (!found) throw new Error(`Component not found: ${component}`);
  const enriched = withSampleProps(report, found);
  const target = resolveCatalogComponent(enriched, found.id)!;
  const apps = options.apps ?? (discoverApps(scanRoot) as PreviewApp[]);
  const app = appForComponent(apps, enriched.root, target);
  if (!app)
    throw new Error(
      `No ${target.framework === "vue" ? "Vue" : "React"} app with a Vite or Nuxt config contains ${target.preview.rel_path}.`,
    );
  const saved = addPreviewSetup(app, scanRoot, enriched, target.id, "fixture");
  clearPreviewStatus(options.statusPath ?? previewStatusPath(enriched.root), app.id, target.id);
  return {
    component: target.id,
    app: app.id,
    ...saved,
    note: saved.created
      ? "Created the preview adapter. Restart a running explorer so its preview host loads the new file."
      : "Added the fixture. Edit the sample values to match real data; TODO comments mark required props DSLinter could not sample.",
  };
}

export type PreviewCheckSummary = {
  checked: number;
  rendered: number;
  failing: number;
  skipped: { id: string; name: string; path: string; reason: string }[];
  failures: {
    id: string;
    name: string;
    app: string;
    path: string;
    message?: string;
    failurePhase?: string;
    setupAction?: "notification" | "fixture";
  }[];
};

const CLI = fileURLToPath(new URL("../../bin/dslinter.mjs", import.meta.url));

/** Arguments for `dslinter check --json`; component names never become flags. */
export function checkPreviewArgs(
  scanPath: string,
  options: { components?: string[]; app?: string } = {},
): string[] {
  const args = [CLI, "check", scanPath, "--json"];
  for (const component of options.components ?? []) args.push(`--component=${component}`);
  if (options.app) args.push(`--app=${options.app}`);
  return args;
}

/**
 * Run the headless check in a child process (it starts its own explorer and browser, whose
 * output must stay off the MCP server's stdio). Exit 1 only means some previews failed.
 */
const runningChecks = new Set<ChildProcess>();

/** Stop any `dslinter check` children (each owns an explorer and a browser) when the server exits. */
export function stopPreviewChecks(): void {
  for (const child of runningChecks) child.kill();
  runningChecks.clear();
}

export function checkPreviews(
  scanPath: string,
  options: { components?: string[]; app?: string; limit?: number } = {},
  run: typeof execFile = execFile,
): Promise<PreviewCheckSummary & { note?: string }> {
  return new Promise((resolvePromise, reject) => {
    let finished = false;
    let child: ChildProcess | undefined = undefined;
    child = run(
      process.execPath,
      checkPreviewArgs(scanPath, options),
      { cwd: scanPath, timeout: 30 * 60_000, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        finished = true;
        if (child) runningChecks.delete(child);
        const code = (error as { code?: unknown } | null)?.code;
        if (error && code !== 1) {
          const detail = String(stderr).trim().split("\n").slice(-20).join("\n");
          reject(new Error(detail || error.message));
          return;
        }
        try {
          const summary = JSON.parse(String(stdout)) as PreviewCheckSummary;
          const limit = options.limit ?? 100;
          resolvePromise({
            ...summary,
            failures: summary.failures.slice(0, limit),
            ...(summary.failing > limit
              ? { note: `Showing ${limit} of ${summary.failing} failures.` }
              : {}),
          });
        } catch {
          reject(new Error(`dslinter check returned no results. ${String(stderr).trim()}`));
        }
      },
    );
    if (child && !finished) runningChecks.add(child);
  });
}
