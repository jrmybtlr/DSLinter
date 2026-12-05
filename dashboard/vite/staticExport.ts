/**
 * Build a static, server-free copy of the explorer: the dashboard shell, the scan report, and
 * one prebuilt preview frame per app with every previewable module bundled ahead of time.
 *
 *   node --import tsx vite/staticExport.ts <report.json> <outDir> [appId ...]
 *
 * The output is plain files (deployable to any static host). Live rescans, "open in editor" and
 * "Add preview setup" need the dev server and are not available in an export.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { cachedUseClassy } from "./cachedUseClassy";
import { previewHostConfig, type PreviewApp } from "./previewHost";
import { discoverApps } from "../bin/lib/workspace.mjs";

// Production React/Vue builds; Vite keeps an inherited NODE_ENV, and plugins read it early.
process.env.NODE_ENV = "production";
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [reportArg, outArg, ...appIds] = process.argv.slice(2);
if (!reportArg || !outArg) {
  process.stderr.write("usage: staticExport.ts <report.json> <outDir> [appId ...]\n");
  process.exit(1);
}
const outDir = resolve(outArg);
const report = JSON.parse(readFileSync(resolve(reportArg), "utf8"));
const scanRoot: string = report.root;
const discovered: PreviewApp[] = discoverApps(scanRoot);
const apps = appIds.length ? discovered.filter((app) => appIds.includes(app.id)) : discovered;
if (!apps.length) throw new Error(`No preview apps matched ${appIds.join(", ")}`);

// Keep only components an exported app can preview.
const inScope = (rel: string) =>
  apps.some((app) => rel.startsWith(`${app.id}/`)) || rel.startsWith("demo/shared/");
report.components = report.components.filter((c: any) => inScope(c.preview?.rel_path || c.id));
rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "__dslinter"), { recursive: true });

function staticModules(app: PreviewApp): Plugin {
  const abs = (rel: string) => (rel.startsWith("/") ? rel : `${scanRoot}/${rel}`);
  return {
    name: "dslinter-static-modules",
    enforce: "pre",
    resolveId(id) {
      if (id === "virtual:dslinter/static-entry") return "\0dslinter-static-entry";
      if (id === "virtual:dslinter/static-map") return "\0dslinter-static-map";
    },
    async load(id) {
      if (id === "\0dslinter-static-entry")
        return 'import "virtual:dslinter/static-map";\nimport "virtual:dslinter/frame-entry";';
      if (id !== "\0dslinter-static-map") return;
      const entries = new Map<string, string>();
      const add = async (path: string, specifier?: string) => {
        const key = `${abs(path)}:${specifier || ""}`;
        if (entries.has(key)) return;
        const resolved = specifier
          ? (await this.resolve(specifier, abs(path)))?.id
          : (await this.resolve(abs(path)))?.id;
        if (resolved && !resolved.startsWith("\0")) entries.set(key, resolved);
      };
      for (const component of report.components) {
        if (component.framework !== app.framework) continue;
        const preview = component.preview || {};
        if (preview.rel_path) await add(preview.rel_path);
        for (const candidate of preview.provider_candidates || [])
          if (candidate.rel_path) await add(candidate.rel_path);
        for (const binding of Object.values<any>(preview.component_imports || {}))
          if (binding.importer && binding.specifier) await add(binding.importer, binding.specifier);
      }
      return `globalThis.__dslinterStaticModules = {\n${[...entries]
        .map(([key, file]) => `  ${JSON.stringify(key)}: () => import(${JSON.stringify(file)}),`)
        .join("\n")}\n};`;
    },
  };
}

const frames: Record<string, { js: string; css: string[] }> = {};
for (const app of apps) {
  const slug = Buffer.from(app.id).toString("hex");
  const base = `/__frames/${slug}/`;
  const { vite, options } = await previewHostConfig(app, scanRoot, "build");
  await (vite.build as typeof build)({
    ...options,
    mode: "production",
    base,
    logLevel: "warn",
    plugins: [staticModules(app), ...(options.plugins || [])],
    build: {
      outDir: join(outDir, base),
      emptyOutDir: true,
      manifest: true,
      chunkSizeWarningLimit: 10_000,
      rollupOptions: { input: { frame: "virtual:dslinter/static-entry" } },
    },
  } as any);
  const manifest = JSON.parse(readFileSync(join(outDir, base, ".vite/manifest.json"), "utf8"));
  const entry: any = Object.values(manifest).find((chunk: any) => chunk.isEntry);
  const css = new Set<string>(entry.css || []);
  for (const name of entry.imports || [])
    for (const file of manifest[name]?.css || []) css.add(file);
  frames[app.id] = { js: base + entry.file, css: [...css].map((file) => base + file) };
  process.stderr.write(`dslinter export: built preview frame for ${app.id}\n`);
}

// One frame document for every app: it reads ?app= and ?theme= like the dev server's route.
writeFileSync(
  join(outDir, "__dslinter/frame.html"),
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script>
(function () {
  var frames = ${JSON.stringify(frames)};
  var params = new URLSearchParams(location.search);
  var theme = params.get("theme") === "dark" ? "dark" : "light";
  var root = document.documentElement;
  if (theme === "dark") root.classList.add("dark");
  root.dataset.theme = theme;
  root.dataset.dashboardTheme = theme;
  root.style.colorScheme = theme;
  var frame = frames[params.get("app")];
  if (!frame) { document.write("No preview application selected"); return; }
  frame.css.forEach(function (href) {
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  });
  window.__dslinterFrameEntry = frame.js;
})();
</script></head><body><div id="dslinter-preview"></div><script type="module">import(window.__dslinterFrameEntry);</script></body></html>`,
);

const selectedApp = apps.find((app) => app.id === "demo/react")?.id || apps[0].id;
const explorer: Plugin = {
  name: "dslinter-explorer-static",
  resolveId(id) {
    if (id === "virtual:dslinter/explorer") return "\0dslinter-explorer";
    if (id === "virtual:dslinter/playground-modules") return "\0dslinter-legacy-modules";
  },
  load(id) {
    if (id === "\0dslinter-legacy-modules") return "export const scanPlaygroundModules = {};";
    if (id === "\0dslinter-explorer")
      return `export default ${JSON.stringify({ apps, selectedApp, root: scanRoot, static: true })};`;
  },
};
const shellCache = join(outDir, "..", ".dslinter-export-cache");
await build({
  configFile: false,
  root: packageRoot,
  mode: "production",
  logLevel: "warn",
  cacheDir: join(shellCache, "vite"),
  plugins: [
    explorer,
    ...cachedUseClassy(join(shellCache, "manifests/shell"), "react", packageRoot),
    tailwind(),
    react(),
  ],
  build: { outDir, emptyOutDir: false, chunkSizeWarningLimit: 10_000 },
});
// After the shell build, whose public folder ships a sample report of its own.
writeFileSync(join(outDir, "dslinter-report.json"), JSON.stringify(report));
process.stderr.write(`dslinter export: wrote ${outDir}\n`);
