import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveProjectRoot,
  resolveScanAndProjectRoots,
  resolveScanPath,
} from "./resolve-project.mjs";

describe("resolveProjectRoot", () => {
  it("prefers vite root over laravel layout when both exist", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-resolve-vite-"));
    mkdirSync(join(root, "resources", "js"), { recursive: true });
    writeFileSync(join(root, "vite.config.js"), "export default {};\n");
    expect(resolveProjectRoot(root)).toBe(root);
  });

  it("uses resources/js ancestor when no vite config", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-resolve-laravel-"));
    mkdirSync(join(root, "resources", "js", "Components"), { recursive: true });
    const sub = join(root, "resources", "js", "Components");
    expect(resolveProjectRoot(sub)).toBe(root);
  });
});

describe("resolveScanPath", () => {
  it("defaults to cwd when no explicit path", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-default-"));
    const sub = join(root, "src", "components");
    mkdirSync(sub, { recursive: true });
    expect(resolveScanPath(null, sub)).toBe(sub);
  });

  it("treats '.' as literal cwd", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-dot-"));
    const sub = join(root, "resources", "js", "components");
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(root, "vite.config.js"), "export default {};\n");
    expect(resolveScanPath(".", sub)).toBe(sub);
    expect(resolveScanPath(".", sub)).not.toBe(root);
  });

  it("stays in an app inside a workspace instead of jumping to the workspace root", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-workspace-app-"));
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: ['apps/*']\n");
    writeFileSync(join(root, "package.json"), "{}\n");
    const app = join(root, "apps", "web");
    mkdirSync(join(app, "src", "components"), { recursive: true });
    writeFileSync(join(app, "package.json"), "{}\n");
    expect(resolveScanPath(null, app)).toBe(app);
    expect(resolveScanPath(null, join(app, "src", "components"))).toBe(app);
    expect(resolveScanPath(null, root)).toBe(root);
  });

  it("keeps a folder of apps below a workspace root as the scan path", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-workspace-apps-"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["examples/*"] }));
    const examples = join(root, "examples");
    mkdirSync(join(examples, "shop"), { recursive: true });
    writeFileSync(join(examples, "shop", "vite.config.ts"), "export default {};\n");
    expect(resolveScanPath(null, examples)).toBe(examples);
  });

  it("widens to the app root from a subfolder of a standalone app", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-standalone-"));
    writeFileSync(join(root, "package.json"), "{}\n");
    const sub = join(root, "src", "components");
    mkdirSync(sub, { recursive: true });
    expect(resolveScanPath(null, sub)).toBe(root);
  });

  it("honors explicit positional path", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-explicit-"));
    const demo = join(root, "demo");
    mkdirSync(demo, { recursive: true });
    expect(resolveScanPath("demo", root)).toBe(demo);
  });
});

describe("resolveScanAndProjectRoots", () => {
  it("defaults to the full app from a component subdirectory", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-project-"));
    const components = join(root, "resources", "js", "components");
    mkdirSync(components, { recursive: true });
    writeFileSync(join(root, "vite.config.js"), "export default {};\n");

    const result = resolveScanAndProjectRoots(null, components);
    expect(result.scanPath).toBe(root);
    expect(result.projectRoot).toBe(root);
  });

  it("uses cwd for '.' while project root is vite root", () => {
    const root = mkdtempSync(join(tmpdir(), "dslinter-scan-dot-project-"));
    const components = join(root, "resources", "js", "components");
    mkdirSync(components, { recursive: true });
    writeFileSync(join(root, "vite.config.js"), "export default {};\n");

    const result = resolveScanAndProjectRoots(".", components);
    expect(result.scanPath).toBe(components);
    expect(result.projectRoot).toBe(root);
  });
});
