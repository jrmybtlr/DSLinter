import { mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CatalogComponent, WorkspaceReport } from "../src/types/report";
import type { PreviewApp } from "./previewAdapter";
import {
  checkPreviews,
  componentUrl,
  loadChromium,
  planPreviewCheck,
  previewAppFor,
  waitForCatalog,
  type CheckBrowser,
  type CheckRequest,
  type PreviewCheckTarget,
} from "./previewCheck";
import { readPreviewStatus } from "./previewStatus";

function component(id: string, framework: "react" | "vue" = "react"): CatalogComponent {
  const [rel_path, name] = id.split("#");
  return {
    id,
    name,
    framework,
    preview: { id: name, rel_path, export_name: name, declared_props: [] },
    usages: [],
    dependencies: [],
    bindings: {},
  };
}

const apps: PreviewApp[] = [
  { id: "web", name: "web", root: "/w/web", config: "/w/web/vite.config.ts", framework: "react" },
  {
    id: "docs",
    name: "docs",
    root: "/w/docs",
    config: "/w/docs/vite.config.ts",
    framework: "react",
  },
  { id: "site", name: "site", root: "/w/site", config: "/w/site/nuxt.config.ts", framework: "vue" },
];

describe("previewAppFor", () => {
  it("uses the app holding the component, then the selected app, then any app of its framework", () => {
    expect(previewAppFor(apps, component("docs/Note.tsx#Note"), "web")?.id).toBe("docs");
    expect(previewAppFor(apps, component("shared/Button.tsx#Button"), "docs")?.id).toBe("docs");
    expect(previewAppFor(apps, component("shared/Button.tsx#Button"), "site")?.id).toBe("web");
    // A Vue file inside a React app still previews in a Vue app.
    expect(previewAppFor(apps, component("web/Legacy.vue#Legacy", "vue"))?.id).toBe("site");
    expect(previewAppFor(apps.slice(0, 2), component("x/A.vue#A", "vue"))).toBeUndefined();
  });
});

describe("planPreviewCheck", () => {
  const report = {
    root: "/w",
    components: [
      component("web/src/Card.tsx#Card"),
      component("docs/src/Badge.tsx#Badge"),
      component("site/components/Hero.vue#Hero", "vue"),
      component("web/src/Card2.tsx#Card"),
    ],
  } as WorkspaceReport;

  it("checks every component, sorted by path, and skips those no app can render", () => {
    const { targets, skipped } = planPreviewCheck(report, apps.slice(0, 2));
    expect(targets.map((target) => [target.id, target.app])).toEqual([
      ["docs/src/Badge.tsx#Badge", "docs"],
      ["web/src/Card.tsx#Card", "web"],
      ["web/src/Card2.tsx#Card", "web"],
    ]);
    expect(skipped).toEqual([
      expect.objectContaining({
        id: "site/components/Hero.vue#Hero",
        reason: expect.stringContaining("Vue"),
      }),
    ]);
  });

  it("narrows to named components or one app", () => {
    expect(planPreviewCheck(report, apps, { components: ["Badge", "Badge"] }).targets).toHaveLength(
      1,
    );
    expect(() => planPreviewCheck(report, apps, { components: ["Card"] })).toThrow(/Ambiguous/);
    expect(() => planPreviewCheck(report, apps, { components: ["Nope"] })).toThrow(/not found/);
    const site = planPreviewCheck(report, apps, { app: "site" });
    expect(site.targets.map((target) => target.id)).toEqual(["site/components/Hero.vue#Hero"]);
    expect(site.skipped).toEqual([]);
  });
});

describe("waitForCatalog", () => {
  it("skips a report older than the scan and returns one enrichment leaves unchanged", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "dslinter-check-")));
    const path = join(root, "report.json");
    writeFileSync(path, JSON.stringify({ root, components: [] }));
    utimesSync(path, new Date(1000), new Date(1000));
    await expect(
      waitForCatalog(path, root, { timeoutMs: 300, intervalMs: 50, notBefore: Date.now() }),
    ).rejects.toThrow(/Timed out/);
    await expect(waitForCatalog(path, root, { timeoutMs: 1000 })).resolves.toMatchObject({
      components: [],
    });
  });
});

