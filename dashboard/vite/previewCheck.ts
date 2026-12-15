import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { enrichCatalog } from "../bin/lib/enrich-catalog.mjs";
import { catalogFromReport, resolveCatalogComponent } from "../src/explorer/catalog";
import type { CatalogComponent, WorkspaceReport } from "../src/types/report";
import type { PreviewApp } from "./previewAdapter";
import { recordPreviewStatus, type PreviewStatusEntry } from "./previewStatus";

/**
 * Headless preview check: open every component page of a running explorer in a headless
 * browser and collect the default-render result the explorer reports, so the MCP preview
 * tools know about components nobody opened by hand.
 */

export type PreviewCheckTarget = { id: string; name: string; app: string; path: string };
export type PreviewCheckSkip = { id: string; name: string; path: string; reason: string };
export type PreviewCheckResult = PreviewCheckTarget & Omit<PreviewStatusEntry, "recordedAt">;

/**
 * The app a component previews in, chosen the way the explorer chooses when a component page
 * opens: the app that holds it, else the selected app, else the first app of its framework.
 */
export function previewAppFor(
  apps: PreviewApp[],
  component: Pick<CatalogComponent, "id" | "framework">,
  selected?: string,
): PreviewApp | undefined {
  const owner = apps.find((app) => component.id.startsWith(`${app.id}/`));
  if (owner?.framework === component.framework) return owner;
  const current = apps.find((app) => app.id === selected);
  if (current?.framework === component.framework) return current;
  return apps.find((app) => app.framework === component.framework);
}

/** Which components to check, and which cannot be previewed by any discovered app. */
export function planPreviewCheck(
  report: WorkspaceReport,
  apps: PreviewApp[],
  options: { components?: string[]; app?: string; selected?: string } = {},
): { targets: PreviewCheckTarget[]; skipped: PreviewCheckSkip[] } {
  let components = catalogFromReport(report);
  if (options.components?.length) {
    components = options.components.map((reference) => {
      const found = resolveCatalogComponent(report, reference);
      if (!found) throw new Error(`Component not found: ${reference}`);
      return found;
    });
    components = [...new Map(components.map((component) => [component.id, component])).values()];
  }
  const targets: PreviewCheckTarget[] = [];
  const skipped: PreviewCheckSkip[] = [];
  for (const component of components) {
    const app = previewAppFor(apps, component, options.selected);
    if (options.app && app?.id !== options.app) continue;
    const base = { id: component.id, name: component.name, path: component.preview.rel_path };
    if (!app)
      skipped.push({
        ...base,
        reason: `No ${component.framework === "vue" ? "Vue" : "React"} app with a Vite or Nuxt config to preview it in.`,
      });
    else targets.push({ ...base, app: app.id });
  }
  targets.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
  return { targets, skipped };
}

/**
 * The explorer's catalog worker adds sample props and prop types after each scan. Previews
 * checked before it finishes would use bare props, so wait until enriching again changes nothing.
 * notBefore (ms since epoch) skips a report written before the scanner started.
 */
export async function waitForCatalog(
  reportPath: string,
  scanRoot: string,
  { timeoutMs = 120_000, intervalMs = 500, notBefore = 0 } = {},
): Promise<WorkspaceReport> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      // A report left from an earlier run is replaced once the new scan finishes.
      if (statSync(reportPath).mtimeMs < notBefore) throw new Error("scan in progress");
      const text = readFileSync(reportPath, "utf8");
      lastError = "waiting for catalog metadata to settle";
      const report = JSON.parse(text) as WorkspaceReport;
      if (Array.isArray(report.components) && !enrichCatalog(JSON.parse(text), scanRoot))
        return report;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(
    `Timed out waiting for the scan at ${reportPath}${lastError ? ` (${lastError})` : ""}`,
  );
}

/** The minimal Playwright surface the check uses, so tests can stand in for a browser. */
export type CheckRequest = { method(): string; url(): string; postData(): string | null };
export type CheckPage = {
  goto(url: string): Promise<unknown>;
  evaluate(script: (url: string) => void, url: string): Promise<unknown>;
  waitForRequest(
    predicate: (request: CheckRequest) => boolean,
    options: { timeout: number },
  ): Promise<CheckRequest & { response(): Promise<unknown> }>;
  close(): Promise<void>;
};
export type CheckBrowser = { newPage(): Promise<CheckPage>; close(): Promise<void> };

function statusBody(request: CheckRequest): Record<string, unknown> | null {
  if (request.method() !== "POST" || new URL(request.url()).pathname !== "/dslinter/preview-status")
    return null;
  try {
    return JSON.parse(request.postData() || "null");
  } catch {
    return null;
  }
}

export function componentUrl(explorerUrl: string, target: PreviewCheckTarget): string {
  const url = new URL(`component/${encodeURIComponent(target.id)}`, explorerUrl);
  url.searchParams.set("app", target.app);
  return url.toString();
}

/** The app each page's explorer has loaded, so the next component can open without a reload. */
const loadedApp = new WeakMap<CheckPage, string>();

/** Client-side navigation, as the explorer's own links do: the shell and its report stay loaded. */
function navigateInPage(url: string) {
  history.pushState(null, "", url);
  dispatchEvent(new PopStateEvent("popstate"));
}

async function openComponent(page: CheckPage, explorerUrl: string, target: PreviewCheckTarget) {
  const url = componentUrl(explorerUrl, target);
  if (loadedApp.get(page) === target.app) {
    const { pathname, search } = new URL(url);
    await page.evaluate(navigateInPage, pathname + search);
    return;
  }
  loadedApp.delete(page);
  await page.goto(url);
  loadedApp.set(page, target.app);
}