function fakeBrowser(respond: (target: string) => Record<string, unknown> | null) {
  const visits: string[] = [];
  let inPage = 0;
  let open = 0;
  let peak = 0;
  const browser: CheckBrowser = {
    async newPage() {
      let listener: ((request: CheckRequest) => boolean) | undefined;
      let deliver: ((request: CheckRequest & { response(): Promise<unknown> }) => void) | undefined;
      open++;
      peak = Math.max(peak, open);
      return {
        waitForRequest(predicate, { timeout }) {
          listener = predicate;
          return new Promise((resolve, reject) => {
            deliver = resolve;
            setTimeout(() => reject(new Error(`Timeout ${timeout}ms exceeded`)), timeout);
          });
        },
        async evaluate(_script, path) {
          inPage++;
          await this.goto(new URL(path, "http://127.0.0.1:5175/").toString());
        },
        async goto(url) {
          visits.push(url);
          const id = decodeURIComponent(new URL(url).pathname.slice("/component/".length));
          const body = respond(id);
          if (!body) return;
          // The explorer also posts for other frames; only the matching component counts.
          const unrelated = { componentId: "other#Other", status: "rendered" };
          for (const data of [unrelated, { componentId: id, ...body }]) {
            const request = {
              method: () => "POST",
              url: () => "http://127.0.0.1:5175/dslinter/preview-status",
              postData: () => JSON.stringify(data),
              response: async () => null,
            };
            if (listener?.(request)) deliver?.(request);
          }
          await new Promise((resolve) => setTimeout(resolve, 5));
        },
        async close() {
          open--;
        },
      };
    },
    async close() {},
  };
  return { browser, visits, peak: () => peak, inPage: () => inPage };
}

const targets: PreviewCheckTarget[] = ["A", "B", "C", "D", "E"].map((name) => ({
  id: `web/${name}.tsx#${name}`,
  name,
  app: "web",
  path: `web/${name}.tsx`,
}));

describe("checkPreviews", () => {
  it("opens each component page in its app and reports what the explorer recorded", async () => {
    const statusPath = join(mkdtempSync(join(tmpdir(), "dslinter-check-")), "status.json");
    const { browser, visits, peak, inPage } = fakeBrowser((id) =>
      id.endsWith("#B")
        ? { status: "error", message: "boom", failurePhase: "render", setupAction: "fixture" }
        : { status: "rendered" },
    );
    const seen: number[] = [];
    const results = await checkPreviews({
      browser,
      explorerUrl: "http://127.0.0.1:5175/",
      targets,
      statusPath,
      concurrency: 2,
      onResult: (_, done) => seen.push(done),
    });
    expect(results.map((result) => result.status)).toEqual([
      "rendered",
      "error",
      "rendered",
      "rendered",
      "rendered",
    ]);
    expect(results[1]).toMatchObject({
      message: "boom",
      failurePhase: "render",
      setupAction: "fixture",
    });
    expect(visits[0]).toBe("http://127.0.0.1:5175/component/web%2FA.tsx%23A?app=web");
    expect(peak()).toBe(2);
    // Two pages load the explorer once each; later components open without a reload.
    expect(inPage()).toBe(3);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    // The explorer server records reported results itself; nothing extra is written here.
    expect(readPreviewStatus(statusPath).apps).toEqual({});
  });

  it("retries a preview that never reports once, then records it as failed", async () => {
    const statusPath = join(mkdtempSync(join(tmpdir(), "dslinter-check-")), "status.json");
    const { browser, visits, inPage } = fakeBrowser((id) =>
      id.endsWith("#A") ? null : { status: "rendered" },
    );
    const results = await checkPreviews({
      browser,
      explorerUrl: "http://127.0.0.1:5175/",
      targets: targets.slice(0, 2),
      statusPath,
      timeoutMs: 50,
    });
    expect(visits.filter((url) => url.includes("A.tsx"))).toHaveLength(2);
    // After a failure the page reloads rather than trusting the in-page state.
    expect(inPage()).toBe(0);
    expect(results[0]).toMatchObject({ status: "error", failurePhase: "connect" });
    expect(results[0].message).toContain("did not finish");
    expect(readPreviewStatus(statusPath).apps.web["web/A.tsx#A"]).toMatchObject({
      status: "error",
      failurePhase: "connect",
    });
  });

  it("does nothing for an empty plan", async () => {
    const { browser, visits } = fakeBrowser(() => ({ status: "rendered" }));
    await expect(
      checkPreviews({ browser, explorerUrl: "http://x/", targets: [], statusPath: "/nope" }),
    ).resolves.toEqual([]);
    expect(visits).toEqual([]);
  });
});

describe("componentUrl", () => {
  it("encodes ids so path separators and # stay in the route", () => {
    expect(componentUrl("http://127.0.0.1:5175/", targets[0])).toBe(
      "http://127.0.0.1:5175/component/web%2FA.tsx%23A?app=web",
    );
  });
});

const empty = mkdtempSync(join(tmpdir(), "dslinter-no-pw-"));
let globalPlaywright = false;
try {
  createRequire(join(empty, "noop.js"))("playwright");
  globalPlaywright = true;
} catch {}

describe("loadChromium", () => {
  it.skipIf(globalPlaywright)("explains how to install Playwright when it is missing", () => {
    expect(() => loadChromium([empty])).toThrow(/npm install -D playwright/);
  });
});