async function checkOne(
  page: CheckPage,
  explorerUrl: string,
  target: PreviewCheckTarget,
  timeoutMs: number,
  reload = false,
): Promise<{ result: PreviewCheckResult; recorded: boolean }> {
  if (reload) loadedApp.delete(page);
  const reported = page.waitForRequest(
    (request) => statusBody(request)?.componentId === target.id,
    { timeout: timeoutMs },
  );
  reported.catch(() => {});
  try {
    await openComponent(page, explorerUrl, target);
    const request = await reported;
    // The explorer server writes the result; wait so the status file has it when we return.
    await request.response().catch(() => {});
    const body = statusBody(request)!;
    const result: PreviewCheckResult = {
      ...target,
      status: body.status === "rendered" ? "rendered" : "error",
    };
    if (result.status === "error") {
      if (typeof body.message === "string") result.message = body.message;
      if (typeof body.failurePhase === "string")
        result.failurePhase = body.failurePhase as PreviewCheckResult["failurePhase"];
      if (typeof body.setupAction === "string")
        result.setupAction = body.setupAction as PreviewCheckResult["setupAction"];
    }
    return { result, recorded: true };
  } catch (error) {
    loadedApp.delete(page);
    const timedOut = error instanceof Error && /timeout/i.test(error.message);
    return {
      result: {
        ...target,
        status: "error",
        failurePhase: "connect",
        message: timedOut
          ? `The preview did not finish within ${Math.round(timeoutMs / 1000)}s.`
          : `The explorer page failed to load: ${error instanceof Error ? error.message : error}`,
      },
      recorded: false,
    };
  }
}

/**
 * Open each component page and collect the result its default preview reports. A page
 * reloads only to change app; otherwise it navigates in place like the explorer's links. The first
 * component runs alone so the preview server's dependency optimization settles before pages
 * load in parallel; a connect failure is retried once, since a Vite reload can cut a frame off.
 */
export async function checkPreviews(options: {
  browser: CheckBrowser;
  explorerUrl: string;
  targets: PreviewCheckTarget[];
  statusPath: string;
  concurrency?: number;
  timeoutMs?: number;
  onResult?: (result: PreviewCheckResult, done: number, total: number) => void;
}): Promise<PreviewCheckResult[]> {
  const { browser, explorerUrl, targets, statusPath } = options;
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const timeoutMs = options.timeoutMs ?? 45_000;
  const results: PreviewCheckResult[] = [];
  let done = 0;
  async function run(page: CheckPage, index: number) {
    const target = targets[index];
    let outcome = await checkOne(page, explorerUrl, target, timeoutMs);
    if (outcome.result.status === "error" && outcome.result.failurePhase === "connect")
      outcome = await checkOne(page, explorerUrl, target, timeoutMs, true);
    // A result the explorer never reported is recorded here so agents still see it.
    if (!outcome.recorded) {
      const { id, app, name: _name, path: _path, ...entry } = outcome.result;
      recordPreviewStatus(statusPath, app, id, entry);
    }
    results[index] = outcome.result;
    options.onResult?.(outcome.result, ++done, targets.length);
  }
  if (!targets.length) return [];
  const first = await browser.newPage();
  await run(first, 0);
  let next = 1;
  const pages = [first];
  for (let i = 1; i < Math.min(concurrency, targets.length - 1); i++)
    pages.push(await browser.newPage());
  await Promise.all(
    pages.map(async (page) => {
      while (next < targets.length) await run(page, next++);
    }),
  );
  await Promise.all(pages.map((page) => page.close().catch(() => {})));
  return results;
}

type Chromium = {
  launch(options?: Record<string, unknown>): Promise<{
    newContext(options?: Record<string, unknown>): Promise<CheckBrowser>;
    close(): Promise<void>;
  }>;
};

/**
 * Playwright is optional: look for it in the scanned project first (where it is usually a
 * dev dependency), then next to DSLinter.
 */
export function loadChromium(searchRoots: string[]): Chromium {
  for (const root of searchRoots)
    for (const name of ["playwright", "playwright-core"]) {
      try {
        const module = createRequire(join(root, "noop.js"))(name);
        if (module?.chromium) return module.chromium;
      } catch {}
    }
  throw new Error(
    "dslinter check needs Playwright to open previews in a headless browser.\n" +
      "Install it in your project: npm install -D playwright && npx playwright install chromium",
  );
}

/** Launch headless Chromium: DSLINTER_CHROMIUM wins, then Playwright's browser, then installed Chrome. */
export async function launchBrowser(
  chromium: Chromium,
  executablePath = process.env.DSLINTER_CHROMIUM,
): Promise<CheckBrowser> {
  let instance;
  if (executablePath) instance = await chromium.launch({ executablePath });
  else
    try {
      instance = await chromium.launch();
    } catch (error) {
      try {
        instance = await chromium.launch({ channel: "chrome" });
      } catch {
        throw new Error(
          `Could not start headless Chromium: ${error instanceof Error ? error.message.split("\n")[0] : error}\n` +
            "Run `npx playwright install chromium`, or set DSLINTER_CHROMIUM to a Chrome or Chromium executable.",
        );
      }
    }
  const context = await instance.newContext({ viewport: { width: 1280, height: 900 } });
  return {
    newPage: () => context.newPage(),
    close: () => instance.close(),
  };
}
